// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"strings"
	"unicode/utf16"
)

// 本文件实现一个只读的最小 SQLite3 文件解析器，仅用于读取浏览器 Cookies 数据库：
// 支持 SQLite 文件头、表 B-tree（叶子/内部页）、溢出页、记录解码（含 UTF-8/UTF-16 文本）
// 以及 WAL 覆盖帧（浏览器未 checkpoint 时最近写入的 Cookie 可能在 -wal 文件中）。
// 不支持 WITHOUT ROWID 表、索引 B-tree、加密数据库。

type sqliteReader struct {
	data         []byte
	pageSize     int
	usable       int
	textEncoding int
	dbPages      int
	walPages     map[uint32][]byte
}

type sqliteCookieRow struct {
	hostKey        string
	name           string
	nameMissing    bool
	value          string
	encryptedValue []byte
	expiresUTC     float64
}

func openSQLiteReader(data, wal []byte) (*sqliteReader, error) {
	if len(data) < 100 || string(data[:16]) != "SQLite format 3\x00" {
		return nil, errors.New("不是有效的 SQLite 文件")
	}
	ps := int(binary.BigEndian.Uint16(data[16:18]))
	if ps == 1 {
		ps = 65536
	}
	if ps < 512 || ps > 65536 || ps&(ps-1) != 0 {
		return nil, errors.New("SQLite 页大小无效")
	}
	reserved := int(data[20])
	if reserved > 255 {
		reserved = 0
	}
	usable := ps - reserved
	enc := int(binary.BigEndian.Uint32(data[56:60]))
	if enc < 1 || enc > 3 {
		enc = 1
	}
	r := &sqliteReader{
		data:         data,
		pageSize:     ps,
		usable:       usable,
		textEncoding: enc,
		dbPages:      len(data) / ps,
	}
	if len(wal) >= 32 {
		r.walPages = parseWALPages(wal, ps)
	}
	return r, nil
}

// parseWALPages 解析 SQLite WAL 文件，返回最后一次提交覆盖的页映射。
func parseWALPages(wal []byte, pageSize int) map[uint32][]byte {
	magic := binary.BigEndian.Uint32(wal[0:4])
	if magic != 0x377f0682 && magic != 0x377f0683 {
		return nil
	}
	walPS := int(binary.BigEndian.Uint32(wal[8:12]))
	if walPS != pageSize {
		return nil
	}
	salt1 := binary.BigEndian.Uint32(wal[16:20])
	salt2 := binary.BigEndian.Uint32(wal[20:24])
	applied := map[uint32][]byte{}
	pending := map[uint32][]byte{}
	frameSize := 24 + pageSize
	for off := 32; off+frameSize <= len(wal); off += frameSize {
		f := wal[off : off+frameSize]
		pageNo := binary.BigEndian.Uint32(f[0:4])
		dbSize := binary.BigEndian.Uint32(f[4:8])
		fSalt1 := binary.BigEndian.Uint32(f[8:12])
		fSalt2 := binary.BigEndian.Uint32(f[12:16])
		if fSalt1 != salt1 || fSalt2 != salt2 || pageNo == 0 {
			break
		}
		page := make([]byte, pageSize)
		copy(page, f[24:24+pageSize])
		pending[pageNo] = page
		if dbSize > 0 {
			for k, v := range pending {
				applied[k] = v
			}
			pending = map[uint32][]byte{}
		}
	}
	return applied
}

func (r *sqliteReader) page(n uint32) ([]byte, error) {
	if p, ok := r.walPages[n]; ok && len(p) == r.pageSize {
		return p, nil
	}
	if n == 0 {
		return nil, errors.New("无效的 SQLite 页号 0")
	}
	off := int(n-1) * r.pageSize
	if off < 0 || off+r.pageSize > len(r.data) {
		return nil, fmt.Errorf("SQLite 页 %d 超出文件范围", n)
	}
	return r.data[off : off+r.pageSize], nil
}

func readVarint(b []byte) (uint64, int) {
	var v uint64
	for i := 0; i < 8 && i < len(b); i++ {
		c := b[i]
		if c < 0x80 {
			return (v << 7) | uint64(c), i + 1
		}
		v = (v << 7) | uint64(c&0x7f)
	}
	if len(b) >= 9 {
		return (v << 8) | uint64(b[8]), 9
	}
	return 0, 0
}

func (r *sqliteReader) tableRows(rootPage uint32) ([][]any, error) {
	var rows [][]any
	visited := map[uint32]bool{}
	var walk func(pg uint32, depth int) error
	walk = func(pg uint32, depth int) error {
		if pg == 0 || depth > 64 {
			return errors.New("SQLite B-tree 结构异常")
		}
		if visited[pg] {
			return errors.New("SQLite B-tree 存在环")
		}
		visited[pg] = true
		page, err := r.page(pg)
		if err != nil {
			return err
		}
		off := 0
		if pg == 1 {
			off = 100
		}
		if off+8 > len(page) {
			return errors.New("SQLite 页头越界")
		}
		typ := page[off]
		switch typ {
		case 0x0D: // 叶子表页
			cellCount := int(binary.BigEndian.Uint16(page[off+3 : off+5]))
			for i := 0; i < cellCount; i++ {
				p := off + 8 + i*2
				if p+2 > len(page) {
					return errors.New("SQLite 单元指针越界")
				}
				cellOff := int(binary.BigEndian.Uint16(page[p : p+2]))
				rec, err := r.readLeafCell(page, cellOff)
				if err != nil {
					return err
				}
				rows = append(rows, rec)
			}
		case 0x05: // 内部表页
			if off+12 > len(page) {
				return errors.New("SQLite 内部页头越界")
			}
			cellCount := int(binary.BigEndian.Uint16(page[off+3 : off+5]))
			rightMost := binary.BigEndian.Uint32(page[off+8 : off+12])
			for i := 0; i < cellCount; i++ {
				p := off + 12 + i*2
				if p+2 > len(page) {
					return errors.New("SQLite 单元指针越界")
				}
				cellOff := int(binary.BigEndian.Uint16(page[p : p+2]))
				if cellOff+4 > len(page) {
					return errors.New("SQLite 内部单元越界")
				}
				child := binary.BigEndian.Uint32(page[cellOff : cellOff+4])
				if err := walk(child, depth+1); err != nil {
					return err
				}
			}
			if err := walk(rightMost, depth+1); err != nil {
				return err
			}
		default:
			return fmt.Errorf("SQLite 页类型不受支持: 0x%02x", typ)
		}
		return nil
	}
	if err := walk(rootPage, 0); err != nil {
		return nil, err
	}
	return rows, nil
}

func (r *sqliteReader) readLeafCell(page []byte, cellOff int) ([]any, error) {
	if cellOff < 0 || cellOff >= len(page) {
		return nil, errors.New("SQLite 单元偏移越界")
	}
	pos := cellOff
	payloadLen, n1 := readVarint(page[pos:])
	if n1 == 0 {
		return nil, errors.New("SQLite 单元 payload 长度无效")
	}
	pos += n1
	_, n2 := readVarint(page[pos:])
	if n2 == 0 {
		return nil, errors.New("SQLite 单元 rowid 无效")
	}
	pos += n2
	if payloadLen > 64*1024*1024 {
		return nil, errors.New("SQLite payload 过大")
	}
	pLen := int(payloadLen)
	usable := r.usable
	maxLocal := usable - 35
	minLocal := ((usable - 12) * 32 / 255) - 23
	local := pLen
	if pLen > maxLocal {
		if usable-4 <= 0 {
			return nil, errors.New("SQLite 可用页大小无效")
		}
		local = minLocal + (pLen-minLocal)%(usable-4)
		if local > maxLocal {
			local = minLocal
		}
	}
	if pos+local > len(page) {
		return nil, errors.New("SQLite 单元本地数据越界")
	}
	buf := make([]byte, 0, pLen)
	buf = append(buf, page[pos:pos+local]...)
	if local < pLen {
		if pos+local+4 > len(page) {
			return nil, errors.New("SQLite 溢出页指针越界")
		}
		ovfl := binary.BigEndian.Uint32(page[pos+local : pos+local+4])
		guard := 0
		for len(buf) < pLen {
			if ovfl == 0 {
				break
			}
			guard++
			if guard > 100000 {
				return nil, errors.New("SQLite 溢出页链过长")
			}
			ovPage, err := r.page(ovfl)
			if err != nil {
				return nil, err
			}
			if len(ovPage) < 4 {
				return nil, errors.New("SQLite 溢出页过短")
			}
			next := binary.BigEndian.Uint32(ovPage[0:4])
			want := pLen - len(buf)
			take := usable - 4
			if take > want {
				take = want
			}
			if take > len(ovPage)-4 {
				take = len(ovPage) - 4
			}
			if take <= 0 {
				break
			}
			buf = append(buf, ovPage[4:4+take]...)
			ovfl = next
		}
	}
	return r.decodeRecord(buf)
}

func (r *sqliteReader) decodeSQLiteText(b []byte) string {
	switch r.textEncoding {
	case 2: // UTF-16LE
		if len(b)%2 != 0 {
			b = b[:len(b)-1]
		}
		u := make([]uint16, len(b)/2)
		for i := range u {
			u[i] = binary.LittleEndian.Uint16(b[i*2:])
		}
		return string(utf16.Decode(u))
	case 3: // UTF-16BE
		if len(b)%2 != 0 {
			b = b[:len(b)-1]
		}
		u := make([]uint16, len(b)/2)
		for i := range u {
			u[i] = binary.BigEndian.Uint16(b[i*2:])
		}
		return string(utf16.Decode(u))
	default:
		return string(b)
	}
}

func (r *sqliteReader) decodeRecord(payload []byte) ([]any, error) {
	hdrSizeU, n := readVarint(payload)
	if n == 0 {
		return nil, errors.New("SQLite 记录头无效")
	}
	hdrSize := int(hdrSizeU)
	if hdrSize < n || hdrSize > len(payload) {
		return nil, errors.New("SQLite 记录头长度无效")
	}
	serialTypes := []uint64{}
	pos := n
	for pos < hdrSize {
		st, m := readVarint(payload[pos:])
		if m == 0 {
			return nil, errors.New("SQLite 记录序列类型无效")
		}
		serialTypes = append(serialTypes, st)
		pos += m
	}
	bodyPos := hdrSize
	values := make([]any, 0, len(serialTypes))
	remaining := func() int { return len(payload) - bodyPos }
	for _, st := range serialTypes {
		switch {
		case st == 0:
			values = append(values, nil)
		case st == 1:
			if remaining() < 1 {
				return nil, errors.New("SQLite 记录数据截断")
			}
			values = append(values, int64(int8(payload[bodyPos])))
			bodyPos++
		case st == 2:
			if remaining() < 2 {
				return nil, errors.New("SQLite 记录数据截断")
			}
			values = append(values, int64(int16(binary.BigEndian.Uint16(payload[bodyPos:]))))
			bodyPos += 2
		case st == 3:
			if remaining() < 3 {
				return nil, errors.New("SQLite 记录数据截断")
			}
			v := int32(payload[bodyPos])<<16 | int32(payload[bodyPos+1])<<8 | int32(payload[bodyPos+2])
			if v&0x800000 != 0 {
				v |= ^int32(0xFFFFFF)
			}
			values = append(values, int64(v))
			bodyPos += 3
		case st == 4:
			if remaining() < 4 {
				return nil, errors.New("SQLite 记录数据截断")
			}
			values = append(values, int64(int32(binary.BigEndian.Uint32(payload[bodyPos:]))))
			bodyPos += 4
		case st == 5:
			if remaining() < 6 {
				return nil, errors.New("SQLite 记录数据截断")
			}
			v := int64(payload[bodyPos])<<40 | int64(payload[bodyPos+1])<<32 |
				int64(payload[bodyPos+2])<<24 | int64(payload[bodyPos+3])<<16 |
				int64(payload[bodyPos+4])<<8 | int64(payload[bodyPos+5])
			if v&(int64(1)<<47) != 0 {
				v |= ^int64(0xFFFFFFFFFFFF)
			}
			values = append(values, v)
			bodyPos += 6
		case st == 6:
			if remaining() < 8 {
				return nil, errors.New("SQLite 记录数据截断")
			}
			values = append(values, int64(binary.BigEndian.Uint64(payload[bodyPos:])))
			bodyPos += 8
		case st == 7:
			if remaining() < 8 {
				return nil, errors.New("SQLite 记录数据截断")
			}
			values = append(values, math.Float64frombits(binary.BigEndian.Uint64(payload[bodyPos:])))
			bodyPos += 8
		case st == 8:
			values = append(values, int64(0))
		case st == 9:
			values = append(values, int64(1))
		case st == 10 || st == 11:
			values = append(values, nil)
		default:
			if st%2 == 0 {
				size := int((st - 12) / 2)
				if size < 0 || remaining() < size {
					return nil, errors.New("SQLite 记录 BLOB 截断")
				}
				cp := make([]byte, size)
				copy(cp, payload[bodyPos:bodyPos+size])
				values = append(values, cp)
				bodyPos += size
			} else {
				size := int((st - 13) / 2)
				if size < 0 || remaining() < size {
					return nil, errors.New("SQLite 记录文本截断")
				}
				values = append(values, r.decodeSQLiteText(payload[bodyPos:bodyPos+size]))
				bodyPos += size
			}
		}
	}
	return values, nil
}

// parseCreateTableColumns 从 CREATE TABLE 语句中按顺序提取列名（跳过表级约束）。
func parseCreateTableColumns(sql string) []string {
	open := strings.Index(sql, "(")
	if open < 0 {
		return nil
	}
	segs := []string{}
	depth := 0
	var cur strings.Builder
	var quoteClose byte
	for i := open; i < len(sql); i++ {
		c := sql[i]
		if quoteClose != 0 {
			cur.WriteByte(c)
			if c == quoteClose {
				quoteClose = 0
			}
			continue
		}
		switch c {
		case '\'', '"', '\x60':
			quoteClose = c
			cur.WriteByte(c)
		case '[':
			quoteClose = ']'
			cur.WriteByte(c)
		case '(':
			depth++
			if depth > 1 {
				cur.WriteByte(c)
			}
		case ')':
			if depth == 1 {
				segs = append(segs, cur.String())
				return extractColumnNames(segs)
			}
			depth--
			cur.WriteByte(c)
		case ',':
			if depth == 1 {
				segs = append(segs, cur.String())
				cur.Reset()
			} else {
				cur.WriteByte(c)
			}
		default:
			cur.WriteByte(c)
		}
	}
	return extractColumnNames(segs)
}

func extractColumnNames(segs []string) []string {
	out := []string{}
	for _, seg := range segs {
		s := strings.TrimSpace(seg)
		if s == "" {
			continue
		}
		var name string
		switch s[0] {
		case '"', '\'', '\x60':
			q := s[0]
			if end := strings.IndexByte(s[1:], q); end >= 0 {
				name = s[1 : 1+end]
			} else {
				name = s[1:]
			}
		case '[':
			if end := strings.IndexByte(s[1:], ']'); end >= 0 {
				name = s[1 : 1+end]
			} else {
				name = s[1:]
			}
		default:
			if idx := strings.IndexAny(s, " \t\r\n("); idx >= 0 {
				name = s[:idx]
			} else {
				name = s
			}
		}
		switch strings.ToUpper(name) {
		case "PRIMARY", "UNIQUE", "CHECK", "FOREIGN", "CONSTRAINT":
			continue
		}
		if name != "" {
			out = append(out, strings.ToLower(name))
		}
	}
	return out
}

// readCookieRows 只读解析 SQLite 格式的浏览器 Cookies 数据库，返回 cookies 表的行。
func readCookieRows(dbData, walData []byte) ([]sqliteCookieRow, error) {
	r, err := openSQLiteReader(dbData, walData)
	if err != nil {
		return nil, err
	}
	master, err := r.tableRows(1)
	if err != nil {
		return nil, err
	}
	var rootPage uint32
	var createSQL string
	found := false
	for _, row := range master {
		if len(row) < 5 {
			continue
		}
		typ, _ := row[0].(string)
		name, _ := row[1].(string)
		if typ != "table" || name != "cookies" {
			continue
		}
		switch rp := row[3].(type) {
		case int64:
			rootPage = uint32(rp)
		case float64:
			rootPage = uint32(rp)
		}
		if sq, ok := row[4].(string); ok {
			createSQL = sq
		}
		found = true
		break
	}
	if !found || rootPage == 0 {
		return nil, errors.New("浏览器 Cookie 数据库中没有 cookies 表")
	}
	cols := parseCreateTableColumns(createSQL)
	idx := map[string]int{}
	for i, c := range cols {
		idx[c] = i
	}
	need := []string{"host_key", "name", "value", "encrypted_value", "expires_utc"}
	for _, n := range need {
		if _, ok := idx[n]; !ok {
			return nil, fmt.Errorf("cookies 表缺少列: %s", n)
		}
	}
	rawRows, err := r.tableRows(rootPage)
	if err != nil {
		return nil, err
	}
	get := func(row []any, i int) any {
		if i < 0 || i >= len(row) {
			return nil
		}
		return row[i]
	}
	toText := func(v any) string {
		switch x := v.(type) {
		case string:
			return x
		case []byte:
			return string(x)
		case int64:
			return fmt.Sprintf("%d", x)
		case float64:
			return jsNumString(x)
		}
		return ""
	}
	toBytes := func(v any) []byte {
		switch x := v.(type) {
		case []byte:
			return x
		case string:
			return []byte(x)
		}
		return nil
	}
	out := make([]sqliteCookieRow, 0, len(rawRows))
	for _, row := range rawRows {
		nameVal := get(row, idx["name"])
		rowOut := sqliteCookieRow{
			hostKey:        toText(get(row, idx["host_key"])),
			name:           toText(nameVal),
			nameMissing:    nameVal == nil,
			value:          toText(get(row, idx["value"])),
			encryptedValue: toBytes(get(row, idx["encrypted_value"])),
			expiresUTC:     0,
		}
		switch e := get(row, idx["expires_utc"]).(type) {
		case int64:
			rowOut.expiresUTC = float64(e)
		case float64:
			rowOut.expiresUTC = e
		case string:
			rowOut.expiresUTC = jsNumber(e)
		}
		out = append(out, rowOut)
	}
	return out, nil
}
