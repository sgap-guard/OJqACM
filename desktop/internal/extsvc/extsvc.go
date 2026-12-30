// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package extsvc 是 Node 版 lib/external.js 的 Go 移植：站外拉题（PTA/拼题A、牛客、洛谷、VJudge、计蒜客）、
// 外部题单抓取、HTML→Markdown 以及 Windows 浏览器 Cookie 自动读取。
package extsvc

import (
	"errors"
	"fmt"
	"strings"

	"ojqacm/desktop/internal/store"
)

// SiteMeta 与 Node 版 external.SITE_META 同构（含 name/home/domains）。
var SiteMeta = map[string]map[string]any{
	"luogu":    {"name": "洛谷", "home": "https://www.luogu.com.cn/", "domains": []string{"luogu.com.cn"}},
	"nowcoder": {"name": "牛客", "home": "https://www.nowcoder.com/", "domains": []string{"nowcoder.com"}},
	"jisuanke": {"name": "计蒜客", "home": "https://www.jisuanke.com/", "domains": []string{"jisuanke.com", "jisuanke.cn"}},
	"vjudge":   {"name": "Vjudge", "home": "https://vjudge.net/", "domains": []string{"vjudge.net"}},
	"pintia":   {"name": "拼题A PTA", "home": "https://pintia.cn/", "domains": []string{"pintia.cn"}},
}

// SiteOrder 保留 Node 对象键的遍历顺序，供需要稳定顺序的上层使用。
var SiteOrder = []string{"luogu", "nowcoder", "jisuanke", "vjudge", "pintia"}

// FetchProblem 对应 Node 版 external.fetchProblem(site, query, cookie)。
func FetchProblem(site, query, cookie string) (map[string]any, error) {
	if SiteMeta[site] == nil {
		return nil, errors.New("不支持该站点: " + site)
	}
	raw := strings.TrimSpace(query)
	if raw == "" {
		return nil, errors.New("请输入题目编号或链接")
	}
	headers := map[string]string{"Referer": siteHome(site)}
	if cookie != "" {
		headers["Cookie"] = cookie
	}
	switch site {
	case "luogu":
		return fetchLuoguProblem(raw, headers, newCookieJar())
	case "nowcoder":
		if m := ncCollectionPathRe.FindStringSubmatch(raw); m != nil {
			return fetchNowcoderCollection(m[1], headers)
		}
		if m := ncCollectionBareRe.FindStringSubmatch(raw); m != nil {
			return fetchNowcoderCollection(m[1], headers)
		}
		if pm := ncPracticeRe.FindStringSubmatch(raw); pm != nil {
			return fetchNowcoderPractice(pm[1], headers)
		}
		id := ""
		if m := ncProblemPathRe.FindStringSubmatch(raw); m != nil {
			id = m[1]
		}
		if id == "" {
			if m := ncProblemBareRe.FindStringSubmatch(raw); m != nil {
				id = m[2]
			}
		}
		if id == "" {
			id = raw
		}
		return fetchNowcoderProblem(id, headers)
	case "jisuanke":
		return fetchJisuankeProblem(raw, headers)
	case "pintia":
		return fetchPintia(raw, headers)
	case "vjudge":
		id := ""
		if m := vjProblemPathRe.FindStringSubmatch(raw); m != nil {
			id = m[1]
		}
		if id == "" {
			id = raw
		}
		url := "https://vjudge.net/problem/" + encodeURIComponent(id)
		return fetchGenericProblemPage(url, site, headers)
	}
	return nil, errors.New("不支持该站点: " + site)
}

// fetchGenericProblemPage 对应 fetchProblem 末尾的通用抓取分支（仅 VJudge 走这里）。
func fetchGenericProblemPage(url, site string, headers map[string]string) (map[string]any, error) {
	res, err := httpGet(url, headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if res.Status == 403 {
		return nil, errors.New("目标站点返回 403：Cookie 无效或触发风控，请重新获取 Cookie")
	}
	if res.Status == 404 {
		return nil, errors.New("题目不存在（404）")
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, fmt.Errorf("目标站点返回 HTTP %d", res.Status)
	}
	data, err := parseGeneric(string(res.Body), site)
	if err != nil {
		return nil, err
	}
	data["fetchedAt"] = store.NowISO()
	data["experimental"] = true
	return data, nil
}

// FetchProblemSet 对应 Node 版 external.fetchProblemSet(site, raw, headers)。
func FetchProblemSet(site, raw string, headers map[string]string) (map[string]any, error) {
	if headers == nil {
		headers = map[string]string{}
	}
	switch site {
	case "pintia":
		return fetchPintiaSet(raw, headers)
	case "luogu":
		return fetchLuoguSet(raw, headers)
	case "nowcoder":
		return fetchNowcoderSet(raw, headers)
	case "vjudge":
		return fetchVJudgeSet(raw, headers)
	}
	return nil, errors.New("外部题单导入目前支持 PTA、牛客、洛谷和 VJudge")
}

// FetchPintiaSet 对应 Node 模块单独导出的 external.fetchPintiaSet(raw, headers)。
func FetchPintiaSet(raw string, headers map[string]string) (map[string]any, error) {
	if headers == nil {
		headers = map[string]string{}
	}
	return fetchPintiaSet(raw, headers)
}

// PreviewProblemSet 对应 Node 版 external.previewProblemSet(set)。
func PreviewProblemSet(set map[string]any) map[string]any {
	if set == nil {
		return map[string]any{}
	}
	problems := asMapSlice(set["problems"])
	items := make([]map[string]any, 0, len(problems))
	for i, p := range problems {
		score := jsNumber(p["ptaScore"])
		if !isTruthyNum(score) {
			// Number(p.ptaScore) || (p.tests && p.tests[0] ? p.tests[0].points : 0)
			var fallback any = 0
			if tests := asMapSlice(p["tests"]); len(tests) > 0 {
				fallback = tests[0]["points"]
			}
			if fallback == nil {
				fallback = 0
			}
			score = jsNumber(fallback)
		}
		sampleCount := 0
		if s, ok := isArray(p["samples"]); ok {
			sampleCount = len(s)
		}
		items = append(items, map[string]any{
			"index":      i + 1,
			"title":      p["title"],
			"externalId": p["externalId"],
			"score":      score,
			"samples":    sampleCount,
		})
	}
	return map[string]any{
		"site":         set["site"],
		"sourceUrl":    set["sourceUrl"],
		"setId":        set["setId"],
		"title":        set["title"],
		"description":  set["description"],
		"mode":         set["mode"],
		"scoring":      set["scoring"],
		"start":        set["start"],
		"end":          set["end"],
		"totalScore":   set["totalScore"],
		"problemCount": set["problemCount"],
		"items":        items,
	}
}

// CookieFor 对应 Node 版 external.cookieFor(site)，读取 store 中已保存的 Cookie 字符串。
func CookieFor(st *store.Store, site string) string {
	if st == nil {
		return ""
	}
	out := ""
	st.View(func(s *store.State) {
		item, ok := s.Cookies[site].(map[string]any)
		if !ok || item == nil {
			return
		}
		if c, ok := item["cookie"].(string); ok && c != "" {
			out = c
		}
	})
	return out
}

// CleanLegacyPTAProblems 对应 Node 版 external.cleanLegacyPtaProblems()：
// 清理已有 PTA 题面中的 <br> 与重复样例段，有改动时保存 problems.json。
func CleanLegacyPTAProblems(st *store.Store) bool {
	if st == nil {
		return false
	}
	changed := false
	err := st.Update(func(s *store.State) error {
		for _, p := range s.Problems {
			if p == nil {
				continue
			}
			if jsString(p["origin"]) != "pintia" && jsString(p["source"]) != "拼题A PTA" {
				continue
			}
			desc := jsString(p["description"])
			next := CleanPTADescription(desc)
			if next != "" && next != desc {
				p["description"] = next
				p["updatedAt"] = store.NowISO()
				changed = true
			}
		}
		if changed {
			return s.Save("problems")
		}
		return nil
	})
	if err != nil {
		return changed
	}
	return changed
}
