// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"regexp"
	"strconv"
	"strings"
)

var m3IDRe = regexp.MustCompile("^[A-Za-z0-9_-]{1,20}$")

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
		return x != 0
	case int:
		return x != 0
	case int64:
		return x != 0
	case json.Number:
		f, err := x.Float64()
		return err == nil && f != 0
	default:
		return true
	}
}

func jsNumber(v any) (float64, bool) {
	switch x := v.(type) {
	case float64:
		if math.IsNaN(x) {
			return 0, false
		}
		return x, true
	case float32:
		f := float64(x)
		if math.IsNaN(f) {
			return 0, false
		}
		return f, true
	case int:
		return float64(x), true
	case int64:
		return float64(x), true
	case json.Number:
		f, err := x.Float64()
		if err != nil || math.IsNaN(f) {
			return 0, false
		}
		return f, true
	case bool:
		if x {
			return 1, true
		}
		return 0, true
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0, true
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil || math.IsNaN(f) {
			return 0, false
		}
		return f, true
	default:
		return 0, false
	}
}

func clampIntJS(v any, min, max, def int) int {
	f, ok := jsNumber(v)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
		return def
	}
	n := int(math.Round(f))
	if n < min {
		return min
	}
	if n > max {
		return max
	}
	return n
}

func jsString(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case bool:
		if x {
			return "true"
		}
		return "false"
	case float64:
		return strconv.FormatFloat(x, 'f', -1, 64)
	case int:
		return strconv.Itoa(x)
	case int64:
		return strconv.FormatInt(x, 10)
	default:
		b, err := json.Marshal(x)
		if err != nil {
			return fmt.Sprint(x)
		}
		return string(b)
	}
}

func safeTagsM3(v any) []any {
	arr, ok := v.([]any)
	if !ok {
		return []any{}
	}
	out := []any{}
	for _, x := range arr {
		s := strings.TrimSpace(jsString(x))
		r := []rune(s)
		if len(r) > 40 {
			s = string(r[:40])
		}
		if s == "" {
			continue
		}
		out = append(out, s)
		if len(out) >= 30 {
			break
		}
	}
	return out
}

func normalizeCasesM3(v any, withPoints bool) []any {
	arr, ok := v.([]any)
	if !ok {
		return []any{}
	}
	if len(arr) > 100 {
		arr = arr[:100]
	}
	out := make([]any, 0, len(arr))
	for _, raw := range arr {
		c, _ := raw.(map[string]any)
		item := map[string]any{
			"input":  safeStringM3(c["input"], 2000000),
			"output": safeStringM3(c["output"], 2000000),
		}
		if note, ok := c["note"].(string); ok && note != "" {
			item["note"] = safeStringM3(note, 500)
		}
		if withPoints {
			if f, ok := jsNumber(c["points"]); ok && !math.IsNaN(f) && !math.IsInf(f, 0) {
				if f < 0 {
					f = 0
				}
				if f > 10000 {
					f = 10000
				}
				item["points"] = f
			}
		}
		out = append(out, item)
	}
	return out
}

func safeStringM3(v any, max int) string {
	s, ok := v.(string)
	if !ok {
		return ""
	}
	if max <= 0 {
		return s
	}
	r := []rune(s)
	if len(r) > max {
		return string(r[:max])
	}
	return s
}

func clampEpsM3(v any) float64 {
	f, ok := jsNumber(v)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f < 0 {
		return 1e-6
	}
	if f < 1e-12 {
		f = 1e-12
	}
	if f > 1 {
		f = 1
	}
	return f
}

func normalizeSpecialJudgeM3(judgeType any, raw any) map[string]any {
	if jt, _ := judgeType.(string); jt != "special" {
		return map[string]any{"mode": "float", "eps": 1e-6, "lang": "cpp", "code": ""}
	}
	src, _ := raw.(map[string]any)
	mode := "float"
	if m, _ := src["mode"].(string); m == "code" {
		mode = "code"
	}
	lang := "cpp"
	if l, _ := src["lang"].(string); l == "c" || l == "cpp" || l == "python" {
		lang = l
	}
	code := ""
	if c, ok := src["code"].(string); ok {
		code = safeStringM3(c, 200000)
	}
	return map[string]any{"mode": mode, "eps": clampEpsM3(src["eps"]), "lang": lang, "code": code}
}

func normalizeProblemM3(body map[string]any) map[string]any {
	if body == nil {
		body = map[string]any{}
	}
	source := strings.TrimSpace(safeStringM3(body["source"], 100))
	if source == "" {
		source = "本地题库"
	}
	origin := safeStringM3(body["origin"], 20)
	if origin == "" {
		origin = "local"
	}
	judgeType := "normal"
	if jt, _ := body["judgeType"].(string); jt == "special" {
		judgeType = "special"
	}
	special := normalizeSpecialJudgeM3(body["judgeType"], body["specialJudge"])
	_ = special
	return map[string]any{
		"title":           strings.TrimSpace(safeStringM3(body["title"], 200)),
		"source":          source,
		"difficulty":      strings.TrimSpace(safeStringM3(body["difficulty"], 20)),
		"difficultyStars": clampIntJS(body["difficultyStars"], 0, 5, 0),
		"tags":            safeTagsM3(body["tags"]),
		"knowledge":       safeTagsM3(body["knowledge"]),
		"description":     safeStringM3(body["description"], 500000),
		"inputFormat":     safeStringM3(body["inputFormat"], 200000),
		"outputFormat":    safeStringM3(body["outputFormat"], 200000),
		"hint":            safeStringM3(body["hint"], 200000),
		"samples":         normalizeCasesM3(body["samples"], false),
		"tests":           normalizeCasesM3(body["tests"], true),
		"timeLimit":       clampIntJS(body["timeLimit"], 100, 20000, 1000),
		"memoryLimit":     clampIntJS(body["memoryLimit"], 16, 4096, 256),
		"codeLimitKB":     clampIntJS(body["codeLimitKB"], 1, 1024, 600),
		"stackLimitKB":    clampIntJS(body["stackLimitKB"], 0, 65536, 0),
		"strictOutput":    truthy(body["strictOutput"]),
		"balloonColor":    strings.TrimSpace(safeStringM3(body["balloonColor"], 20)),
		"judgeType":       judgeType,
		"specialJudge":    normalizeSpecialJudgeM3(body["judgeType"], body["specialJudge"]),
		"origin":          origin,
		"externalId":      safeStringM3(body["externalId"], 100),
		"officialId":      safeStringM3(body["officialId"], 20),
	}
}

func problemIDPrefix(origin string) string {
	switch origin {
	case "luogu":
		return "L"
	case "nowcoder":
		return "N"
	case "pintia":
		return "P"
	case "jisuanke":
		return "T"
	case "vjudge":
		return "V"
	}
	return "A"
}

func chooseProblemIDM3(st interface {
	GetProblem(string) map[string]any
	NextProblemID(string) string
}, data map[string]any, site string) string {
	origin := site
	if origin == "" {
		origin = strVal(data, "origin")
	}
	if origin == "" {
		origin = "local"
	}
	official := strings.TrimSpace(strVal(data, "officialId"))
	if (origin == "luogu" || origin == "jisuanke") && m3IDRe.MatchString(official) {
		if st.GetProblem(official) == nil {
			return official
		}
		for i := 2; i < 1000; i++ {
			cand := official + "-" + strconv.Itoa(i)
			if st.GetProblem(cand) == nil {
				return cand
			}
		}
	}
	if origin == "nowcoder" && m3IDRe.MatchString(official) {
		base := "N" + official
		if st.GetProblem(base) == nil {
			return base
		}
		for i := 2; i < 1000; i++ {
			cand := base + "-" + strconv.Itoa(i)
			if st.GetProblem(cand) == nil {
				return cand
			}
		}
	}
	return st.NextProblemID(problemIDPrefix(origin))
}

func writeDownload(w http.ResponseWriter, contentType, filename string, data []byte) {
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", "attachment; filename=\""+filename+"\"")
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func marshalIndentNoEscapeM3(v any) []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return nil
	}
	b := buf.Bytes()
	if n := len(b); n > 0 && b[n-1] == '\n' {
		b = b[:n-1]
	}
	return b
}

func asAnySlice(v any) []any {
	if arr, ok := v.([]any); ok {
		return arr
	}
	return []any{}
}

// asProblemSliceM3 兼容 JSON 解码得到的 []any，以及 extsvc 内部直接构造的 []map[string]any。
func asProblemSliceM3(v any) []any {
	switch arr := v.(type) {
	case []any:
		return arr
	case []map[string]any:
		out := make([]any, 0, len(arr))
		for _, item := range arr {
			out = append(out, item)
		}
		return out
	default:
		return []any{}
	}
}

func mapVal(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return map[string]any{}
}
