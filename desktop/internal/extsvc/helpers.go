// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

// truthy 模拟 JS 的真值判断（nil/""/0/NaN/false 为假，其余为真）。
func truthy(v any) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		return x != ""
	case float64:
		return x != 0 && !math.IsNaN(x)
	case float32:
		return x != 0 && !math.IsNaN(float64(x))
	case int:
		return x != 0
	case int64:
		return x != 0
	case json.Number:
		f, err := x.Float64()
		return err == nil && f != 0 && !math.IsNaN(f)
	default:
		return true
	}
}

// firstTruthy 等价于 JS 的 a || b || c：返回第一个真值，全为假值时返回最后一个。
func firstTruthy(vals ...any) any {
	if len(vals) == 0 {
		return nil
	}
	for _, v := range vals[:len(vals)-1] {
		if truthy(v) {
			return v
		}
	}
	return vals[len(vals)-1]
}

// jsNumber 模拟 JS 的 Number() 转换。注意 map 中缺失键与 JSON null 都表现为 nil，这里按 0 处理。
func jsNumber(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case float64:
		return x
	case float32:
		return float64(x)
	case int:
		return float64(x)
	case int64:
		return float64(x)
	case json.Number:
		if f, err := x.Float64(); err == nil {
			return f
		}
		return math.NaN()
	case bool:
		if x {
			return 1
		}
		return 0
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0
		}
		switch s {
		case "Infinity", "+Infinity":
			return math.Inf(1)
		case "-Infinity":
			return math.Inf(-1)
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return math.NaN()
		}
		return f
	default:
		return math.NaN()
	}
}

func isTruthyNum(f float64) bool { return f != 0 && !math.IsNaN(f) }

func numOr(v any, def float64) float64 {
	f := jsNumber(v)
	if isTruthyNum(f) {
		return f
	}
	return def
}

// firstTruthyNum 等价于 Number(a) || Number(b) || c 这类链式取值。
func firstTruthyNum(vals ...float64) float64 {
	if len(vals) == 0 {
		return 0
	}
	for _, v := range vals[:len(vals)-1] {
		if isTruthyNum(v) {
			return v
		}
	}
	return vals[len(vals)-1]
}

// jsNumString 近似 JS 的 String(number)。
func jsNumString(f float64) string {
	if math.IsNaN(f) {
		return "NaN"
	}
	if math.IsInf(f, 1) {
		return "Infinity"
	}
	if math.IsInf(f, -1) {
		return "-Infinity"
	}
	if f == 0 {
		return "0"
	}
	if f == math.Trunc(f) && math.Abs(f) < 1e21 {
		return strconv.FormatFloat(f, 'f', -1, 64)
	}
	return strconv.FormatFloat(f, 'g', -1, 64)
}

// jsString 近似 JS 的 String()；nil（undefined/null）返回空串。
func jsString(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case float64:
		return jsNumString(x)
	case float32:
		return jsNumString(float64(x))
	case int:
		return strconv.Itoa(x)
	case int64:
		return strconv.FormatInt(x, 10)
	case json.Number:
		return x.String()
	case bool:
		if x {
			return "true"
		}
		return "false"
	case []byte:
		return string(x)
	default:
		return fmt.Sprint(x)
	}
}

func asMap(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return nil
}

func asSlice(v any) []any {
	if a, ok := v.([]any); ok {
		return a
	}
	return nil
}

// isArray 模拟 Array.isArray，兼容测试中直接构造的强类型切片。
func isArray(v any) ([]any, bool) {
	switch x := v.(type) {
	case []any:
		return x, true
	case []map[string]any:
		out := make([]any, len(x))
		for i := range x {
			out[i] = x[i]
		}
		return out, true
	case []string:
		out := make([]any, len(x))
		for i := range x {
			out[i] = x[i]
		}
		return out, true
	}
	return nil, false
}

// asMapSlice 把 problems 等字段统一成 []map[string]any。
func asMapSlice(v any) []map[string]any {
	switch x := v.(type) {
	case []map[string]any:
		return x
	case []any:
		out := make([]map[string]any, 0, len(x))
		for _, item := range x {
			if m := asMap(item); m != nil {
				out = append(out, m)
			}
		}
		return out
	}
	return nil
}

func clampF(v, lo, hi float64) float64 {
	if math.IsNaN(v) {
		return math.NaN()
	}
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func clampRound(v, lo, hi float64) float64 {
	return math.Round(clampF(v, lo, hi))
}

// clampRoundAny 与 Math.max/min + Math.round 一致；NaN 时返回 nil（JSON 序列化为 null，同 JSON.stringify(NaN)）。
func clampRoundAny(v, lo, hi float64) any {
	if math.IsNaN(v) {
		return nil
	}
	return math.Round(clampF(v, lo, hi))
}

func numEquals(v any, n float64) bool {
	switch x := v.(type) {
	case float64:
		return x == n
	case float32:
		return float64(x) == n
	case int:
		return float64(x) == n
	case int64:
		return float64(x) == n
	case json.Number:
		f, err := x.Float64()
		return err == nil && f == n
	}
	return false
}

// encodeURIComponent 与 JS encodeURIComponent 保持一致。
func encodeURIComponent(s string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
			c == '-' || c == '_' || c == '.' || c == '!' || c == '~' || c == '*' || c == '\'' || c == '(' || c == ')' {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('%')
		b.WriteByte(hex[c>>4])
		b.WriteByte(hex[c&0x0f])
	}
	return b.String()
}

func cloneHeaders(h map[string]string) map[string]string {
	out := make(map[string]string, len(h)+1)
	for k, v := range h {
		out[k] = v
	}
	return out
}

func sleepMS(ms int) {
	if ms > 0 {
		time.Sleep(time.Duration(ms) * time.Millisecond)
	}
}

func sleepDur(d time.Duration) {
	if d > 0 {
		time.Sleep(d)
	}
}

func siteName(site string) string {
	if m := SiteMeta[site]; m != nil {
		if s, ok := m["name"].(string); ok && s != "" {
			return s
		}
	}
	return site
}

func siteHome(site string) string {
	if m := SiteMeta[site]; m != nil {
		if s, ok := m["home"].(string); ok {
			return s
		}
	}
	return ""
}

func siteDomains(site string) []string {
	m := SiteMeta[site]
	if m == nil {
		return nil
	}
	switch d := m["domains"].(type) {
	case []string:
		return d
	case []any:
		out := make([]string, 0, len(d))
		for _, x := range d {
			if s, ok := x.(string); ok {
				out = append(out, s)
			}
		}
		return out
	}
	return nil
}
