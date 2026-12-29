// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"math"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"
)

// MaxOutputBytes 输出上限（64 MB），与 lib/judge.js 一致。
const MaxOutputBytes = 64 * 1024 * 1024

// crlfToLF 等价于 JS 的 replace(/\r\n?/g, '\n')。
func crlfToLF(s string) string {
	s = strings.ReplaceAll(s, "\r\n", "\n")
	return strings.ReplaceAll(s, "\r", "\n")
}

// normalizeLoose 宽松比对：统一换行、去每行行末空白、去末尾空行。
func normalizeLoose(s string) string {
	s = crlfToLF(s)
	lines := strings.Split(s, "\n")
	for i, line := range lines {
		lines[i] = strings.TrimRight(line, " \t")
	}
	return strings.TrimRight(strings.Join(lines, "\n"), "\n")
}

// tokensOf 按空白切分 token（JS 的 split(/\s+/)）。
func tokensOf(s string) []string {
	s = crlfToLF(s)
	return strings.FieldsFunc(s, unicode.IsSpace)
}

func sliceRunes(s string, n int) string {
	if n < 0 {
		return ""
	}
	if len(s) <= n {
		return s
	}
	count := 0
	for i := range s {
		if count == n {
			return s[:i]
		}
		count++
	}
	return s
}

func makeDiff(actual, expected string, strict bool) map[string]any {
	A := strings.Split(crlfToLF(actual), "\n")
	E := strings.Split(crlfToLF(expected), "\n")
	f := func(line string) string {
		if strict {
			return line
		}
		return strings.TrimRight(line, " \t")
	}
	max := len(A)
	if len(E) > max {
		max = len(E)
	}
	at := -1
	for i := 0; i < max; i++ {
		a := "\x00MISSING"
		if i < len(A) {
			a = f(A[i])
		}
		e := "\x00MISSING"
		if i < len(E) {
			e = f(E[i])
		}
		if a != e {
			at = i
			break
		}
	}
	if at == -1 {
		return nil
	}
	ctxStart := at - 2
	if ctxStart < 0 {
		ctxStart = 0
	}
	ctxEnd := at + 3
	if ctxEnd > max {
		ctxEnd = max
	}
	expectedCtx := make([]map[string]any, 0, ctxEnd-ctxStart)
	actualCtx := make([]map[string]any, 0, ctxEnd-ctxStart)
	for i := ctxStart; i < ctxEnd; i++ {
		et := ""
		if i < len(E) {
			et = sliceRunes(E[i], 400)
		}
		atx := ""
		if i < len(A) {
			atx = sliceRunes(A[i], 400)
		}
		expectedCtx = append(expectedCtx, map[string]any{"no": i + 1, "text": et, "missing": i >= len(E)})
		actualCtx = append(actualCtx, map[string]any{"no": i + 1, "text": atx, "missing": i >= len(A)})
	}
	exp := ""
	if at < len(E) {
		exp = sliceRunes(E[at], 400)
	}
	act := ""
	if at < len(A) {
		act = sliceRunes(A[at], 400)
	}
	return map[string]any{
		"line":            at + 1,
		"expected":        exp,
		"actual":          act,
		"expectedMissing": at >= len(E),
		"actualMissing":   at >= len(A),
		"expectedCtx":     expectedCtx,
		"actualCtx":       actualCtx,
	}
}

// compareOutput 返回 status（ac/pe/wa）与 diff（无差异为 nil）。
func compareOutput(actual, expected string, strict bool) (string, map[string]any) {
	a := crlfToLF(actual)
	e := crlfToLF(expected)
	tokensEqual := func() bool {
		ta := tokensOf(a)
		te := tokensOf(e)
		if len(ta) != len(te) {
			return false
		}
		for i := range ta {
			if ta[i] != te[i] {
				return false
			}
		}
		return true
	}
	if strict {
		if a == e {
			return "ac", nil
		}
		if tokensEqual() {
			return "pe", makeDiff(a, e, true)
		}
		return "wa", makeDiff(a, e, true)
	}
	if normalizeLoose(a) == normalizeLoose(e) {
		return "ac", nil
	}
	if tokensEqual() {
		return "pe", makeDiff(a, e, false)
	}
	return "wa", makeDiff(a, e, false)
}

// distributePoints 按题目分值分配 100 分（固定项优先）。
func distributePoints(tests []map[string]any) []int {
	n := len(tests)
	if n == 0 {
		return nil
	}
	base := 100 / n
	rem := 100 - base*n
	out := make([]int, n)
	for i, t := range tests {
		if t != nil {
			if v, ok := t["points"]; ok && v != nil {
				if f, okNum := toNumber(v); okNum && !math.IsNaN(f) && !math.IsInf(f, 0) {
					if f < 0 {
						out[i] = 0
					} else {
						out[i] = int(f)
					}
					continue
				}
			}
		}
		p := base
		if i < rem {
			p++
		}
		out[i] = p
	}
	return out
}

// decodeBuffer 等价于 lib/judge.js 的 decodeBuffer：先严格 UTF-8，再严格 GB18030，最后按 UTF-8 宽容替换。
func decodeBuffer(buf []byte) string {
	if len(buf) == 0 {
		return ""
	}
	if utf8.Valid(buf) {
		return string(buf)
	}
	dec := simplifiedchinese.GB18030.NewDecoder()
	if out, _, err := transform.Bytes(dec, buf); err == nil {
		return string(out)
	}
	return strings.ToValidUTF8(string(buf), "\uFFFD")
}

// toNumber 模拟 JS Number(v)（字符串按十进制解析）。ok=false 表示 NaN。
func toNumber(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		return x, true
	case float32:
		return float64(x), true
	case int:
		return float64(x), true
	case int64:
		return float64(x), true
	case int32:
		return float64(x), true
	case bool:
		if x {
			return 1, true
		}
		return 0, true
	case nil:
		return 0, true
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0, true
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return math.NaN(), false
		}
		return f, true
	}
	return math.NaN(), false
}

func asInt(v any, def int) int {
	f, ok := toNumber(v)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
		return def
	}
	return int(f)
}

func asString(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	if s, ok := m[key].(string); ok {
		return s
	}
	return ""
}

func asBool(m map[string]any, key string) bool {
	if m == nil {
		return false
	}
	b, _ := m[key].(bool)
	return b
}

func asSlice(v any) []any {
	s, _ := v.([]any)
	return s
}

// asMapSlice 兼容 []map[string]any（Go 内部构造）与 []any（JSON 解码）。
func asMapSlice(v any) []map[string]any {
	switch arr := v.(type) {
	case []map[string]any:
		return arr
	case []any:
		out := make([]map[string]any, 0, len(arr))
		for _, x := range arr {
			if m := asMap(x); m != nil {
				out = append(out, m)
			} else {
				out = append(out, map[string]any{})
			}
		}
		return out
	}
	return nil
}

func asMap(v any) map[string]any {
	switch m := v.(type) {
	case map[string]any:
		return m
	case map[string]string:
		out := make(map[string]any, len(m))
		for k, v := range m {
			out[k] = v
		}
		return out
	}
	return nil
}

func sliceText(s string, n int) string { return sliceRunes(s, n) }

// readCappedFile 由各平台/沙箱实现复用：截取不超过 cap 字节。
func capBytes(b []byte, cap int64) []byte {
	if int64(len(b)) > cap {
		return b[:cap]
	}
	return b
}
