// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"sort"
	"strings"

	"ojqacm/desktop/internal/langs"
	"ojqacm/desktop/internal/store"
)

func buildProfileExport(st *store.State, me map[string]any) map[string]any {
	userName := strVal(me, "name")
	now := store.NowISO()
	mySubs := make([]map[string]any, 0)
	for _, s := range st.Submissions {
		if s != nil && strVal(s, "user") == userName {
			mySubs = append(mySubs, s)
		}
	}
	myProblems := make([]map[string]any, 0)
	for _, p := range st.Problems {
		if p != nil && strVal(p, "owner") == userName && strVal(p, "visibility") == "private" {
			myProblems = append(myProblems, p)
		}
	}
	myLists := make([]map[string]any, 0)
	for _, l := range st.Lists {
		if l == nil {
			continue
		}
		if strVal(l, "owner") == userName {
			myLists = append(myLists, l)
			continue
		}
		id := strVal(l, "id")
		if strVal(l, "owner") == "" && strVal(l, "visibility") != "private" && id != "S0001" && id != "S0002" {
			myLists = append(myLists, l)
		}
	}
	draftKeys := []string{}
	for key := range st.Drafts {
		if strings.HasPrefix(key, userName+"|") {
			draftKeys = append(draftKeys, key)
		}
	}
	sort.Strings(draftKeys)
	drafts := map[string]any{}
	for _, key := range draftKeys {
		item, _ := st.Drafts[key].(map[string]any)
		if item != nil {
			drafts[key] = map[string]any{
				"code":      jsString(item["code"]),
				"updatedAt": jsString(item["updatedAt"]),
			}
		}
	}
	solved := map[string]bool{}
	acceptedCount := 0
	for _, s := range mySubs {
		if strVal(s, "status") == "ac" && strVal(s, "phase") == "done" {
			solved[strVal(s, "problemId")] = true
			acceptedCount++
		}
	}
	listProgress := make([]any, 0, len(myLists))
	for _, l := range myLists {
		ids := asAnySlice(l["problemIds"])
		listSubs := make([]map[string]any, 0)
		for _, s := range mySubs {
			if strVal(s, "listId") == strVal(l, "id") {
				listSubs = append(listSubs, s)
			}
		}
		listSolved := map[string]bool{}
		for _, s := range listSubs {
			if strVal(s, "status") == "ac" && strVal(s, "phase") == "done" {
				listSolved[strVal(s, "problemId")] = true
			}
		}
		listProgress = append(listProgress, map[string]any{
			"id":              strVal(l, "id"),
			"name":            strVal(l, "name"),
			"problemCount":    len(ids),
			"submissionCount": len(listSubs),
			"solvedCount":     len(listSolved),
		})
	}
	problemsOut := make([]any, 0, len(myProblems))
	for _, p := range myProblems {
		problemsOut = append(problemsOut, cloneMapJSON(p))
	}
	listsOut := make([]any, 0, len(myLists))
	for _, l := range myLists {
		listsOut = append(listsOut, cloneMapJSON(l))
	}
	subsOut := make([]any, 0, len(mySubs))
	for _, s := range mySubs {
		subsOut = append(subsOut, cloneMapJSON(s))
	}
	role := strVal(me, "role")
	if role == "" {
		role = "user"
	}
	var createdAt any
	if v, ok := me["createdAt"]; ok && v != nil && v != "" {
		createdAt = v
	} else {
		createdAt = nil
	}
	return map[string]any{
		"format":     "ojqacm-profile",
		"version":    1,
		"exportedAt": now,
		"account": map[string]any{
			"name":      userName,
			"role":      role,
			"aiAllowed": truthy(me["aiAllowed"]),
			"createdAt": createdAt,
		},
		"summary": map[string]any{
			"submissions":     len(mySubs),
			"accepted":        acceptedCount,
			"solvedProblems":  len(solved),
			"lists":           len(myLists),
			"privateProblems": len(myProblems),
			"drafts":          len(draftKeys),
		},
		"problems":     problemsOut,
		"lists":        listsOut,
		"listProgress": listProgress,
		"submissions":  subsOut,
		"drafts":       drafts,
	}
}

// importProfileM3 在已持有的写锁状态内导入个人数据；返回 summary 或错误。
func importProfileM3(st *store.State, me map[string]any, payload map[string]any, visibleListForMe func(map[string]any) bool) (map[string]any, error) {
	userName := strVal(me, "name")
	if payload == nil || strVal(payload, "format") != "ojqacm-profile" {
		return nil, &httpErrorM3{status: 400, msg: "不是有效的 OJqACM 个人信息文件（缺少 format=ojqacm-profile）"}
	}
	if f, ok := jsNumber(payload["version"]); ok && f > 1 {
		return nil, &httpErrorM3{status: 400, msg: "个人信息文件版本过新，请升级后再导入"}
	}
	now := store.NowISO()
	summary := map[string]any{
		"problemsCreated": 0, "problemsReused": 0, "listsCreated": 0, "listsReused": 0,
		"submissionsImported": 0, "submissionsSkipped": 0, "draftsImported": 0,
	}
	inc := func(key string) {
		summary[key] = summary[key].(int) + 1
	}
	problemMap := map[string]string{}
	usedProblemIDs := map[string]bool{}
	for _, p := range st.Problems {
		if p != nil {
			usedProblemIDs[strVal(p, "id")] = true
		}
	}
	problemsIn := asAnySlice(payload["problems"])
	if len(problemsIn) > 5000 {
		problemsIn = problemsIn[:5000]
	}
	for _, rawAny := range problemsIn {
		raw := mapVal(rawAny)
		oldID := safeStringM3(raw["id"], 20)
		var existing map[string]any
		if oldID != "" {
			existing = st.GetProblem(oldID)
		}
		if existing != nil {
			owner := strVal(existing, "owner")
			if owner == "" || owner == userName || strVal(existing, "visibility") != "private" {
				if oldID != "" {
					problemMap[oldID] = strVal(existing, "id")
				}
				inc("problemsReused")
				continue
			}
		}
		data := normalizeProblemM3(raw)
		if strVal(data, "title") == "" {
			continue
		}
		id := ""
		if oldID != "" && !usedProblemIDs[oldID] {
			id = oldID
		}
		if id == "" {
			id = st.NextProblemID(problemIDPrefix(strVal(data, "origin")))
		}
		for usedProblemIDs[id] {
			id = st.NextProblemID(problemIDPrefix(strVal(data, "origin")))
		}
		createdAt := now
		if raw["createdAt"] != nil && jsString(raw["createdAt"]) != "" {
			createdAt = safeStringM3(jsString(raw["createdAt"]), 40)
		}
		problem := map[string]any{}
		for k, v := range data {
			problem[k] = v
		}
		problem["id"] = id
		problem["visibility"] = "private"
		problem["owner"] = userName
		problem["createdAt"] = createdAt
		problem["updatedAt"] = now
		st.Problems = append(st.Problems, problem)
		usedProblemIDs[id] = true
		if oldID != "" {
			problemMap[oldID] = id
		}
		inc("problemsCreated")
	}
	if summary["problemsCreated"].(int) > 0 {
		if err := st.Save("problems"); err != nil {
			return nil, err
		}
	}

	listMap := map[string]string{}
	listsIn := asAnySlice(payload["lists"])
	if len(listsIn) > 5000 {
		listsIn = listsIn[:5000]
	}
	for _, rawAny := range listsIn {
		raw := mapVal(rawAny)
		oldID := safeStringM3(raw["id"], 20)
		sourceIDs := asAnySlice(raw["problemIds"])
		ids := []string{}
		for _, pid := range sourceIDs {
			mapped := problemMap[jsString(pid)]
			if mapped == "" {
				mapped = jsString(pid)
			}
			if st.GetProblem(mapped) != nil && !containsStr(ids, mapped) {
				ids = append(ids, mapped)
			}
		}
		if len(ids) == 0 {
			continue
		}
		name := strings.TrimSpace(safeStringM3(raw["name"], 100))
		if name == "" {
			name = "导入的题单"
		}
		var same map[string]any
		for _, l := range st.Lists {
			if l == nil || strVal(l, "owner") != userName || strVal(l, "name") != name {
				continue
			}
			lp := asAnySlice(l["problemIds"])
			if len(lp) != len(ids) {
				continue
			}
			ok := true
			for _, id := range ids {
				if !containsAnyStr(lp, id) {
					ok = false
					break
				}
			}
			if ok {
				same = l
				break
			}
		}
		if same != nil {
			if oldID != "" {
				listMap[oldID] = strVal(same, "id")
			}
			inc("listsReused")
			continue
		}
		list := map[string]any{
			"id":            st.NextListID(),
			"name":          name,
			"description":   safeStringM3(raw["description"], 20000),
			"mode":          "free",
			"scoring":       "acm",
			"problemIds":    toAnyStrings(ids),
			"start":         safeStringM3(raw["start"], 40),
			"end":           safeStringM3(raw["end"], 40),
			"freezeMinutes": clampIntJS(raw["freezeMinutes"], 0, 100000, 0),
			"tags":          safeTagsM3(raw["tags"]),
			"visibility":    "private",
			"owner":         userName,
			"createdAt":     now,
			"updatedAt":     now,
		}
		if m, _ := raw["mode"].(string); m == "exam" {
			list["mode"] = "exam"
		}
		if sc, _ := raw["scoring"].(string); sc == "points" {
			list["scoring"] = "points"
		}
		if raw["createdAt"] != nil && jsString(raw["createdAt"]) != "" {
			list["createdAt"] = safeStringM3(jsString(raw["createdAt"]), 40)
		}
		st.Lists = append(st.Lists, list)
		if oldID != "" {
			listMap[oldID] = strVal(list, "id")
		}
		inc("listsCreated")
	}
	if summary["listsCreated"].(int) > 0 {
		if err := st.Save("lists"); err != nil {
			return nil, err
		}
	}

	usedSids := map[string]bool{}
	for _, s := range st.Submissions {
		if s != nil {
			usedSids[strVal(s, "sid")] = true
		}
	}
	subsIn := asAnySlice(payload["submissions"])
	if len(subsIn) > 50000 {
		subsIn = subsIn[:50000]
	}
	for _, rawAny := range subsIn {
		raw, ok := rawAny.(map[string]any)
		if !ok || raw == nil {
			continue
		}
		rawProblemID := jsString(raw["problemId"])
		problemID := problemMap[rawProblemID]
		if problemID == "" {
			problemID = rawProblemID
		}
		if st.GetProblem(problemID) == nil {
			inc("submissionsSkipped")
			continue
		}
		lang := jsString(raw["lang"])
		if _, okLang := langs.ByID[lang]; !okLang {
			inc("submissionsSkipped")
			continue
		}
		oldSid := ""
		if sidStr, _ := raw["sid"].(string); store.IsSubmissionCode(sidStr) {
			oldSid = sidStr
		}
		rawCreatedAt := jsString(raw["createdAt"])
		if oldSid != "" {
			var sameSid map[string]any
			for _, s := range st.Submissions {
				if s != nil && strVal(s, "sid") == oldSid {
					sameSid = s
					break
				}
			}
			if sameSid != nil {
				if strVal(sameSid, "user") == userName && strVal(sameSid, "problemId") == problemID &&
					strVal(sameSid, "createdAt") == rawCreatedAt {
					inc("submissionsSkipped")
					continue
				}
				oldSid = ""
			}
		}
		sid := ""
		if oldSid != "" && !usedSids[oldSid] {
			sid = oldSid
		}
		if sid == "" {
			sid = generateSID()
		}
		for usedSids[sid] {
			sid = generateSID()
		}
		listID := ""
		rawListID := jsString(raw["listId"])
		if mapped := listMap[rawListID]; mapped != "" {
			listID = mapped
		} else if rawListID != "" {
			for _, l := range st.Lists {
				if l != nil && strVal(l, "id") == rawListID && visibleListForMe(l) {
					listID = rawListID
					break
				}
			}
		}
		caseList := []any{}
		if casesIn, ok := raw["cases"].([]any); ok {
			if len(casesIn) > 100 {
				casesIn = casesIn[:100]
			}
			for _, cAny := range casesIn {
				c, _ := cAny.(map[string]any)
				caseList = append(caseList, map[string]any{
					"status":   safeStringM3(c["status"], 10),
					"timeMs":   clampIntJS(c["timeMs"], 0, 3600000, 0),
					"memoryKB": clampIntJS(c["memoryKB"], 0, 1024*1024, 0),
					"score":    clampIntJS(c["score"], 0, 1000000, 0),
					"message":  safeStringM3(c["message"], 1000),
				})
			}
		}
		phase := safeStringM3(raw["phase"], 20)
		if phase == "" {
			phase = "done"
		}
		createdAt := now
		if rawCreatedAt != "" {
			createdAt = safeStringM3(rawCreatedAt, 40)
		}
		sub := map[string]any{
			"sid":        sid,
			"problemId":  problemID,
			"user":       userName,
			"lang":       lang,
			"std":        safeStringM3(raw["std"], 20),
			"o2":         truthy(raw["o2"]),
			"code":       safeStringM3(raw["code"], 2*1024*1024),
			"listId":     listID,
			"phase":      phase,
			"status":     safeStringM3(raw["status"], 10),
			"timeMs":     clampIntJS(raw["timeMs"], 0, 3600000, 0),
			"memoryKB":   clampIntJS(raw["memoryKB"], 0, 1024*1024, 0),
			"score":      clampIntJS(raw["score"], 0, 1000000, 0),
			"maxScore":   clampIntJS(raw["maxScore"], 0, 1000000, 0),
			"passCount":  clampIntJS(raw["passCount"], 0, 100000, 0),
			"totalCount": clampIntJS(raw["totalCount"], 0, 100000, 0),
			"cases":      caseList,
			"createdAt":  createdAt,
		}
		st.Submissions = append(st.Submissions, sub)
		usedSids[sid] = true
		inc("submissionsImported")
	}
	if summary["submissionsImported"].(int) > 0 {
		if err := st.Save("submissions"); err != nil {
			return nil, err
		}
	}

	if draftsIn, ok := payload["drafts"].(map[string]any); ok {
		if st.Drafts == nil {
			st.Drafts = map[string]any{}
		}
		keys := make([]string, 0, len(draftsIn))
		for k := range draftsIn {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, oldKey := range keys {
			item, _ := draftsIn[oldKey].(map[string]any)
			parts := strings.Split(oldKey, "|")
			if len(parts) != 3 {
				continue
			}
			problemID := problemMap[parts[1]]
			if problemID == "" {
				problemID = parts[1]
			}
			lang := parts[2]
			if st.GetProblem(problemID) == nil {
				continue
			}
			if _, okLang := langs.ByID[lang]; !okLang {
				continue
			}
			if item == nil {
				continue
			}
			codeStr, okCode := item["code"].(string)
			if !okCode {
				continue
			}
			key := userName + "|" + problemID + "|" + lang
			nextAt := jsString(item["updatedAt"])
			nextCode := safeStringM3(codeStr, 2*1024*1024)
			existing, _ := st.Drafts[key].(map[string]any)
			if existing != nil {
				if jsString(existing["updatedAt"]) > nextAt {
					continue
				}
				if jsString(existing["code"]) == nextCode && jsString(existing["updatedAt"]) == nextAt {
					continue
				}
			}
			if nextAt == "" {
				nextAt = now
			}
			st.Drafts[key] = map[string]any{"code": nextCode, "updatedAt": nextAt}
			inc("draftsImported")
		}
		if summary["draftsImported"].(int) > 0 {
			if err := st.Save("drafts"); err != nil {
				return nil, err
			}
		}
	}
	return summary, nil
}

type httpErrorM3 struct {
	status int
	msg    string
}

func (e *httpErrorM3) Error() string { return e.msg }

func containsStr(arr []string, s string) bool {
	for _, x := range arr {
		if x == s {
			return true
		}
	}
	return false
}

func containsAnyStr(arr []any, s string) bool {
	for _, x := range arr {
		if jsString(x) == s {
			return true
		}
	}
	return false
}

func toAnyStrings(arr []string) []any {
	out := make([]any, len(arr))
	for i, s := range arr {
		out[i] = s
	}
	return out
}
