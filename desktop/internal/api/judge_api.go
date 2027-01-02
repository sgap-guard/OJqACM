// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"math"
	"math/big"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"ojqacm/desktop/internal/judge"
	"ojqacm/desktop/internal/langs"
	"ojqacm/desktop/internal/store"
)

const (
	clearConfirmWord = "清空做题记录"
	judgeQueueMax    = 60
	sidChars         = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
)

func generateSID() string {
	out := make([]byte, 14)
	for i := range out {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(sidChars))))
		if err != nil {
			out[i] = '0'
			continue
		}
		out[i] = sidChars[n.Int64()]
	}
	return string(out)
}

func cloneMapJSON(m map[string]any) map[string]any {
	if m == nil {
		return nil
	}
	b, err := json.Marshal(m)
	if err != nil {
		return nil
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		return nil
	}
	return out
}

func numVal(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case float32:
		return float64(x)
	case int:
		return float64(x)
	case int64:
		return float64(x)
	case string:
		f, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
		if err != nil {
			return math.NaN()
		}
		return f
	}
	return math.NaN()
}

func codeLimitKB(problem map[string]any) int {
	limit := 600
	if problem != nil {
		if v, ok := problem["codeLimitKB"]; ok && v != nil {
			if f := numVal(v); !math.IsNaN(f) && f != 0 {
				limit = int(f)
			}
		}
	}
	if limit < 1 {
		limit = 1
	}
	return limit
}

func checkCodeLimit(problem map[string]any, code string) string {
	limitKB := codeLimitKB(problem)
	bytes := len(code)
	if bytes > limitKB*1024 {
		return fmt.Sprintf("代码长度超过限制：题目限制 %d KB，当前 %d KB", limitKB, (bytes+1023)/1024)
	}
	return ""
}

func safeLimitInt(v any) int {
	n := 200
	switch x := v.(type) {
	case float64:
		if !math.IsNaN(x) && x != 0 {
			n = int(x)
		}
	case string:
		s := strings.TrimSpace(x)
		i := 0
		for i < len(s) && (s[i] == '-' || s[i] == '+' || (s[i] >= '0' && s[i] <= '9')) {
			i++
		}
		if i > 0 {
			if parsed, err := strconv.Atoi(s[:i]); err == nil && parsed != 0 {
				n = parsed
			}
		}
	}
	if n < 1 {
		n = 1
	}
	if n > 500 {
		n = 500
	}
	return n
}

func (h *Handler) sandboxGet(w http.ResponseWriter, r *http.Request) {
	if h.judge == nil {
		writeErr(w, http.StatusServiceUnavailable, "判题服务不可用")
		return
	}
	force := r.URL.Query().Get("refresh") == "1"
	if force {
		writeJSON(w, http.StatusOK, h.judge.RefreshSandbox())
		return
	}
	writeJSON(w, http.StatusOK, h.judge.SandboxState())
}

// validateLangStd 校验语言与编译标准（对齐 Node submit/run 的校验顺序）。
func (h *Handler) validateLangStd(b map[string]any) (lang, std, errMsg string, status int) {
	lang = strVal(b, "lang")
	if _, ok := langs.ByID[lang]; !ok {
		return "", "", "不支持的语言", http.StatusBadRequest
	}
	requestedStd := strVal(b, "std")
	standards := h.judge.StandardsFor(lang)
	found := false
	for _, s := range standards {
		if strVal(s, "id") == requestedStd {
			found = true
			break
		}
	}
	if !found {
		return "", "", "不支持的编译标准: " + requestedStd, http.StatusBadRequest
	}
	return lang, h.judge.ResolveStandard(lang, requestedStd), "", 0
}

func (h *Handler) submit(w http.ResponseWriter, r *http.Request) {
	if h.judge == nil {
		writeErr(w, http.StatusServiceUnavailable, "判题服务不可用")
		return
	}
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	a := authOf(r)
	problemID := strVal(b, "problemId")
	var problem map[string]any
	h.st.View(func(st *store.State) {
		if p := st.GetProblem(problemID); p != nil {
			problem = cloneMapJSON(p)
		}
	})
	if problem == nil {
		writeErr(w, http.StatusBadRequest, "题目不存在")
		return
	}
	lang, std, errMsg, status := h.validateLangStd(b)
	if errMsg != "" {
		writeErr(w, status, errMsg)
		return
	}
	code := safeString(b["code"], 2*1024*1024)
	if strings.TrimSpace(code) == "" {
		writeErr(w, http.StatusBadRequest, "代码不能为空")
		return
	}
	if msg := checkCodeLimit(problem, code); msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	o2 := true
	if v, exists := b["o2"]; exists {
		if bv, isBool := v.(bool); isBool && !bv {
			o2 = false
		}
	}
	o2 = o2 && (lang == "c" || lang == "cpp" || lang == "c_clang" || lang == "cpp_clang")
	if h.judge.QueueLength() > judgeQueueMax {
		writeErr(w, http.StatusTooManyRequests, "判题队列已满，请稍后再提交")
		return
	}
	listID := safeString(b["listId"], 20)
	if listID != "" {
		exists := false
		h.st.View(func(st *store.State) {
			for _, l := range st.Lists {
				if l != nil && strVal(l, "id") == listID {
					exists = true
					break
				}
			}
		})
		if !exists {
			listID = ""
		}
	}
	sid := ""
	for i := 0; i < 20; i++ {
		cand := generateSID()
		exists := false
		h.st.View(func(st *store.State) {
			for _, s := range st.Submissions {
				if s != nil && strVal(s, "sid") == cand {
					exists = true
					break
				}
			}
		})
		if !exists {
			sid = cand
			break
		}
	}
	if sid == "" {
		writeErr(w, http.StatusInternalServerError, "无法生成唯一提交代号，请稍后重试")
		return
	}
	sub := map[string]any{
		"sid":        sid,
		"problemId":  problemID,
		"user":       a.Name,
		"lang":       lang,
		"std":        std,
		"o2":         o2,
		"code":       code,
		"listId":     listID,
		"phase":      "queued",
		"status":     "",
		"timeMs":     0,
		"memoryKB":   0,
		"score":      0,
		"maxScore":   0,
		"passCount":  0,
		"totalCount": 0,
		"cases":      []any{},
		"createdAt":  store.NowISO(),
	}
	err := h.st.Update(func(st *store.State) error {
		st.Submissions = append(st.Submissions, sub)
		return st.Save("submissions")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.judge.EnqueueSubmission(sid)
	writeJSON(w, http.StatusCreated, map[string]any{"sid": sid})
}

func (h *Handler) run(w http.ResponseWriter, r *http.Request) {
	if h.judge == nil {
		writeErr(w, http.StatusServiceUnavailable, "判题服务不可用")
		return
	}
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	lang, std, errMsg, status := h.validateLangStd(b)
	if errMsg != "" {
		writeErr(w, status, errMsg)
		return
	}
	code := safeString(b["code"], 2*1024*1024)
	if strings.TrimSpace(code) == "" {
		writeErr(w, http.StatusBadRequest, "代码不能为空")
		return
	}
	var problem map[string]any
	if pid := strVal(b, "problemId"); pid != "" {
		h.st.View(func(st *store.State) {
			if p := st.GetProblem(pid); p != nil {
				problem = cloneMapJSON(p)
			}
		})
		if problem == nil {
			writeErr(w, http.StatusBadRequest, "题目不存在")
			return
		}
	}
	limitProblem := problem
	if limitProblem == nil {
		limitProblem = map[string]any{"codeLimitKB": 600}
	}
	if msg := checkCodeLimit(limitProblem, code); msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	runTests := []map[string]any{}
	if v, exists := b["input"]; exists {
		if s, isStr := v.(string); isStr {
			runTests = []map[string]any{{"input": s, "custom": true, "output": ""}}
		}
	}
	if len(runTests) == 0 {
		if problem != nil {
			samples := asSliceAny(problem["samples"])
			for i, s := range samples {
				if i >= 20 {
					break
				}
				m := asMapAny(s)
				if m == nil {
					m = map[string]any{}
				}
				runTests = append(runTests, map[string]any{"input": strVal(m, "input"), "output": strVal(m, "output")})
			}
		}
	}
	if len(runTests) == 0 {
		writeErr(w, http.StatusBadRequest, "没有可运行的样例，请输入自定义输入")
		return
	}
	base := problem
	if base == nil {
		base = map[string]any{"timeLimit": 2000, "memoryLimit": 256, "strictOutput": false}
	}
	if h.judge.QueueLength() > judgeQueueMax {
		writeErr(w, http.StatusTooManyRequests, "判题队列已满，请稍后再试")
		return
	}
	o2 := true
	if v, exists := b["o2"]; exists {
		if bv, isBool := v.(bool); isBool && !bv {
			o2 = false
		}
	}
	o2 = o2 && (lang == "c" || lang == "cpp" || lang == "c_clang" || lang == "cpp_clang")
	result := h.judge.RunOnce(&judge.RunPayload{
		Problem: base, RunTests: runTests, Lang: lang, Std: std, Code: code, O2: o2,
	})
	writeJSON(w, http.StatusOK, result)
}

func asSliceAny(v any) []any {
	s, _ := v.([]any)
	return s
}

func asMapAny(v any) map[string]any {
	switch m := v.(type) {
	case map[string]any:
		return m
	case map[string]string:
		out := make(map[string]any, len(m))
		for k, val := range m {
			out[k] = val
		}
		return out
	}
	return nil
}

func (h *Handler) submissionsClear(w http.ResponseWriter, r *http.Request) {
	if h.judge == nil {
		writeErr(w, http.StatusServiceUnavailable, "判题服务不可用")
		return
	}
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	confirm := strings.TrimSpace(safeString(b["confirm"], 40))
	if confirm != clearConfirmWord {
		writeErr(w, http.StatusBadRequest, "确认词不正确，未执行清空")
		return
	}
	if h.judge.QueueLength() > 0 {
		writeErr(w, http.StatusConflict, "还有提交在判题队列中，请等判题结束后再清空")
		return
	}
	scope := "all"
	if strVal(b, "scope") == "user" {
		scope = "user"
	}
	a := authOf(r)
	if scope == "all" && (a.Me == nil || strVal(a.Me, "role") != "admin") {
		writeErr(w, http.StatusForbidden, "仅管理员可以清空全部用户的做题记录")
		return
	}
	removed := 0
	remaining := 0
	problems := 0
	err := h.st.Update(func(st *store.State) error {
		before := len(st.Submissions)
		if scope == "all" {
			st.Submissions = []map[string]any{}
		} else {
			keep := make([]map[string]any, 0, len(st.Submissions))
			for _, s := range st.Submissions {
				if s != nil && strVal(s, "user") == a.Name {
					continue
				}
				keep = append(keep, s)
			}
			st.Submissions = keep
		}
		removed = before - len(st.Submissions)
		remaining = len(st.Submissions)
		problems = len(st.Problems)
		return st.Save("submissions")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if h.ws != nil {
		h.ws.Broadcast("", map[string]any{"reason": "clear", "removed": removed})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":        true,
		"removed":   removed,
		"scope":     scope,
		"remaining": remaining,
		"problems":  problems,
	})
}

func (h *Handler) submissionRejudge(w http.ResponseWriter, r *http.Request) {
	if h.judge == nil {
		writeErr(w, http.StatusServiceUnavailable, "判题服务不可用")
		return
	}
	sid := r.PathValue("sid")
	if !store.IsSubmissionCode(sid) {
		writeErr(w, http.StatusNotFound, "提交记录不存在")
		return
	}
	var found bool
	var problemID string
	h.st.View(func(st *store.State) {
		for _, s := range st.Submissions {
			if s != nil && strVal(s, "sid") == sid {
				found = true
				problemID = strVal(s, "problemId")
				break
			}
		}
	})
	if !found {
		writeErr(w, http.StatusNotFound, "提交记录不存在")
		return
	}
	problemExists := false
	h.st.View(func(st *store.State) {
		problemExists = st.GetProblem(problemID) != nil
	})
	if !problemExists {
		writeErr(w, http.StatusBadRequest, "题目已不存在，无法重判")
		return
	}
	if h.judge.QueueLength() > judgeQueueMax {
		writeErr(w, http.StatusTooManyRequests, "判题队列已满，请稍后再重判")
		return
	}
	h.judge.Rejudge(sid)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sid": sid})
}

type rejudgeEntry struct {
	sid       string
	problemID string
	createdAt string
}

func (h *Handler) rejudgeBatch(w http.ResponseWriter, r *http.Request) {
	if h.judge == nil {
		writeErr(w, http.StatusServiceUnavailable, "判题服务不可用")
		return
	}
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	problemID := safeString(b["problemId"], 20)
	status := safeString(b["status"], 10)
	limit := safeLimitInt(b["limit"])
	sids := toStringSlice(b["sids"])
	sidSet := map[string]bool{}
	for _, s := range sids {
		sidSet[s] = true
	}
	targets := []rejudgeEntry{}
	h.st.View(func(st *store.State) {
		problemExists := map[string]bool{}
		for _, p := range st.Problems {
			if p != nil {
				problemExists[strVal(p, "id")] = true
			}
		}
		for _, s := range st.Submissions {
			if s == nil {
				continue
			}
			if len(sidSet) > 0 && !sidSet[strVal(s, "sid")] {
				continue
			}
			if problemID != "" && strVal(s, "problemId") != problemID {
				continue
			}
			if status != "" && strVal(s, "status") != status {
				continue
			}
			phase := strVal(s, "phase")
			if phase != "done" && phase != "queued" && phase != "se" {
				continue
			}
			targets = append(targets, rejudgeEntry{sid: strVal(s, "sid"), problemID: strVal(s, "problemId"), createdAt: strVal(s, "createdAt")})
		}
	})
	sort.SliceStable(targets, func(i, j int) bool {
		return targets[i].createdAt < targets[j].createdAt
	})
	if len(targets) > limit {
		targets = targets[len(targets)-limit:]
	}
	done := []string{}
	missed := []string{}
	for _, t := range targets {
		exists := false
		h.st.View(func(st *store.State) {
			exists = st.GetProblem(t.problemID) != nil
		})
		if !exists {
			missed = append(missed, t.sid)
			continue
		}
		if h.judge.Rejudge(t.sid) {
			done = append(done, t.sid)
		}
	}
	if len(done) > 0 {
		a := authOf(r)
		body := fmt.Sprintf("共 %d 条提交进入重判队列", len(done))
		if len(missed) > 0 {
			body += fmt.Sprintf("，%d 条因题目缺失被跳过", len(missed))
		}
		PushNotify(h.st, a.Name, "rejudge", "批量重判已开始", body, "#/submissions")
	}
	writeJSON(w, http.StatusOK, map[string]any{"count": len(done), "sids": done, "skipped": missed})
}
