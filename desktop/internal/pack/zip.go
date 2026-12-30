// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package pack

import (
	"bytes"
	"compress/flate"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
	"io"
	"strings"
	"time"
)

// 极简 ZIP 读写，与 lib/zip.js 行为一致：只用标准库，支持 stored/deflate，不支持加密、zip64、分卷。

const (
	localSig   = 0x04034b50
	centralSig = 0x02014b50
	eocdSig    = 0x06054b50
	utf8Flag   = 0x0800
)

type zipFile struct {
	name string
	data []byte
}

type zipEntry struct {
	name string
	data []byte
	size int
}

func dosDateTime(t time.Time) (timeField, dateField uint16) {
	year := t.Year()
	if year < 1980 {
		year = 1980
	} else if year > 2107 {
		year = 2107
	}
	timeField = uint16(((t.Hour() & 0x1F) << 11) | ((t.Minute() & 0x3F) << 5) | ((t.Second() / 2) & 0x1F))
	dateField = uint16((((year - 1980) & 0x7F) << 9) | (((int(t.Month()) & 0x0F) << 5) | (t.Day() & 0x1F)))
	return timeField, dateField
}

func createZip(files []zipFile) []byte {
	var buf bytes.Buffer
	var central bytes.Buffer
	var offset uint32
	now := time.Now()
	count := 0
	for _, f := range files {
		name := strings.ReplaceAll(f.name, "\\", "/")
		nameBytes := []byte(name)
		if len(nameBytes) == 0 {
			continue
		}
		raw := f.data
		if raw == nil {
			raw = []byte{}
		}
		crc := crc32.ChecksumIEEE(raw)
		data := raw
		var method uint16
		if len(raw) > 64 {
			var zb bytes.Buffer
			zw, err := flate.NewWriter(&zb, flate.BestCompression)
			if err == nil {
				_, _ = zw.Write(raw)
				_ = zw.Close()
				if zb.Len() < len(raw) {
					data = zb.Bytes()
					method = 8
				}
			}
		}
		timeField, dateField := dosDateTime(now)

		local := make([]byte, 30)
		binary.LittleEndian.PutUint32(local[0:], localSig)
		binary.LittleEndian.PutUint16(local[4:], 20)
		binary.LittleEndian.PutUint16(local[6:], utf8Flag)
		binary.LittleEndian.PutUint16(local[8:], method)
		binary.LittleEndian.PutUint16(local[10:], timeField)
		binary.LittleEndian.PutUint16(local[12:], dateField)
		binary.LittleEndian.PutUint32(local[14:], crc)
		binary.LittleEndian.PutUint32(local[18:], uint32(len(data)))
		binary.LittleEndian.PutUint32(local[22:], uint32(len(raw)))
		binary.LittleEndian.PutUint16(local[26:], uint16(len(nameBytes)))
		binary.LittleEndian.PutUint16(local[28:], 0)
		buf.Write(local)
		buf.Write(nameBytes)
		buf.Write(data)

		cd := make([]byte, 46)
		binary.LittleEndian.PutUint32(cd[0:], centralSig)
		binary.LittleEndian.PutUint16(cd[4:], 20)
		binary.LittleEndian.PutUint16(cd[6:], 20)
		binary.LittleEndian.PutUint16(cd[8:], utf8Flag)
		binary.LittleEndian.PutUint16(cd[10:], method)
		binary.LittleEndian.PutUint16(cd[12:], timeField)
		binary.LittleEndian.PutUint16(cd[14:], dateField)
		binary.LittleEndian.PutUint32(cd[16:], crc)
		binary.LittleEndian.PutUint32(cd[20:], uint32(len(data)))
		binary.LittleEndian.PutUint32(cd[24:], uint32(len(raw)))
		binary.LittleEndian.PutUint16(cd[28:], uint16(len(nameBytes)))
		binary.LittleEndian.PutUint16(cd[30:], 0)
		binary.LittleEndian.PutUint16(cd[32:], 0)
		binary.LittleEndian.PutUint16(cd[34:], 0)
		binary.LittleEndian.PutUint16(cd[36:], 0)
		binary.LittleEndian.PutUint32(cd[38:], 0)
		binary.LittleEndian.PutUint32(cd[42:], offset)
		central.Write(cd)
		central.Write(nameBytes)

		offset += uint32(len(local) + len(nameBytes) + len(data))
		count++
	}

	cdBytes := central.Bytes()
	buf.Write(cdBytes)
	eocd := make([]byte, 22)
	binary.LittleEndian.PutUint32(eocd[0:], eocdSig)
	binary.LittleEndian.PutUint16(eocd[4:], 0)
	binary.LittleEndian.PutUint16(eocd[6:], 0)
	binary.LittleEndian.PutUint16(eocd[8:], uint16(count))
	binary.LittleEndian.PutUint16(eocd[10:], uint16(count))
	binary.LittleEndian.PutUint32(eocd[12:], uint32(len(cdBytes)))
	binary.LittleEndian.PutUint32(eocd[16:], offset)
	binary.LittleEndian.PutUint16(eocd[20:], 0)
	buf.Write(eocd)
	return buf.Bytes()
}

func findEocd(buf []byte) int {
	minPos := len(buf) - 0xFFFF - 22
	if minPos < 0 {
		minPos = 0
	}
	for i := len(buf) - 22; i >= minPos; i-- {
		if binary.LittleEndian.Uint32(buf[i:]) == eocdSig {
			return i
		}
	}
	return -1
}

func readZip(buf []byte) ([]zipEntry, error) {
	if len(buf) < 22 {
		return nil, errors.New("不是有效的 zip 文件")
	}
	eocd := findEocd(buf)
	if eocd < 0 {
		return nil, errors.New("不是有效的 zip 文件（缺少目录结尾标记）")
	}
	count := int(binary.LittleEndian.Uint16(buf[eocd+10:]))
	cdOffset := binary.LittleEndian.Uint32(buf[eocd+16:])
	if int64(cdOffset) >= int64(len(buf)) {
		return nil, errors.New("zip 目录偏移无效")
	}
	files := make([]zipEntry, 0, count)
	p := int(cdOffset)
	for i := 0; i < count; i++ {
		if p < 0 || p+46 > len(buf) || binary.LittleEndian.Uint32(buf[p:]) != centralSig {
			return nil, errors.New("zip 中央目录损坏")
		}
		method := binary.LittleEndian.Uint16(buf[p+10:])
		csize := binary.LittleEndian.Uint32(buf[p+20:])
		usize := binary.LittleEndian.Uint32(buf[p+24:])
		nlen := int(binary.LittleEndian.Uint16(buf[p+28:]))
		elen := int(binary.LittleEndian.Uint16(buf[p+30:]))
		clen := int(binary.LittleEndian.Uint16(buf[p+32:]))
		lho := binary.LittleEndian.Uint32(buf[p+42:])
		nameStart := p + 46
		nameEnd := nameStart + nlen
		if nameStart > len(buf) {
			nameStart = len(buf)
		}
		if nameEnd > len(buf) {
			nameEnd = len(buf)
		}
		if nameEnd < nameStart {
			nameEnd = nameStart
		}
		name := decodeUTF8(buf[nameStart:nameEnd])
		p += 46 + nlen + elen + clen
		if int64(lho)+30 > int64(len(buf)) || binary.LittleEndian.Uint32(buf[int(lho):]) != localSig {
			return nil, errors.New("zip 条目损坏：" + name)
		}
		lhoInt := int(lho)
		lnlen := int(binary.LittleEndian.Uint16(buf[lhoInt+26:]))
		lelen := int(binary.LittleEndian.Uint16(buf[lhoInt+28:]))
		start := lhoInt + 30 + lnlen + lelen
		var raw []byte
		if start < len(buf) {
			end64 := int64(start) + int64(csize)
			end := len(buf)
			if end64 < int64(end) {
				end = int(end64)
			}
			raw = buf[start:end]
		}
		var out []byte
		switch method {
		case 0:
			out = append([]byte(nil), raw...)
		case 8:
			r := flate.NewReader(bytes.NewReader(raw))
			decoded, err := io.ReadAll(r)
			closeErr := r.Close()
			if err != nil {
				return nil, err
			}
			if closeErr != nil {
				return nil, closeErr
			}
			out = decoded
		default:
			return nil, fmt.Errorf("不支持的压缩方式（%d）：%s", method, name)
		}
		if usize != 0 && len(out) != int(usize) {
			return nil, errors.New("zip 条目长度不符：" + name)
		}
		files = append(files, zipEntry{
			name: strings.ReplaceAll(name, "\\", "/"),
			data: out,
			size: len(out),
		})
	}
	return files, nil
}
