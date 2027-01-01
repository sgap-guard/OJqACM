// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"encoding/base64"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"ojqacm/desktop/internal/extsvc"
	"ojqacm/desktop/internal/pack"
	"ojqacm/desktop/internal/store"
)

func broadcastM3(h *Handler, listID string, reason string) {
	if h.ws != nil {
		h.ws.Broadcast(listID, map[string]any{"reason": reason})
	}
}

func parseIntJS(v any, def int) int {
	s := strings.TrimSpace(jsString(v))
	if s == "" {
		return def
	}
	i := 0
	if s[0] == '+' || s[0] == '-' {
		i = 1
	}
	start := i
	for i < len(s) && s[i] >= '0' && s[i] <= '9' {
		i++
	}
	if i == start {
		return def
	}
	n, err := strconv.Atoi(s[:i])
	if err != nil {
		return def
	}
	return n
}

func normalizeListM3(st *store.State, body map[string]any, existing map[string]any) map[string]any {
	mode := "free"
	if m, _ := body["mode"].(string); m == "exam" {
		mode = "exam"
	}
	scoring := "acm"
	if sc, _ := body["scoring"].(string); sc == "points" {
		scoring = "points"
	}
	name := strings.TrimSpace(safeStringM3(body["name"], 100))
	if name == "" {
		name = "未命名题单"
	}
	ids := []any{}
	if rawIDs, ok := body["problemIds"].([]any); ok {
		for _, x := range rawIDs {
			id := jsString(x)
			if st.GetProblem(id) != nil {
				ids = append(ids, id)
			}
			if len(ids) >= 200 {
				break
			}
		}
	} else if existing != nil {
		if old, ok := existing["problemIds"].([]any); ok {
			ids = append(ids, old...)
		} else if oldS, ok := existing["problemIds"].([]string); ok {
			for _, x := range oldS {
				ids = append(ids, x)
			}
		}
	}
	tags := safeTagsM3(body["tags"])
	if _, ok := body["tags"]; !ok && existing != nil {
		tags = safeTagsM3(existing["tags"])
	}
	return map[string]any{
		"name":          name,
		"description":   safeStringM3(body["description"], 20000),
		"mode":          mode,
		"scoring":       scoring,
		"problemIds":    ids,
		"start":         safeStringM3(body["start"], 40),
		"end":           safeStringM3(body["end"], 40),
		"freezeMinutes": clampIntJS(body["freezeMinutes"], 0, 100000, 0),
		"tags":          tags,
		"updatedAt":     store.NowISO(),
	}
}

func hasTagM3(tags []any, want string) bool {
	for _, tag := range tags {
		if jsString(tag) == want {
			return true
		}
	}
	return false
}

/* ---------------- 个人资料导出/导入 ---------------- */

func (h *Handler) profileExport(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	if a.Me == nil {
		writeErr(w, http.StatusUnauthorized, "请先登录（账号数据仅对登录用户开放）")
		return
	}
	h.st.View(func(st *store.State) {
		writeJSON(w, http.StatusOK, buildProfileExport(st, a.Me))
	})
}

func (h *Handler) profileImport(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	if a.Me == nil {
		writeErr(w, http.StatusUnauthorized, "请先登录（账号数据仅对登录用户开放）")
		return
	}
	body, ok := h.mustJSON(w, r, 32*1024*1024)
	if !ok {
		return
	}
	var summary map[string]any
	err := h.st.Update(func(st *store.State) error {
		res, err := importProfileM3(st, a.Me, body, func(l map[string]any) bool {
			return canSeePrivate(l, a.Me)
		})
		if err != nil {
			return err
		}
		summary = res
		return nil
	})
	if err != nil {
		if he, ok := err.(*httpErrorM3); ok {
			writeErr(w, he.status, he.msg)
			return
		}
		writeErr(w, http.StatusBadRequest, "个人信息导入失败："+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "summary": summary})
}

/* ---------------- AI 编题 ---------------- */

func (h *Handler) aiConfig(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	name := a.Name
	switch r.Method {
	case http.MethodGet:
		writeJSON(w, http.StatusOK, map[string]any{
			"allowed":    h.aiAllowed(name),
			"providers":  aiProvidersPayload(),
			"directions": aiDirections,
			"config":     h.aiMaskConfig(name),
		})
	case http.MethodPut:
		body, ok := h.mustJSON(w, r, 8*1024*1024)
		if !ok {
			return
		}
		cfg, status, msg := h.aiSaveConfig(name, body)
		if status != 0 {
			writeErr(w, status, msg)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "config": cfg})
	default:
		writeErr(w, http.StatusMethodNotAllowed, "方法不允许")
	}
}

func (h *Handler) aiConfigGet(w http.ResponseWriter, r *http.Request) { h.aiConfig(w, r) }
func (h *Handler) aiConfigPut(w http.ResponseWriter, r *http.Request) { h.aiConfig(w, r) }

func (h *Handler) aiTest(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	res, status, msg := h.aiTestConnection(authOf(r).Name, body)
	if status != 0 {
		writeErr(w, status, msg)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) aiGenerate(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 2*1024*1024)
	if !ok {
		return
	}
	res, status, msg := h.aiGenerateProblem(authOf(r).Name, body)
	if status != 0 {
		writeErr(w, status, msg)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) aiTests(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 4*1024*1024)
	if !ok {
		return
	}
	res, status, msg := h.aiGenerateTests(authOf(r).Name, body)
	if status != 0 {
		writeErr(w, status, msg)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

/* ---------------- 题目写操作与导入导出 ---------------- */

func (h *Handler) problemCreate(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	data := normalizeProblemM3(body)
	if strVal(data, "title") == "" {
		writeErr(w, http.StatusBadRequest, "题目标题不能为空")
		return
	}
	var problem map[string]any
	err := h.st.Update(func(st *store.State) error {
		now := store.NowISO()
		id := chooseProblemIDM3(st, data, strVal(data, "origin"))
		problem = map[string]any{}
		for k, v := range data {
			problem[k] = v
		}
		problem["id"] = id
		problem["createdAt"] = now
		problem["updatedAt"] = now
		st.Problems = append(st.Problems, problem)
		return st.Save("problems")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"problem": problem})
}

func (h *Handler) problemUpdate(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	data := normalizeProblemM3(body)
	if strVal(data, "title") == "" {
		writeErr(w, http.StatusBadRequest, "题目标题不能为空")
		return
	}
	var problem map[string]any
	notFound := false
	err := h.st.Update(func(st *store.State) error {
		p := st.GetProblem(id)
		if p == nil {
			notFound = true
			return nil
		}
		createdAt := p["createdAt"]
		for k, v := range data {
			p[k] = v
		}
		p["id"] = id
		p["createdAt"] = createdAt
		p["updatedAt"] = store.NowISO()
		problem = p
		return st.Save("problems")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if notFound {
		writeErr(w, http.StatusNotFound, "题目不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"problem": problem})
}

func (h *Handler) problemDelete(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	notFound := false
	err := h.st.Update(func(st *store.State) error {
		idx := -1
		for i, p := range st.Problems {
			if p != nil && strVal(p, "id") == id {
				idx = i
				break
			}
		}
		if idx < 0 {
			notFound = true
			return nil
		}
		st.Problems = append(st.Problems[:idx], st.Problems[idx+1:]...)
		return st.Save("problems")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if notFound {
		writeErr(w, http.StatusNotFound, "题目不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) problemExport(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	id := r.PathValue("id")
	var problem map[string]any
	h.st.View(func(st *store.State) {
		p := st.GetProblem(id)
		if p == nil || !canSeePrivate(p, a.Me) {
			return
		}
		problem = cloneMapJSON(p)
	})
	if problem == nil {
		writeErr(w, http.StatusNotFound, "题目不存在")
		return
	}
	buf := pack.ExportPack([]map[string]any{problem})
	filename := "ojq-problem-" + strVal(problem, "id") + ".zip"
	writeDownload(w, "application/zip", filename, buf)
}

func (h *Handler) collectExportProblems(w http.ResponseWriter, r *http.Request, fallbackMessage string) ([]map[string]any, bool) {
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return nil, false
	}
	ids := []string{}
	if arr, ok := body["ids"].([]any); ok {
		for _, x := range arr {
			ids = append(ids, jsString(x))
		}
	}
	out := make([]map[string]any, 0)
	h.st.View(func(st *store.State) {
		if len(ids) > 0 {
			for _, id := range ids {
				if p := st.GetProblem(id); p != nil {
					out = append(out, cloneMapJSON(p))
				}
			}
		} else {
			for _, p := range st.Problems {
				if p != nil {
					out = append(out, cloneMapJSON(p))
				}
			}
		}
	})
	if len(out) == 0 {
		writeErr(w, http.StatusBadRequest, fallbackMessage)
		return nil, false
	}
	return out, true
}

func (h *Handler) problemsExport(w http.ResponseWriter, r *http.Request) {
	problems, ok := h.collectExportProblems(w, r, "没有可导出的题目")
	if !ok {
		return
	}
	buf := pack.ExportPack(problems)
	filename := "ojq-problems-" + strconv.Itoa(len(problems)) + "-" + strconv.FormatInt(time.Now().UnixMilli(), 10) + ".zip"
	writeDownload(w, "application/zip", filename, buf)
}

func (h *Handler) problemsStatements(w http.ResponseWriter, r *http.Request) {
	problems, ok := h.collectExportProblems(w, r, "没有可导出的题目")
	if !ok {
		return
	}
	buf := pack.ExportStatements(problems)
	filename := "ojq-statements-" + strconv.Itoa(len(problems)) + "-" + strconv.FormatInt(time.Now().UnixMilli(), 10) + ".zip"
	writeDownload(w, "application/zip", filename, buf)
}

func (h *Handler) problemsImport(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 120*1024*1024)
	if !ok {
		return
	}
	raw, _ := body["data"].(string)
	if raw == "" {
		writeErr(w, http.StatusBadRequest, "缺少压缩包内容")
		return
	}
	buf, err := base64.StdEncoding.DecodeString(raw)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "压缩包内容不是有效的 base64")
		return
	}
	if len(buf) == 0 {
		writeErr(w, http.StatusBadRequest, "压缩包内容为空")
		return
	}
	problems, warnings, err := pack.ParsePack(buf)
	if err != nil {
		msg := err.Error()
		if msg == "" {
			msg = "题目包解析失败"
		}
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	keepID := truthy(body["keepId"])
	overwrite := truthy(body["overwrite"])
	userName := authOf(r).Name
	created := make([]any, 0)
	skipped := make([]any, 0)
	err = h.st.Update(func(st *store.State) error {
		now := store.NowISO()
		for _, item := range problems {
			data := normalizeProblemM3(item)
			if strVal(data, "title") == "" {
				title := jsString(item["title"])
				if title == "" {
					title = "(无标题)"
				}
				skipped = append(skipped, map[string]any{"title": title, "reason": "缺少标题"})
				continue
			}
			if keepID {
				rawID, _ := item["id"].(string)
				if m3IDRe.MatchString(rawID) {
					exist := st.GetProblem(rawID)
					if exist != nil && overwrite {
						createdAt := exist["createdAt"]
						for k, v := range data {
							exist[k] = v
						}
						exist["id"] = rawID
						exist["createdAt"] = createdAt
						exist["updatedAt"] = now
						created = append(created, map[string]any{"id": rawID, "title": data["title"], "updated": true})
						continue
					}
					if exist != nil {
						skipped = append(skipped, map[string]any{"title": data["title"], "reason": "题目 " + rawID + " 已存在"})
						continue
					}
					problem := map[string]any{}
					for k, v := range data {
						problem[k] = v
					}
					problem["id"] = rawID
					problem["createdAt"] = now
					problem["updatedAt"] = now
					st.Problems = append(st.Problems, problem)
					created = append(created, map[string]any{"id": rawID, "title": data["title"]})
					continue
				}
			}
			id := chooseProblemIDM3(st, data, strVal(data, "origin"))
			problem := map[string]any{}
			for k, v := range data {
				problem[k] = v
			}
			problem["id"] = id
			problem["createdAt"] = now
			problem["updatedAt"] = now
			st.Problems = append(st.Problems, problem)
			created = append(created, map[string]any{"id": id, "title": data["title"]})
		}
		if len(created) > 0 {
			return st.Save("problems")
		}
		return nil
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	nCreated, nSkipped := len(created), len(skipped)
	msg := "新增/更新 " + strconv.Itoa(nCreated) + " 题，跳过 " + strconv.Itoa(nSkipped) + " 题"
	if len(warnings) > 0 {
		msg += "，警告 " + strconv.Itoa(len(warnings)) + " 条"
	}
	PushNotify(h.st, userName, "import", "题目包导入完成", msg, "#/problems")
	writeJSON(w, http.StatusOK, map[string]any{"created": created, "skipped": skipped, "warnings": warnings})
}

/* ---------------- 题单写操作、导出与虚拟参赛 ---------------- */

func (h *Handler) listCreate(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	var list map[string]any
	err := h.st.Update(func(st *store.State) error {
		data := normalizeListM3(st, body, nil)
		now := store.NowISO()
		list = map[string]any{}
		for k, v := range data {
			list[k] = v
		}
		list["id"] = st.NextListID()
		list["createdAt"] = now
		st.Lists = append(st.Lists, list)
		return st.Save("lists")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"list": list})
}

func (h *Handler) listUpdate(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	id := r.PathValue("id")
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	var list map[string]any
	notFound := false
	err := h.st.Update(func(st *store.State) error {
		var target map[string]any
		for _, l := range st.Lists {
			if l != nil && strVal(l, "id") == id {
				target = l
				break
			}
		}
		if target == nil || !canSeePrivate(target, a.Me) {
			notFound = true
			return nil
		}
		data := normalizeListM3(st, body, target)
		for k, v := range data {
			target[k] = v
		}
		list = target
		return st.Save("lists")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if notFound {
		writeErr(w, http.StatusNotFound, "题单不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"list": list})
}

func (h *Handler) listDelete(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	id := r.PathValue("id")
	notFound := false
	err := h.st.Update(func(st *store.State) error {
		idx := -1
		for i, l := range st.Lists {
			if l != nil && strVal(l, "id") == id {
				if !canSeePrivate(l, a.Me) {
					notFound = true
					return nil
				}
				idx = i
				break
			}
		}
		if idx < 0 {
			notFound = true
			return nil
		}
		st.Lists = append(st.Lists[:idx], st.Lists[idx+1:]...)
		return st.Save("lists")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if notFound {
		writeErr(w, http.StatusNotFound, "题单不存在")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) listExport(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	id := r.PathValue("id")
	var data map[string]any
	notFound := false
	h.st.View(func(st *store.State) {
		var list map[string]any
		for _, l := range st.Lists {
			if l != nil && strVal(l, "id") == id {
				list = l
				break
			}
		}
		if list == nil || !canSeePrivate(list, a.Me) {
			notFound = true
			return
		}
		subs := make([]map[string]any, 0)
		for _, s := range st.Submissions {
			if s != nil && strVal(s, "listId") == id {
				subs = append(subs, s)
			}
		}
		sort.SliceStable(subs, func(i, j int) bool {
			return strVal(subs[i], "createdAt") < strVal(subs[j], "createdAt")
		})
		usersMap := map[string]any{}
		for _, s := range subs {
			user := jsString(s["user"])
			uAny, ok := usersMap[user]
			if !ok {
				uAny = map[string]any{"submissions": []any{}, "problems": map[string]any{}}
				usersMap[user] = uAny
			}
			u := uAny.(map[string]any)
			subList := u["submissions"].([]any)
			compileErr := jsString(s["compileError"])
			cases := s["cases"]
			if _, ok := cases.([]any); !ok {
				cases = []any{}
			}
			subList = append(subList, map[string]any{
				"sid": strVal(s, "sid"), "problemId": strVal(s, "problemId"), "lang": strVal(s, "lang"), "std": strVal(s, "std"),
				"status": strVal(s, "status"), "phase": strVal(s, "phase"),
				"timeMs": valueOr(s, "timeMs", 0), "memoryKB": valueOr(s, "memoryKB", 0),
				"score": valueOr(s, "score", 0), "maxScore": valueOr(s, "maxScore", 0),
				"passCount": valueOr(s, "passCount", 0), "totalCount": valueOr(s, "totalCount", 0),
				"createdAt": valueOr(s, "createdAt", ""), "code": strVal(s, "code"),
				"compileError": compileErr, "cases": cases,
			})
			u["submissions"] = subList
			probs := u["problems"].(map[string]any)
			pid := strVal(s, "problemId")
			var pr map[string]any
			if v, ok := probs[pid].(map[string]any); ok {
				pr = v
			} else {
				pr = map[string]any{"submissions": 0, "bestScore": 0, "ac": false}
				probs[pid] = pr
			}
			n := 0
			if f, ok := jsNumber(pr["submissions"]); ok {
				n = int(f)
			}
			pr["submissions"] = n + 1
			if strVal(s, "phase") == "done" {
				score := 0.0
				if f, ok := jsNumber(s["score"]); ok {
					score = f
				}
				best := 0.0
				if f, ok := jsNumber(pr["bestScore"]); ok {
					best = f
				}
				if score > best {
					pr["bestScore"] = score
				}
				if strVal(s, "status") == "ac" {
					pr["ac"] = true
				}
			}
		}
		problemsOut := make([]any, 0)
		for _, pidAny := range asAnySlice(list["problemIds"]) {
			pid := jsString(pidAny)
			pr := st.GetProblem(pid)
			if pr != nil {
				pointsTotal := 0.0
				for _, tAny := range asAnySlice(pr["tests"]) {
					t, _ := tAny.(map[string]any)
					if f, ok := jsNumber(t["points"]); ok {
						pointsTotal += f
					}
				}
				problemsOut = append(problemsOut, map[string]any{
					"id": strVal(pr, "id"), "title": strVal(pr, "title"), "pointsTotal": pointsTotal,
				})
			} else {
				problemsOut = append(problemsOut, map[string]any{"id": pid})
			}
		}
		listSummary := map[string]any{
			"id":            strVal(list, "id"),
			"name":          valueOr(list, "name", ""),
			"mode":          valueOr(list, "mode", ""),
			"scoring":       valueOr(list, "scoring", ""),
			"description":   valueOr(list, "description", ""),
			"problemIds":    valueOr(list, "problemIds", []any{}),
			"start":         valueOr(list, "start", ""),
			"end":           valueOr(list, "end", ""),
			"freezeMinutes": valueOr(list, "freezeMinutes", 0),
			"tags":          valueOr(list, "tags", []any{}),
		}
		data = map[string]any{
			"exportedAt": store.NowISO(),
			"list":       listSummary,
			"problems":   problemsOut,
			"users":      usersMap,
		}
	})
	if notFound {
		writeErr(w, http.StatusNotFound, "题单不存在")
		return
	}
	body := marshalIndentNoEscapeM3(data)
	filename := "exam-" + id + "-" + strconv.FormatInt(time.Now().UnixMilli(), 10) + ".json"
	writeDownload(w, "application/json; charset=utf-8", filename, body)
}

func (h *Handler) listClarifications(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	id := r.PathValue("id")
	switch r.Method {
	case http.MethodGet:
		h.st.View(func(st *store.State) {
			writeJSON(w, http.StatusOK, map[string]any{"items": clarifyListM3(st, id, a.Name)})
		})
	case http.MethodPost:
		body, ok := h.mustJSON(w, r, 8*1024*1024)
		if !ok {
			return
		}
		question := safeStringM3(body["question"], 2000)
		q := strings.TrimSpace(question)
		if q == "" {
			writeErr(w, http.StatusInternalServerError, "提问内容不能为空")
			return
		}
		user := a.Name
		if user == "" {
			user = "玩家"
		}
		user = safeStringM3(user, 32)
		var item map[string]any
		err := h.st.Update(func(st *store.State) error {
			item = map[string]any{
				"id":         "c" + strconv.FormatInt(time.Now().UnixMilli(), 36) + randBase36(4),
				"listId":     id,
				"user":       user,
				"question":   safeStringM3(q, 2000),
				"answer":     "",
				"answeredBy": "",
				"answeredAt": "",
				"isPublic":   false,
				"createdAt":  store.NowISO(),
			}
			st.Clarifications = append(st.Clarifications, item)
			return st.Save("clarifications")
		})
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		broadcastM3(h, id, "clarify")
		writeJSON(w, http.StatusCreated, map[string]any{"item": item})
	default:
		writeErr(w, http.StatusMethodNotAllowed, "方法不允许")
	}
}

func clarifyItemAnnouncementM3(item map[string]any) bool {
	return strVal(item, "user") == "^announce"
}

func clarifyListM3(st *store.State, listID, user string) []any {
	u := user
	items := make([]map[string]any, 0)
	for _, x := range st.Clarifications {
		if x == nil {
			continue
		}
		ann := clarifyItemAnnouncementM3(x)
		if listID == "" {
			if !ann {
				continue
			}
		} else {
			if strVal(x, "listId") != listID {
				continue
			}
			answer := strVal(x, "answer")
			if !(ann || strVal(x, "user") == u || (answer != "" && truthy(x["isPublic"]))) {
				continue
			}
		}
		items = append(items, x)
	}
	sort.SliceStable(items, func(i, j int) bool {
		return strVal(items[i], "createdAt") < strVal(items[j], "createdAt")
	})
	out := make([]any, 0, len(items))
	for _, x := range items {
		ann := clarifyItemAnnouncementM3(x)
		userOut := strVal(x, "user")
		if ann {
			userOut = "公告"
		}
		answer := strVal(x, "answer")
		isPublic := truthy(x["isPublic"])
		mine := false
		if !ann {
			mine = strVal(x, "user") == u
		}
		out = append(out, map[string]any{
			"id":           strVal(x, "id"),
			"listId":       strVal(x, "listId"),
			"user":         userOut,
			"question":     strVal(x, "question"),
			"answer":       answer,
			"answeredBy":   strVal(x, "answeredBy"),
			"answeredAt":   strVal(x, "answeredAt"),
			"isPublic":     isPublic,
			"announcement": ann,
			"mine":         mine,
			"createdAt":    valueOr(x, "createdAt", ""),
		})
	}
	return out
}

func (h *Handler) clarifyAnswer(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	id := safeStringM3(body["id"], 40)
	text := safeStringM3(body["answer"], 4000)
	isPublic := truthy(body["isPublic"])
	by := authOf(r).Name
	if by == "" {
		by = "出题人"
	}
	by = safeStringM3(by, 32)
	var item map[string]any
	var notifyUser, notifyTitle, notifyBody, notifyLink string
	var doNotify bool
	errMsg := ""
	err := h.st.Update(func(st *store.State) error {
		var target map[string]any
		for _, x := range st.Clarifications {
			if x != nil && strVal(x, "id") == id {
				target = x
				break
			}
		}
		if target == nil {
			errMsg = "澄清不存在"
			return nil
		}
		a := strings.TrimSpace(text)
		if a == "" {
			errMsg = "回答内容不能为空"
			return nil
		}
		target["answer"] = safeStringM3(a, 4000)
		target["answeredBy"] = by
		target["answeredAt"] = store.NowISO()
		target["isPublic"] = isPublic
		item = target
		if !clarifyItemAnnouncementM3(target) {
			doNotify = true
			notifyUser = strVal(target, "user")
			notifyTitle = "你的提问已回复"
			if isPublic {
				notifyTitle += "（公开）"
			}
			q := strVal(target, "question")
			an := strVal(target, "answer")
			notifyBody = safeStringM3(q, 80) + " → " + safeStringM3(an, 80)
			notifyLink = "#/list/" + strVal(target, "listId")
		}
		return st.Save("clarifications")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if errMsg != "" {
		writeErr(w, http.StatusInternalServerError, errMsg)
		return
	}
	if doNotify {
		PushNotify(h.st, notifyUser, "clarify", notifyTitle, notifyBody, notifyLink)
	}
	broadcastM3(h, strVal(item, "listId"), "clarify")
	writeJSON(w, http.StatusOK, map[string]any{"item": item})
}

func (h *Handler) listAnnounce(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	title := safeStringM3(body["title"], 200)
	bodyText := safeStringM3(body["body"], 2000)
	by := authOf(r).Name
	if by == "" {
		by = "出题人"
	}
	by = safeStringM3(by, 32)
	t := strings.TrimSpace(title)
	if t == "" {
		writeErr(w, http.StatusInternalServerError, "公告标题不能为空")
		return
	}
	var item map[string]any
	err := h.st.Update(func(st *store.State) error {
		now := store.NowISO()
		item = map[string]any{
			"id":         "c" + strconv.FormatInt(time.Now().UnixMilli(), 36) + randBase36(4),
			"listId":     id,
			"user":       "^announce",
			"question":   safeStringM3(t, 200),
			"answer":     safeStringM3(bodyText, 2000),
			"answeredBy": by,
			"answeredAt": now,
			"isPublic":   true,
			"createdAt":  now,
		}
		st.Clarifications = append(st.Clarifications, item)
		return st.Save("clarifications")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	link := "#/lists"
	if id != "" {
		link = "#/list/" + id
	}
	PushNotify(h.st, "", "announce", "比赛公告："+strVal(item, "question"), strVal(item, "answer"), link)
	broadcastM3(h, id, "clarify")
	writeJSON(w, http.StatusCreated, map[string]any{"item": item})
}

func (h *Handler) listVirtual(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	switch r.Method {
	case http.MethodPost:
		body, ok := h.mustJSON(w, r, 8*1024*1024)
		if !ok {
			return
		}
		user := authOf(r).Name
		minutes := parseIntJS(body["minutes"], 0)
		if minutes < 0 {
			minutes = 0
		}
		if minutes > 24*60 {
			minutes = 24 * 60
		}
		if minutes == 0 {
			writeErr(w, http.StatusBadRequest, "虚拟参赛时长无效")
			return
		}
		var vItem map[string]any
		notFound := false
		err := h.st.Update(func(st *store.State) error {
			var list map[string]any
			for _, l := range st.Lists {
				if l != nil && strVal(l, "id") == id {
					list = l
					break
				}
			}
			if list == nil {
				notFound = true
				return nil
			}
			start := time.Now().UnixMilli()
			end := start + int64(minutes)*60000
			nowISO := store.NowISO()
			virtuals := make([]any, 0)
			if old, ok := list["virtuals"].([]any); ok {
				for _, vAny := range old {
					v, _ := vAny.(map[string]any)
					if v != nil && strVal(v, "user") != user {
						virtuals = append(virtuals, v)
					}
				}
			}
			vItem = map[string]any{
				"user":      user,
				"start":     time.UnixMilli(start).UTC().Format("2006-01-02T15:04:05.000Z"),
				"end":       time.UnixMilli(end).UTC().Format("2006-01-02T15:04:05.000Z"),
				"minutes":   minutes,
				"createdAt": nowISO,
			}
			virtuals = append(virtuals, vItem)
			list["virtuals"] = virtuals
			return st.Save("lists")
		})
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		if notFound {
			writeErr(w, http.StatusNotFound, "题单不存在")
			return
		}
		broadcastM3(h, id, "virtual")
		writeJSON(w, http.StatusOK, map[string]any{"virtual": vItem})
	case http.MethodDelete:
		user := authOf(r).Name
		notFound := false
		err := h.st.Update(func(st *store.State) error {
			var list map[string]any
			for _, l := range st.Lists {
				if l != nil && strVal(l, "id") == id {
					list = l
					break
				}
			}
			if list == nil {
				notFound = true
				return nil
			}
			virtuals := make([]any, 0)
			if old, ok := list["virtuals"].([]any); ok {
				for _, vAny := range old {
					v, _ := vAny.(map[string]any)
					if v != nil && strVal(v, "user") != user {
						virtuals = append(virtuals, v)
					}
				}
			}
			list["virtuals"] = virtuals
			return st.Save("lists")
		})
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		if notFound {
			writeErr(w, http.StatusNotFound, "题单不存在")
			return
		}
		broadcastM3(h, id, "virtual")
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		writeErr(w, http.StatusMethodNotAllowed, "方法不允许")
	}
}

/* ---------------- Cookie 与站外拉题 ---------------- */

func (h *Handler) cookies(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		h.st.View(func(st *store.State) {
			out := map[string]any{}
			for site := range extsvc.SiteMeta {
				item, _ := st.Cookies[site].(map[string]any)
				if item != nil {
					cookie := jsString(item["cookie"])
					r := []rune(cookie)
					preview := cookie
					if len(r) > 32 {
						preview = string(r[:32]) + "…"
					}
					source := strVal(item, "source")
					if source == "" {
						source = "manual"
					}
					out[site] = map[string]any{
						"saved": true, "savedAt": valueOr(item, "savedAt", ""),
						"source": source, "preview": preview, "length": len(r),
					}
				} else {
					out[site] = map[string]any{"saved": false}
				}
			}
			writeJSON(w, http.StatusOK, out)
		})
	case http.MethodPut:
		body, ok := h.mustJSON(w, r, 8*1024*1024)
		if !ok {
			return
		}
		site := jsString(body["site"])
		if _, valid := extsvc.SiteMeta[site]; !valid {
			writeErr(w, http.StatusBadRequest, "不支持的站点")
			return
		}
		cookie := strings.TrimSpace(safeStringM3(body["cookie"], 30000))
		if cookie == "" {
			writeErr(w, http.StatusBadRequest, "Cookie 不能为空")
			return
		}
		err := h.st.Update(func(st *store.State) error {
			if st.Cookies == nil {
				st.Cookies = map[string]any{}
			}
			st.Cookies[site] = map[string]any{"cookie": cookie, "savedAt": store.NowISO(), "source": "manual"}
			return st.Save("cookies")
		})
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	default:
		writeErr(w, http.StatusMethodNotAllowed, "方法不允许")
	}
}

func (h *Handler) cookiesAuto(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	site := jsString(body["site"])
	if _, valid := extsvc.SiteMeta[site]; !valid {
		writeErr(w, http.StatusBadRequest, "不支持的站点")
		return
	}
	res, err := extsvc.AutoCookies(h.st, site)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	out := map[string]any{"ok": true}
	for k, v := range res {
		out[k] = v
	}
	writeJSON(w, http.StatusOK, out)
}

func siteHeadersM3(site string, cookie string) map[string]string {
	headers := map[string]string{}
	if meta, ok := extsvc.SiteMeta[site]; ok {
		headers["Referer"] = jsString(meta["home"])
	}
	if cookie != "" {
		headers["Cookie"] = cookie
	}
	return headers
}

func (h *Handler) externalListPreview(w http.ResponseWriter, r *http.Request) {
	h.externalList(w, r, false)
}
func (h *Handler) externalListImport(w http.ResponseWriter, r *http.Request) {
	h.externalList(w, r, true)
}

func (h *Handler) externalList(w http.ResponseWriter, r *http.Request, doImport bool) {
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	site := jsString(body["site"])
	if site == "" {
		site = "pintia"
	}
	if site != "pintia" && site != "nowcoder" && site != "luogu" && site != "vjudge" {
		writeErr(w, http.StatusBadRequest, "外部题单导入目前支持 PTA、牛客、洛谷和 VJudge")
		return
	}
	cookie := extsvc.CookieFor(h.st, site)
	headers := siteHeadersM3(site, cookie)
	query := jsString(body["query"])
	if query == "" {
		query = jsString(body["url"])
	}
	set, err := extsvc.FetchProblemSet(site, query, headers)
	if err != nil {
		msg := err.Error()
		if msg == "" {
			if doImport {
				msg = "题单导入失败"
			} else {
				msg = "题单解析失败"
			}
		}
		writeErr(w, http.StatusBadGateway, msg)
		return
	}
	if !doImport {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok": true, "preview": extsvc.PreviewProblemSet(set), "usedCookie": cookie != "",
		})
		return
	}
	userName := authOf(r).Name
	var result map[string]any
	var notifyTitle, notifyBody, notifyLink string
	err = h.st.Update(func(st *store.State) error {
		res, info, err := importExternalSetM3(st, set, userName)
		if err != nil {
			return err
		}
		result = res
		notifyTitle = info["title"]
		notifyBody = info["body"]
		notifyLink = info["link"]
		return nil
	})
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	PushNotify(h.st, userName, "import", notifyTitle, notifyBody, notifyLink)
	out := map[string]any{"ok": true}
	for k, v := range result {
		out[k] = v
	}
	writeJSON(w, http.StatusOK, out)
}

func importExternalSetM3(st *store.State, set map[string]any, userName string) (map[string]any, map[string]string, error) {
	now := store.NowISO()
	problemsIn := asProblemSliceM3(set["problems"])
	if len(problemsIn) == 0 {
		return nil, nil, &httpErrorM3{status: 502, msg: "题单没有可导入的题目"}
	}
	if len(problemsIn) > 200 {
		return nil, nil, &httpErrorM3{status: 502, msg: "题单超过 200 题，当前版本不支持一次导入"}
	}
	existing := map[string]map[string]any{}
	for _, p := range st.Problems {
		if p == nil || strVal(p, "externalId") == "" {
			continue
		}
		if strVal(p, "visibility") == "private" && strVal(p, "owner") != userName {
			continue
		}
		existing[strVal(p, "origin")+"\x00"+strVal(p, "externalId")] = p
	}
	site := strVal(set, "site")
	siteName := "PTA"
	switch site {
	case "nowcoder":
		siteName = "牛客"
	case "luogu":
		siteName = "洛谷"
	case "vjudge":
		siteName = "VJudge"
	case "jisuanke":
		siteName = "计蒜客"
	}
	siteTag := siteName
	if siteName == "PTA" {
		siteTag = "拼题A"
	}
	ids := []string{}
	created := []any{}
	reused := []any{}
	for _, rawAny := range problemsIn {
		raw := mapVal(rawAny)
		data := normalizeProblemM3(raw)
		if strVal(data, "title") == "" {
			continue
		}
		key := strVal(data, "origin") + "\x00" + strVal(data, "externalId")
		if old := existing[key]; old != nil {
			ids = append(ids, strVal(old, "id"))
			reused = append(reused, map[string]any{"id": strVal(old, "id"), "title": strVal(old, "title")})
			continue
		}
		id := chooseProblemIDM3(st, data, strVal(set, "site"))
		problem := map[string]any{}
		for k, v := range data {
			problem[k] = v
		}
		problemTags := safeTagsM3(data["tags"])
		if !hasTagM3(problemTags, siteTag) {
			problemTags = append(problemTags, siteTag)
		}
		problem["id"] = id
		problem["tags"] = problemTags
		problem["visibility"] = "private"
		problem["owner"] = userName
		problem["createdAt"] = now
		problem["updatedAt"] = now
		st.Problems = append(st.Problems, problem)
		existing[key] = problem
		ids = append(ids, id)
		created = append(created, map[string]any{"id": id, "title": strVal(problem, "title")})
	}
	if len(ids) == 0 {
		return nil, nil, &httpErrorM3{status: 502, msg: "题单没有可导入的有效题目"}
	}
	listID := st.NextListID()
	listName := strVal(set, "title")
	if listName == "" {
		listName = siteName + " 题单 " + listID
	}
	desc := strVal(set, "description")
	sourceURL := strVal(set, "sourceUrl")
	descOut := desc
	if desc != "" {
		descOut += "\n\n"
	}
	descOut += "从 " + siteName + " 导入：" + sourceURL
	mode := "free"
	if m, _ := set["mode"].(string); m == "exam" {
		mode = "exam"
	}
	scoring := "acm"
	if sc, _ := set["scoring"].(string); sc == "points" {
		scoring = "points"
	}
	list := map[string]any{
		"id": listID, "name": listName, "description": descOut,
		"mode": mode, "scoring": scoring, "problemIds": toAnyStrings(ids),
		"start": jsString(set["start"]), "end": jsString(set["end"]), "freezeMinutes": 0,
		"tags": []any{siteTag}, "visibility": "private", "owner": userName, "createdAt": now, "updatedAt": now,
	}
	st.Lists = append(st.Lists, list)
	if err := st.Save("problems"); err != nil {
		return nil, nil, err
	}
	if err := st.Save("lists"); err != nil {
		return nil, nil, err
	}
	info := map[string]string{
		"title": siteName + " 题单导入完成",
		"body":  "《" + listName + "》新增 " + strconv.Itoa(len(created)) + " 题，复用 " + strconv.Itoa(len(reused)) + " 题",
		"link":  "#/list/" + listID,
	}
	return map[string]any{"list": list, "created": created, "reused": reused}, info, nil
}

func (h *Handler) externalFetch(w http.ResponseWriter, r *http.Request) {
	body, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	site := jsString(body["site"])
	if _, valid := extsvc.SiteMeta[site]; !valid {
		writeErr(w, http.StatusBadRequest, "不支持的站点")
		return
	}
	cookie := extsvc.CookieFor(h.st, site)
	data, err := extsvc.FetchProblem(site, jsString(body["query"]), cookie)
	if err != nil {
		msg := err.Error()
		if msg == "" {
			msg = "拉取失败"
		}
		writeErr(w, http.StatusBadGateway, msg)
		return
	}
	if data != nil && truthy(data["collection"]) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "collection": data["collection"], "usedCookie": cookie != ""})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "problem": data, "usedCookie": cookie != ""})
}
