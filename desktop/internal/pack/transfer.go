// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package pack

import (
	"encoding/json"
	"errors"
	"math"
	"strings"
	"time"
	"unicode/utf16"
)

// 题目包（.zip）导入导出，与 lib/transfer.js 保持等价。
//
// 包结构：
//
//	manifest.json                      { format, version, exportedAt, problems:[{dir,id,title}] }
//	<dir>/problem.json                 题面字段 + 特殊评判配置 + samples/tests 的文件引用
//	<dir>/samples/1.in, 1.out          展示样例
//	<dir>/tests/1.in, 1.out            测试点
const (
	PackFormat   = "ojq-problem-pack"
	PackVersion  = 1
	MaxPackBytes = 64 * 1024 * 1024
)

const maxEntryBytes = 16 * 1024 * 1024

func jsStringOrEmpty(raw any) string {
	if !jsTruthy(raw) {
		return ""
	}
	return jsString(raw)
}

func safeDirName(raw any, fallback string) string {
	var b strings.Builder
	units := utf16.Encode([]rune(jsStringOrEmpty(raw)))
	for _, u := range units {
		if (u >= 'A' && u <= 'Z') || (u >= 'a' && u <= 'z') || (u >= '0' && u <= '9') || u == '_' || u == '.' || u == '-' {
			b.WriteByte(byte(u))
		} else {
			b.WriteByte('_')
		}
	}
	base := strings.TrimLeft(b.String(), "._")
	if base == "" {
		return fallback
	}
	return base
}

func normalizeKey(name string) string {
	s := strings.ReplaceAll(name, "\\", "/")
	if strings.HasPrefix(s, "./") {
		s = s[2:]
	}
	return s
}

func isSafeEntry(name string) bool {
	if name == "" || utf16Len(name) > 400 {
		return false
	}
	if strings.HasPrefix(name, "/") {
		return false
	}
	if len(name) >= 2 && ((name[0] >= 'A' && name[0] <= 'Z') || (name[0] >= 'a' && name[0] <= 'z')) && name[1] == ':' {
		return false
	}
	if strings.Contains(name, "..") {
		return false
	}
	return true
}

func isProblemJSONKey(name string) bool {
	const suffix = "problem.json"
	if len(name) < len(suffix) {
		return false
	}
	if !strings.EqualFold(name[len(name)-len(suffix):], suffix) {
		return false
	}
	prefix := name[:len(name)-len(suffix)]
	return prefix == "" || strings.HasSuffix(prefix, "/")
}

// packProblem 把一个题目展开成包内文件（不含 manifest）。
func packProblem(problem map[string]any, dir string) []zipFile {
	files := make([]zipFile, 0)
	base := ""
	if dir != "" {
		base = dir + "/"
	}
	meta := cloneMap(problem)
	samples, _ := anySlice(meta["samples"])
	if samples == nil {
		samples = []any{}
	}
	tests, _ := anySlice(meta["tests"])
	if tests == nil {
		tests = []any{}
	}
	delete(meta, "samples")
	delete(meta, "tests")
	delete(meta, "createdAt")
	delete(meta, "updatedAt")

	sampleRefs := make([]any, 0, len(samples))
	for i, sv := range samples {
		n := i + 1
		inName := "samples/" + itoa(n) + ".in"
		outName := "samples/" + itoa(n) + ".out"
		sm, _ := anyMap(sv)
		files = append(files, zipFile{name: base + inName, data: []byte(fieldOrEmpty(sm, "input"))})
		files = append(files, zipFile{name: base + outName, data: []byte(fieldOrEmpty(sm, "output"))})
		sampleRefs = append(sampleRefs, map[string]any{
			"inputFile":  inName,
			"outputFile": outName,
		})
	}

	testRefs := make([]any, 0, len(tests))
	for i, tv := range tests {
		n := i + 1
		inName := "tests/" + itoa(n) + ".in"
		outName := "tests/" + itoa(n) + ".out"
		tm, _ := anyMap(tv)
		files = append(files, zipFile{name: base + inName, data: []byte(fieldOrEmpty(tm, "input"))})
		files = append(files, zipFile{name: base + outName, data: []byte(fieldOrEmpty(tm, "output"))})
		ref := map[string]any{
			"inputFile":  inName,
			"outputFile": outName,
		}
		if tm != nil {
			if pv, ok := tm["points"]; ok {
				if f, isNum := toFloat(pv); isNum {
					if math.IsNaN(f) || math.IsInf(f, 0) {
						ref["points"] = nil
					} else {
						ref["points"] = f
					}
				}
			}
			if nv, ok := tm["note"]; ok {
				if s, isStr := nv.(string); isStr && s != "" {
					ref["note"] = s
				}
			}
		}
		testRefs = append(testRefs, ref)
	}

	meta["format"] = "ojq-problem"
	meta["formatVersion"] = 1
	meta["samples"] = sampleRefs
	meta["tests"] = testRefs
	files = append(files, zipFile{name: base + "problem.json", data: marshalPretty(meta)})
	return files
}

// ExportPack 导出若干题目为一个 zip。
func ExportPack(problems []map[string]any) []byte {
	list := problems
	if list == nil {
		list = []map[string]any{}
	}
	files := make([]zipFile, 0)
	manifest := make([]any, 0, len(list))
	for idx, p := range list {
		var rawID any
		if p != nil {
			rawID = p["id"]
		}
		dir := safeDirName(rawID, "P"+pad4(idx+1))
		files = append(files, packProblem(p, dir)...)

		manifestID := any("")
		manifestTitle := any("")
		if p != nil {
			if v, ok := p["id"]; ok && jsTruthy(v) {
				manifestID = v
			}
			if v, ok := p["title"]; ok && jsTruthy(v) {
				manifestTitle = v
			}
		}
		manifest = append(manifest, map[string]any{
			"dir":   dir,
			"id":    manifestID,
			"title": manifestTitle,
		})
	}
	files = append(files, zipFile{
		name: "manifest.json",
		data: marshalPretty(map[string]any{
			"format":     PackFormat,
			"version":    PackVersion,
			"exportedAt": time.Now().UTC().Format("2006-01-02T15:04:05.000Z"),
			"count":      len(manifest),
			"problems":   manifest,
		}),
	})
	return createZip(files)
}

func caseFromEntry(raw any, dirPrefix string, entries *packEntryMap, withPoints bool) map[string]any {
	item := make(map[string]any)
	readRef := func(ref string) string {
		if ref == "" {
			return ""
		}
		key := normalizeKey(dirPrefix + ref)
		if buf, ok := entries.get(key); ok {
			return decodeUTF8(buf)
		}
		return ""
	}
	c, _ := anyMap(raw)
	if c == nil {
		c = map[string]any{}
	}
	inFile, hasInFile := stringField(c, "inputFile")
	outFile, hasOutFile := stringField(c, "outputFile")
	if hasInFile || hasOutFile {
		item["input"] = readRef(inFile)
		item["output"] = readRef(outFile)
	} else {
		if in, ok := stringField(c, "input"); ok {
			item["input"] = in
		} else {
			item["input"] = ""
		}
		if out, ok := stringField(c, "output"); ok {
			item["output"] = out
		} else {
			item["output"] = ""
		}
	}
	if withPoints {
		if pv, ok := c["points"]; ok {
			if f, isNum := toFloat(pv); isNum && isFiniteFloat(f) {
				item["points"] = f
			}
		}
	}
	if nv, ok := c["note"]; ok {
		if s, isStr := nv.(string); isStr && s != "" {
			units := utf16.Encode([]rune(s))
			if len(units) > 500 {
				s = string(utf16.Decode(units[:500]))
			}
			item["note"] = s
		}
	}
	return item
}

type packEntryMap struct {
	order  []string
	values map[string][]byte
}

func newPackEntryMap() *packEntryMap {
	return &packEntryMap{order: make([]string, 0), values: make(map[string][]byte)}
}

func (m *packEntryMap) set(k string, v []byte) {
	if _, exists := m.values[k]; !exists {
		m.order = append(m.order, k)
	}
	m.values[k] = v
}

func (m *packEntryMap) get(k string) ([]byte, bool) {
	v, ok := m.values[k]
	return v, ok
}

// ParsePack 解析题目包，兼容 manifest/多 problem.json/根目录 problem.json。
func ParsePack(buf []byte) (problems []map[string]any, warnings []string, err error) {
	if buf == nil {
		return nil, nil, errors.New("缺少压缩包内容")
	}
	if len(buf) > MaxPackBytes {
		return nil, nil, errors.New("压缩包超过 64 MB 上限")
	}
	entries, err := readZip(buf)
	if err != nil {
		return nil, nil, err
	}
	entryMap := newPackEntryMap()
	warnings = make([]string, 0)
	for _, e := range entries {
		name := normalizeKey(e.name)
		if strings.HasSuffix(name, "/") {
			continue
		}
		if !isSafeEntry(name) {
			warnings = append(warnings, "已跳过不安全的路径："+e.name)
			continue
		}
		if len(e.data) > maxEntryBytes {
			return nil, warnings, errors.New("包内文件过大：" + e.name)
		}
		entryMap.set(name, e.data)
	}

	problemKeys := make([]string, 0)
	for _, name := range entryMap.order {
		if isProblemJSONKey(name) {
			problemKeys = append(problemKeys, name)
		}
	}
	if len(problemKeys) == 0 {
		return nil, warnings, errors.New("压缩包里没有找到 problem.json，可能不是题目包")
	}

	problems = make([]map[string]any, 0, len(problemKeys))
	for _, key := range problemKeys {
		dirPrefix := key[:len(key)-len("problem.json")]
		raw, _ := entryMap.get(key)
		var parsed any
		if err := json.Unmarshal([]byte(decodeUTF8(raw)), &parsed); err != nil {
			warnings = append(warnings, "problem.json 解析失败（"+key+"）："+err.Error())
			continue
		}
		var meta map[string]any
		switch v := parsed.(type) {
		case map[string]any:
			meta = v
		case []any:
			// JS 中数组也是 typeof 'object'，展开后只带数字索引键。
			meta = make(map[string]any, len(v))
			for i, elem := range v {
				meta[itoa(i)] = elem
			}
		default:
			warnings = append(warnings, "problem.json 内容无效："+key)
			continue
		}
		if meta == nil {
			warnings = append(warnings, "problem.json 内容无效："+key)
			continue
		}
		item := cloneMap(meta)
		delete(item, "format")
		delete(item, "formatVersion")
		sampleRaw, _ := anySlice(meta["samples"])
		if sampleRaw == nil {
			sampleRaw = []any{}
		}
		testRaw, _ := anySlice(meta["tests"])
		if testRaw == nil {
			testRaw = []any{}
		}
		if len(sampleRaw) > 100 {
			sampleRaw = sampleRaw[:100]
		}
		if len(testRaw) > 100 {
			testRaw = testRaw[:100]
		}
		itemSamples := make([]any, 0, len(sampleRaw))
		for _, s := range sampleRaw {
			itemSamples = append(itemSamples, caseFromEntry(s, dirPrefix, entryMap, false))
		}
		itemTests := make([]any, 0, len(testRaw))
		for _, t := range testRaw {
			itemTests = append(itemTests, caseFromEntry(t, dirPrefix, entryMap, true))
		}
		item["samples"] = itemSamples
		item["tests"] = itemTests
		item["__packDir"] = dirPrefix
		problems = append(problems, item)
	}
	if len(problems) == 0 {
		return nil, warnings, errors.New("压缩包里没有可导入的题目")
	}
	return problems, warnings, nil
}
