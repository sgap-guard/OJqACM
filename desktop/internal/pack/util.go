// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package pack

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"strconv"
	"strings"
	"unicode/utf16"
)

// jsTruthy 模拟 JavaScript 的真值判断。
func jsTruthy(v any) bool {
	if v == nil {
		return false
	}
	switch x := v.(type) {
	case bool:
		return x
	case string:
		return x != ""
	case json.Number:
		f, err := strconv.ParseFloat(string(x), 64)
		if err != nil {
			return string(x) != ""
		}
		return f != 0 && !math.IsNaN(f)
	}
	rv := reflect.ValueOf(v)
	if !rv.IsValid() {
		return false
	}
	switch rv.Kind() {
	case reflect.Bool:
		return rv.Bool()
	case reflect.String:
		return rv.String() != ""
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return rv.Int() != 0
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return rv.Uint() != 0
	case reflect.Float32, reflect.Float64:
		f := rv.Float()
		return f != 0 && !math.IsNaN(f)
	case reflect.Slice, reflect.Map:
		if rv.IsNil() {
			return false
		}
		return true
	case reflect.Ptr, reflect.Interface:
		return !rv.IsNil()
	default:
		return true
	}
}

// toFloat 判断值是否为数值并转成 float64（对应 JS 的 typeof === 'number'，并兼容 Go 数值类型）。
func toFloat(v any) (float64, bool) {
	if v == nil {
		return 0, false
	}
	switch x := v.(type) {
	case float64:
		return x, true
	case float32:
		return float64(x), true
	case int:
		return float64(x), true
	case int8:
		return float64(x), true
	case int16:
		return float64(x), true
	case int32:
		return float64(x), true
	case int64:
		return float64(x), true
	case uint:
		return float64(x), true
	case uint8:
		return float64(x), true
	case uint16:
		return float64(x), true
	case uint32:
		return float64(x), true
	case uint64:
		return float64(x), true
	case uintptr:
		return float64(x), true
	case json.Number:
		f, err := x.Float64()
		return f, err == nil
	}
	rv := reflect.ValueOf(v)
	if !rv.IsValid() {
		return 0, false
	}
	switch rv.Kind() {
	case reflect.Float32, reflect.Float64:
		return rv.Float(), true
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return float64(rv.Int()), true
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr:
		return float64(rv.Uint()), true
	}
	return 0, false
}

func isFiniteFloat(f float64) bool {
	return !math.IsNaN(f) && !math.IsInf(f, 0)
}

// jsNumberString 模拟 ECMAScript Number.prototype.toString() 的常用十进制格式。
func jsNumberString(f float64) string {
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
	if f < 0 {
		return "-" + jsNumberString(-f)
	}
	s := strconv.FormatFloat(f, 'e', -1, 64)
	idx := strings.IndexByte(s, 'e')
	if idx < 0 {
		return s
	}
	mant := s[:idx]
	exp, _ := strconv.Atoi(s[idx+1:])
	digits := strings.ReplaceAll(mant, ".", "")
	k := len(digits)
	n := exp + 1
	switch {
	case k <= n && n <= 21:
		return digits + strings.Repeat("0", n-k)
	case 0 < n && n <= 21:
		return digits[:n] + "." + digits[n:]
	case -6 < n && n <= 0:
		return "0." + strings.Repeat("0", -n) + digits
	default:
		var m string
		if k == 1 {
			m = digits
		} else {
			m = digits[:1] + "." + digits[1:]
		}
		e := n - 1
		sign := "+"
		if e < 0 {
			sign = "-"
			e = -e
		}
		return m + "e" + sign + strconv.Itoa(e)
	}
}

// anySlice 将 []any、[]string、[]int 等任意切片/数组转成 []any。
func anySlice(v any) ([]any, bool) {
	if v == nil {
		return nil, false
	}
	if s, ok := v.([]any); ok {
		return s, true
	}
	rv := reflect.ValueOf(v)
	if !rv.IsValid() || (rv.Kind() != reflect.Slice && rv.Kind() != reflect.Array) {
		return nil, false
	}
	n := rv.Len()
	out := make([]any, n)
	for i := 0; i < n; i++ {
		out[i] = rv.Index(i).Interface()
	}
	return out, true
}

// anyMap 将 map[string]any、map[string]string 等转成 map[string]any。
func anyMap(v any) (map[string]any, bool) {
	if v == nil {
		return nil, false
	}
	if m, ok := v.(map[string]any); ok {
		if m == nil {
			return nil, false
		}
		return m, true
	}
	rv := reflect.ValueOf(v)
	if !rv.IsValid() || rv.Kind() != reflect.Map || rv.Type().Key().Kind() != reflect.String {
		return nil, false
	}
	if rv.IsNil() {
		return nil, false
	}
	m := make(map[string]any, rv.Len())
	iter := rv.MapRange()
	for iter.Next() {
		m[iter.Key().String()] = iter.Value().Interface()
	}
	return m, true
}

func cloneMap(m map[string]any) map[string]any {
	out := make(map[string]any, len(m))
	for k, v := range m {
		out[k] = v
	}
	return out
}

func mapLookup(m map[string]any, key string) (any, bool) {
	if m == nil {
		return nil, false
	}
	v, ok := m[key]
	return v, ok
}

func stringField(m map[string]any, key string) (string, bool) {
	v, ok := mapLookup(m, key)
	if !ok {
		return "", false
	}
	s, ok := v.(string)
	return s, ok
}

// jsOr 对应 JS 的 (value || fallback)。
func jsOr(m map[string]any, key string, fallback any) any {
	v, ok := mapLookup(m, key)
	if !ok || !jsTruthy(v) {
		return fallback
	}
	return v
}

// fieldOrEmpty 对应 JS 的 String((obj && obj[key]) || ”)。
func fieldOrEmpty(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	v, ok := m[key]
	if !ok || !jsTruthy(v) {
		return ""
	}
	return jsString(v)
}

// mapConcat 对应字符串拼接里的 p[key]：缺失为 undefined，null 为 null。
func mapConcat(m map[string]any, key string) string {
	v, ok := mapLookup(m, key)
	if !ok {
		return "undefined"
	}
	return jsString(v)
}

// jsArrayJoin 对应 Array.prototype.join，null/undefined 元素视为空串。
func jsArrayJoin(items []any, sep string) string {
	parts := make([]string, len(items))
	for i, it := range items {
		if it != nil {
			parts[i] = jsString(it)
		}
	}
	return strings.Join(parts, sep)
}

// jsString 模拟 JavaScript 的 String(value)。
func jsString(v any) string {
	if v == nil {
		return "null"
	}
	switch x := v.(type) {
	case string:
		return x
	case bool:
		if x {
			return "true"
		}
		return "false"
	case json.Number:
		if f, err := strconv.ParseFloat(string(x), 64); err == nil {
			return jsNumberString(f)
		}
		return string(x)
	case []any:
		return jsArrayJoin(x, ",")
	case map[string]any:
		return "[object Object]"
	}
	if f, ok := toFloat(v); ok {
		return jsNumberString(f)
	}
	rv := reflect.ValueOf(v)
	if !rv.IsValid() {
		return ""
	}
	switch rv.Kind() {
	case reflect.Bool:
		if rv.Bool() {
			return "true"
		}
		return "false"
	case reflect.String:
		return rv.String()
	case reflect.Slice, reflect.Array:
		if arr, ok := anySlice(v); ok {
			return jsArrayJoin(arr, ",")
		}
	case reflect.Map, reflect.Struct:
		return "[object Object]"
	case reflect.Ptr, reflect.Interface:
		if rv.IsNil() {
			return "null"
		}
		return jsString(rv.Elem().Interface())
	}
	return fmt.Sprint(v)
}

// isJSSpaceRune 对应 ECMAScript 的 WhiteSpace / LineTerminator 集合（String.prototype.trim 与 \s）。
func isJSSpaceRune(r rune) bool {
	switch r {
	case '\t', '\n', '\v', '\f', '\r', ' ', 0x00A0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF:
		return true
	}
	return r >= 0x2000 && r <= 0x200A
}

func jsTrim(s string) string {
	return strings.TrimFunc(s, isJSSpaceRune)
}

func collapseJSSpaces(s string) string {
	var b strings.Builder
	inSpace := false
	for _, r := range s {
		if isJSSpaceRune(r) {
			if !inSpace {
				b.WriteByte(' ')
				inSpace = true
			}
		} else {
			b.WriteRune(r)
			inSpace = false
		}
	}
	return b.String()
}

func utf16Len(s string) int {
	return len(utf16.Encode([]rune(s)))
}

func utf16Slice(s string, max int) string {
	units := utf16.Encode([]rune(s))
	if len(units) <= max {
		return s
	}
	return string(utf16.Decode(units[:max]))
}

// decodeUTF8 对应 Node Buffer.toString('utf8')，非法字节替换为 U+FFFD。
func decodeUTF8(b []byte) string {
	return strings.ToValidUTF8(string(b), "\uFFFD")
}

func itoa(n int) string {
	return strconv.Itoa(n)
}

// pad4 对应 String(n).padStart(4, '0')。
func pad4(n int) string {
	s := strconv.Itoa(n)
	for len(s) < 4 {
		s = "0" + s
	}
	return s
}

// marshalPretty 对应 JSON.stringify(value, null, 2)，关闭 Go 的 HTML 转义且不附末尾换行。
func marshalPretty(v any) []byte {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(sanitizeJSON(v)); err != nil {
		// 正常 JSON 数据不会走到这里；保留一个合法兜底，避免导出 zip 时丢失条目。
		return []byte("null")
	}
	out := b.Bytes()
	if len(out) > 0 && out[len(out)-1] == '\n' {
		out = out[:len(out)-1]
	}
	res := make([]byte, len(out))
	copy(res, out)
	return res
}

func sanitizeJSON(v any) any {
	switch x := v.(type) {
	case float64:
		if math.IsNaN(x) || math.IsInf(x, 0) {
			return nil
		}
		return x
	case float32:
		f := float64(x)
		if math.IsNaN(f) || math.IsInf(f, 0) {
			return nil
		}
		return x
	case map[string]any:
		out := make(map[string]any, len(x))
		for k, val := range x {
			out[k] = sanitizeJSON(val)
		}
		return out
	case []any:
		out := make([]any, len(x))
		for i, val := range x {
			out[i] = sanitizeJSON(val)
		}
		return out
	default:
		return v
	}
}
