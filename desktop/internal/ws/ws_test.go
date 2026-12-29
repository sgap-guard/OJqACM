// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package ws

import (
	"bufio"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type wsTestConn struct {
	conn net.Conn
	br   *bufio.Reader
}

func dialWS(t *testing.T, addr string) *wsTestConn {
	t.Helper()
	conn, err := net.DialTimeout("tcp", addr, 3*time.Second)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	key := "dGhlIHNhbXBsZSBub25jZQ=="
	req := "GET / HTTP/1.1\r\nHost: " + addr + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
		"Sec-WebSocket-Key: " + key + "\r\nSec-WebSocket-Version: 13\r\n\r\n"
	if _, err := conn.Write([]byte(req)); err != nil {
		t.Fatalf("write upgrade: %v", err)
	}
	br := bufio.NewReader(conn)
	status, err := br.ReadString('\n')
	if err != nil || !strings.Contains(status, "101") {
		t.Fatalf("bad status %q err=%v", status, err)
	}
	accept := ""
	for {
		line, err := br.ReadString('\n')
		if err != nil {
			t.Fatalf("read headers: %v", err)
		}
		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			break
		}
		if strings.HasPrefix(strings.ToLower(line), "sec-websocket-accept:") {
			accept = strings.TrimSpace(line[len("sec-websocket-accept:"):])
		}
	}
	h := sha1.Sum([]byte(key + guid))
	if want := base64.StdEncoding.EncodeToString(h[:]); accept != want {
		t.Fatalf("accept=%q want %q", accept, want)
	}
	return &wsTestConn{conn: conn, br: br}
}

func (c *wsTestConn) send(opcode byte, payload []byte) error {
	mask := [4]byte{0x12, 0x34, 0x56, 0x78}
	var header []byte
	n := len(payload)
	switch {
	case n < 126:
		header = []byte{0x80 | opcode, 0x80 | byte(n)}
	case n < 65536:
		header = []byte{0x80 | opcode, 0x80 | 126, 0, 0}
		binary.BigEndian.PutUint16(header[2:], uint16(n))
	default:
		return fmt.Errorf("payload too large")
	}
	header = append(header, mask[:]...)
	masked := make([]byte, n)
	for i := range payload {
		masked[i] = payload[i] ^ mask[i&3]
	}
	_, err := c.conn.Write(append(header, masked...))
	return err
}

func (c *wsTestConn) sendText(text string) error { return c.send(0x1, []byte(text)) }

func (c *wsTestConn) readFrame(t *testing.T) (byte, []byte) {
	t.Helper()
	_ = c.conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	h := make([]byte, 2)
	if _, err := io.ReadFull(c.br, h); err != nil {
		t.Fatalf("read frame header: %v", err)
	}
	opcode := h[0] & 0x0f
	n := int64(h[1] & 0x7f)
	if n == 126 {
		var ext [2]byte
		if _, err := io.ReadFull(c.br, ext[:]); err != nil {
			t.Fatalf("read ext: %v", err)
		}
		n = int64(binary.BigEndian.Uint16(ext[:]))
	} else if n == 127 {
		var ext [8]byte
		if _, err := io.ReadFull(c.br, ext[:]); err != nil {
			t.Fatalf("read ext: %v", err)
		}
		n = int64(binary.BigEndian.Uint64(ext[:]))
	}
	payload := make([]byte, n)
	if n > 0 {
		if _, err := io.ReadFull(c.br, payload); err != nil {
			t.Fatalf("read payload: %v", err)
		}
	}
	return opcode, payload
}

func (c *wsTestConn) readJSON(t *testing.T) map[string]any {
	t.Helper()
	op, payload := c.readFrame(t)
	if op != 0x1 {
		t.Fatalf("opcode=%d want text", op)
	}
	var m map[string]any
	if err := json.Unmarshal(payload, &m); err != nil {
		t.Fatalf("json: %v %s", err, payload)
	}
	return m
}

func TestHubSubscribeBroadcastAndPing(t *testing.T) {
	hub := NewHub()
	hub.StartHeartbeat()
	defer hub.Close()
	ts := httptest.NewServer(hub)
	defer ts.Close()
	addr := strings.TrimPrefix(ts.URL, "http://")

	c := dialWS(t, addr)
	defer c.conn.Close()

	if err := c.sendText(`{"type":"subscribe","listId":"S0001"}`); err != nil {
		t.Fatalf("subscribe: %v", err)
	}
	sub := c.readJSON(t)
	if sub["type"] != "subscribed" || sub["listId"] != "S0001" {
		t.Fatalf("subscribed=%v", sub)
	}

	hub.Broadcast("S0002", map[string]any{"reason": "judge", "sid": "ignored"})
	hub.Broadcast("S0001", map[string]any{"reason": "judge", "sid": "abc"})
	upd := c.readJSON(t)
	if upd["type"] != "update" || upd["reason"] != "judge" || upd["sid"] != "abc" || upd["listId"] != "S0001" {
		t.Fatalf("update=%v", upd)
	}
	if at, ok := upd["at"].(float64); !ok || at <= 0 {
		t.Fatalf("at=%v", upd["at"])
	}

	if err := c.sendText(`{"type":"ping"}`); err != nil {
		t.Fatalf("ping: %v", err)
	}
	pong := c.readJSON(t)
	if pong["type"] != "pong" {
		t.Fatalf("pong=%v", pong)
	}

	if err := c.send(0x9, []byte("hi")); err != nil {
		t.Fatalf("frame ping: %v", err)
	}
	op, payload := c.readFrame(t)
	if op != 0xA || string(payload) != "hi" {
		t.Fatalf("frame pong op=%d payload=%q", op, payload)
	}

	// 空订阅连接能收到任意题单广播
	c2 := dialWS(t, addr)
	defer c2.conn.Close()
	hub.Broadcast("S9999", map[string]any{"reason": "clear", "removed": 3})
	all := c2.readJSON(t)
	if all["reason"] != "clear" || all["listId"] != "S9999" {
		t.Fatalf("all broadcast=%v", all)
	}

	stats := hub.Stats()
	if stats["connections"] != 2 {
		t.Fatalf("stats=%v", stats)
	}
	if err := c.send(0x8, []byte{}); err != nil {
		t.Fatalf("close send: %v", err)
	}
	time.Sleep(100 * time.Millisecond)
	if stats := hub.Stats(); stats["connections"] != 1 {
		t.Fatalf("after close stats=%v", stats)
	}
	// 已关闭的连接再广播不应崩溃
	hub.Broadcast("", map[string]any{"reason": "test"})
	_ = fmt.Sprint()
}
