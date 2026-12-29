// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"ojqacm/desktop/internal/store"
)

var importDescRe = regexp.MustCompile("^\\s*从\\s*(PTA|牛客|洛谷)\\s*导入")

func isPrivateItem(item map[string]any) bool {
	if item == nil {
		return false
	}
	switch strVal(item, "visibility") {
	case "private":
		return true
	case "public":
		return false
	}
	if strVal(item, "owner") != "" {
		return true
	}
	if origin := strVal(item, "origin"); origin != "" && origin != "local" && origin != "内置算法题单 S0002" {
		return true
	}
	if importDescRe.MatchString(strVal(item, "description")) {
		return true
	}
	return false
}

func canSeePrivate(item map[string]any, me map[string]any) bool {
	if !isPrivateItem(item) {
		return true
	}
	if me == nil {
		return false
	}
	if strVal(me, "role") == "admin" {
		return true
	}
	owner := strVal(item, "owner")
	return owner != "" && owner == strVal(me, "name")
}

func publicProblem(p map[string]any) map[string]any {
	if p == nil {
		return nil
	}
	copyMap := make(map[string]any, len(p))
	for k, v := range p {
		copyMap[k] = v
	}
	delete(copyMap, "tests")
	delete(copyMap, "specialJudge")
	return copyMap
}

func (h *Handler) problemsList(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	viewer, role := "", ""
	if a.Me != nil {
		viewer = strVal(a.Me, "name")
		role = strVal(a.Me, "role")
	}
	key := strconv.FormatUint(h.st.Version(), 10) + "|" + viewer + "|" + role
	h.cacheMu.Lock()
	if h.problemsKey == key && h.problemsBody != nil {
		body := h.problemsBody
		h.cacheMu.Unlock()
		writeJSONBytes(w, http.StatusOK, body)
		return
	}
	h.cacheMu.Unlock()
	h.st.View(func(st *store.State) {
		out := make([]map[string]any, 0, len(st.Problems))
		for _, p := range st.Problems {
			if p == nil || !canSeePrivate(p, a.Me) {
				continue
			}
			if a.Me != nil {
				out = append(out, p)
			} else {
				out = append(out, publicProblem(p))
			}
		}
		body, err := store.MarshalJSONNoEscape(out)
		if err != nil {
			http.Error(w, "服务器内部错误", http.StatusInternalServerError)
			return
		}
		h.cacheMu.Lock()
		h.problemsKey = key
		h.problemsBody = body
		h.cacheMu.Unlock()
		writeJSONBytes(w, http.StatusOK, body)
	})
}

func (h *Handler) problemGet(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	id := r.PathValue("id")
	h.st.View(func(st *store.State) {
		p := st.GetProblem(id)
		if p == nil || !canSeePrivate(p, a.Me) {
			writeErr(w, http.StatusNotFound, "题目不存在")
			return
		}
		if a.Me != nil {
			writeJSON(w, http.StatusOK, p)
		} else {
			writeJSON(w, http.StatusOK, publicProblem(p))
		}
	})
}

func (h *Handler) listsList(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	h.st.View(func(st *store.State) {
		out := make([]map[string]any, 0, len(st.Lists))
		for _, l := range st.Lists {
			if l == nil || !canSeePrivate(l, a.Me) {
				continue
			}
			out = append(out, l)
		}
		writeJSON(w, http.StatusOK, out)
	})
}

func (h *Handler) listGet(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	id := r.PathValue("id")
	h.st.View(func(st *store.State) {
		for _, l := range st.Lists {
			if strVal(l, "id") == id {
				if !canSeePrivate(l, a.Me) {
					writeErr(w, http.StatusNotFound, "题单不存在")
					return
				}
				writeJSON(w, http.StatusOK, l)
				return
			}
		}
		writeErr(w, http.StatusNotFound, "题单不存在")
	})
}

func valueOr(m map[string]any, key string, def any) any {
	if m == nil {
		return def
	}
	if v, ok := m[key]; ok && v != nil {
		return v
	}
	return def
}

func summaryOf(sub map[string]any) map[string]any {
	return map[string]any{
		"sid":        strVal(sub, "sid"),
		"problemId":  strVal(sub, "problemId"),
		"user":       strVal(sub, "user"),
		"lang":       strVal(sub, "lang"),
		"std":        strVal(sub, "std"),
		"phase":      strVal(sub, "phase"),
		"status":     strVal(sub, "status"),
		"timeMs":     valueOr(sub, "timeMs", 0),
		"memoryKB":   valueOr(sub, "memoryKB", 0),
		"score":      valueOr(sub, "score", 0),
		"maxScore":   valueOr(sub, "maxScore", 0),
		"passCount":  valueOr(sub, "passCount", 0),
		"totalCount": valueOr(sub, "totalCount", 0),
		"listId":     strVal(sub, "listId"),
		"createdAt":  valueOr(sub, "createdAt", ""),
	}
}

func (h *Handler) submissionsList(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit := parseQueryInt(q.Get("limit"), 2000, 1, 10000)
	problemID := q.Get("problemId")
	listID := q.Get("listId")
	user := q.Get("user")
	h.st.View(func(st *store.State) {
		list := make([]map[string]any, 0, len(st.Submissions))
		for _, s := range st.Submissions {
			if s == nil {
				continue
			}
			if problemID != "" && strVal(s, "problemId") != problemID {
				continue
			}
			if listID != "" && strVal(s, "listId") != listID {
				continue
			}
			if user != "" && strVal(s, "user") != user {
				continue
			}
			list = append(list, s)
		}
		sort.SliceStable(list, func(i, j int) bool {
			return strVal(list[i], "createdAt") > strVal(list[j], "createdAt")
		})
		if len(list) > limit {
			list = list[:limit]
		}
		out := make([]map[string]any, 0, len(list))
		for _, s := range list {
			out = append(out, summaryOf(s))
		}
		writeJSON(w, http.StatusOK, out)
	})
}

func (h *Handler) submissionGet(w http.ResponseWriter, r *http.Request) {
	sid := r.PathValue("sid")
	h.st.View(func(st *store.State) {
		for _, s := range st.Submissions {
			if s != nil && strVal(s, "sid") == sid {
				writeJSON(w, http.StatusOK, s)
				return
			}
		}
		writeErr(w, http.StatusNotFound, "提交记录不存在")
	})
}

var _ = strings.TrimSpace
