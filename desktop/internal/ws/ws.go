// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package ws 实现与 Node 版 lib/ws.js 等价的极简 WebSocket 服务端（RFC 6455 子集，零依赖）。
//
// 只做本项目需要的部分：握手（Sec-WebSocket-Accept）、解析客户端帧（带 mask 或不带）、
// 文本帧 / ping / pong / close、发送服务端帧、心跳保活、按 listId 订阅并广播「数据已变化」信号。
package ws

import (
	"bufio"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	guid        = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
	maxFrame    = 1024 * 1024
	heartbeatMs = 30000
)

type client struct {
	conn   io.ReadWriteCloser
	br     *bufio.Reader
	mu     sync.Mutex
	listID string
	alive  bool
	closed bool
}

// Hub 管理所有 WebSocket 连接并广播更新信号。
type Hub struct {
	mu      sync.Mutex
	clients map[*client]bool
	started bool
	done    chan struct{}
	seq     int64
}

// NewHub 创建 Hub。
func NewHub() *Hub {
	return &Hub{clients: map[*client]bool{}, done: make(chan struct{})}
}

func acceptValue(key string) string {
	h := sha1.New()
	_, _ = h.Write([]byte(key + guid))
	return base64.StdEncoding.EncodeToString(h.Sum(nil))
}

func encodeFrame(payload []byte, opcode byte) []byte {
	n := len(payload)
	var header []byte
	switch {
	case n < 126:
		header = make([]byte, 2)
		header[1] = byte(n)
	case n < 65536:
		header = make([]byte, 4)
		header[1] = 126
		binary.BigEndian.PutUint16(header[2:], uint16(n))
	default:
		header = make([]byte, 10)
		header[1] = 127
		binary.BigEndian.PutUint64(header[2:], uint64(n))
	}
	header[0] = 0x80 | opcode
	return append(header, payload...)
}

func (c *client) send(payload []byte, opcode byte) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.closed {
		return
	}
	if _, err := c.conn.Write(encodeFrame(payload, opcode)); err != nil {
		c.closed = true
		_ = c.conn.Close()
	}
}

func (c *client) drop() {
	c.mu.Lock()
	c.closed = true
	_ = c.conn.Close()
	c.mu.Unlock()
}

func (c *client) closeFrame() {
	c.send([]byte{0x03, 0xe8}, 0x8)
	c.drop()
}

func nowMs() int64 { return time.Now().UnixMilli() }

// MarshalJSONNoEscape 与 JSON.stringify 保持一致（不转义 < > &）。
func marshalNoEscape(v any) []byte {
	var b strings.Builder
	enc := json.NewEncoder(jsonWriter{&b})
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
	s := b.String()
	return []byte(strings.TrimRight(s, "\n"))
}

type jsonWriter struct{ *strings.Builder }

func (w jsonWriter) Write(p []byte) (int, error) { return w.Builder.Write(p) }

func (h *Hub) handleMessage(c *client, text string) {
	var msg map[string]any
	if err := json.Unmarshal([]byte(text), &msg); err != nil || msg == nil {
		return
	}
	t, _ := msg["type"].(string)
	switch t {
	case "subscribe":
		listID := ""
		if v, ok := msg["listId"]; ok && v != nil {
			if s, ok := v.(string); ok {
				listID = s
			} else {
				listID = toString(v)
			}
		}
		if r := []rune(listID); len(r) > 40 {
			listID = string(r[:40])
		}
		h.mu.Lock()
		c.listID = listID
		h.mu.Unlock()
		c.send(marshalNoEscape(map[string]any{"type": "subscribed", "listId": listID}), 0x1)
	case "unsubscribe":
		h.mu.Lock()
		c.listID = ""
		h.mu.Unlock()
	case "ping":
		c.send(marshalNoEscape(map[string]any{"type": "pong", "at": nowMs()}), 0x1)
	}
}

func toString(v any) string {
	if v == nil {
		return ""
	}
	switch s := v.(type) {
	case string:
		return s
	case float64:
		if s == float64(int64(s)) {
			return strconv.FormatInt(int64(s), 10)
		}
		return strconv.FormatFloat(s, 'f', -1, 64)
	case bool:
		if s {
			return "true"
		}
		return "false"
	}
	b, _ := json.Marshal(v)
	return string(b)
}

func (h *Hub) remove(c *client) {
	h.mu.Lock()
	delete(h.clients, c)
	h.mu.Unlock()
}

func (h *Hub) readLoop(c *client) {
	defer func() {
		h.remove(c)
		c.drop()
	}()
	for {
		b0, err := c.br.ReadByte()
		if err != nil {
			return
		}
		b1, err := c.br.ReadByte()
		if err != nil {
			return
		}
		fin := b0&0x80 != 0
		opcode := b0 & 0x0f
		masked := b1&0x80 != 0
		length := int64(b1 & 0x7f)
		switch length {
		case 126:
			var ext [2]byte
			if _, err := io.ReadFull(c.br, ext[:]); err != nil {
				return
			}
			length = int64(binary.BigEndian.Uint16(ext[:]))
		case 127:
			var ext [8]byte
			if _, err := io.ReadFull(c.br, ext[:]); err != nil {
				return
			}
			u := binary.BigEndian.Uint64(ext[:])
			if u > uint64(maxFrame) {
				return
			}
			length = int64(u)
		}
		if length > maxFrame {
			return
		}
		var mask [4]byte
		if masked {
			if _, err := io.ReadFull(c.br, mask[:]); err != nil {
				return
			}
		}
		if length < 0 {
			return
		}
		payload := make([]byte, length)
		if _, err := io.ReadFull(c.br, payload); err != nil {
			return
		}
		if masked {
			for i := range payload {
				payload[i] ^= mask[i&3]
			}
		}
		switch opcode {
		case 0x8:
			c.closeFrame()
			return
		case 0x9:
			c.send(payload, 0xA)
			continue
		case 0xA:
			c.mu.Lock()
			c.alive = true
			c.mu.Unlock()
			continue
		case 0x1, 0x2:
			if !fin {
				continue
			}
			h.handleMessage(c, string(payload))
		}
	}
}

// ServeHTTP 处理 WebSocket 升级请求（任意路径，与 Node server.on('upgrade') 一致）。
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") || r.Header.Get("Sec-WebSocket-Key") == "" {
		http.Error(w, "bad websocket request", http.StatusBadRequest)
		return
	}
	hj, ok := w.(http.Hijacker)
	if !ok {
		http.Error(w, "hijack unsupported", http.StatusInternalServerError)
		return
	}
	conn, rw, err := hj.Hijack()
	if err != nil {
		return
	}
	key := r.Header.Get("Sec-WebSocket-Key")
	headers := "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + acceptValue(key) + "\r\n\r\n"
	if _, err := conn.Write([]byte(headers)); err != nil {
		_ = conn.Close()
		return
	}
	if tc, ok := conn.(interface{ SetNoDelay(bool) error }); ok {
		_ = tc.SetNoDelay(true)
	}
	c := &client{conn: conn, br: rw.Reader, alive: true}
	h.mu.Lock()
	h.clients[c] = true
	h.mu.Unlock()
	go h.readLoop(c)
}

// Broadcast 广播变化信号；listID 为空表示通知所有连接。
func (h *Hub) Broadcast(listID string, payload map[string]any) {
	msg := map[string]any{"type": "update", "at": nowMs()}
	for k, v := range payload {
		msg[k] = v
	}
	if listID != "" {
		msg["listId"] = listID
	}
	text := marshalNoEscape(msg)
	h.mu.Lock()
	list := make([]*client, 0, len(h.clients))
	for c := range h.clients {
		list = append(list, c)
	}
	h.mu.Unlock()
	for _, c := range list {
		h.mu.Lock()
		cl := c.listID
		h.mu.Unlock()
		if listID != "" && cl != "" && cl != listID {
			continue
		}
		c.send(text, 0x1)
	}
}

// StartHeartbeat 启动 30 秒心跳（与 Node ws.startHeartbeat 一致：不活跃则断开，否则发 ping 并置 alive=false）。
func (h *Hub) StartHeartbeat() {
	h.mu.Lock()
	if h.started {
		h.mu.Unlock()
		return
	}
	h.started = true
	h.mu.Unlock()
	go func() {
		t := time.NewTicker(heartbeatMs * time.Millisecond)
		defer t.Stop()
		for {
			select {
			case <-h.done:
				return
			case <-t.C:
				h.mu.Lock()
				list := make([]*client, 0, len(h.clients))
				for c := range h.clients {
					list = append(list, c)
				}
				h.mu.Unlock()
				for _, c := range list {
					c.mu.Lock()
					alive := c.alive
					c.alive = false
					c.mu.Unlock()
					if !alive {
						h.remove(c)
						c.drop()
						continue
					}
					c.send(nil, 0x9)
				}
			}
		}
	}()
}

// Close 停止心跳并断开全部连接。
func (h *Hub) Close() {
	select {
	case <-h.done:
	default:
		close(h.done)
	}
	h.mu.Lock()
	list := make([]*client, 0, len(h.clients))
	for c := range h.clients {
		list = append(list, c)
	}
	h.clients = map[*client]bool{}
	h.mu.Unlock()
	for _, c := range list {
		c.drop()
	}
}

// Stats 返回当前连接与订阅统计（对齐 lib/ws.js 的 stats）。
func (h *Hub) Stats() map[string]any {
	h.mu.Lock()
	defer h.mu.Unlock()
	ids := map[string]bool{}
	listIDs := []string{}
	for c := range h.clients {
		if c.listID != "" && !ids[c.listID] {
			ids[c.listID] = true
			listIDs = append(listIDs, c.listID)
		}
	}
	return map[string]any{"connections": len(h.clients), "listIds": listIDs}
}
