// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

var (
	genericCandidateRes = []*regexp.Regexp{
		regexp.MustCompile("(?i)<div[^>]*class=\"[^\"]*(?:problem-content|subject-question|question-content|problem-statement|nc-post-content)[^\"]*\"[^>]*>([\\s\\S]*?)</div>\\s*(?:<div|<aside|</section)"),
		regexp.MustCompile("(?i)<section[^>]*class=\"[^\"]*(?:problem|subject)[^\"]*\"[^>]*>([\\s\\S]*?)</section>"),
		regexp.MustCompile("(?i)<article[^>]*>([\\s\\S]*?)</article>"),
	}
	preSampleRe = regexp.MustCompile("(?i)<pre[^>]*>([\\s\\S]*?)</pre>")

	jsProblemPathRe = regexp.MustCompile("(?i)/problem/([A-Za-z]\\d+)")
	jsTRe           = regexp.MustCompile("(?i)/t/([A-Za-z]?\\d+)")
	jsBareRe        = regexp.MustCompile("(?i)(?:^|\\b)([A-Za-z]\\d{3,})\\b")
	jsLetterStartRe = regexp.MustCompile("^[A-Za-z]")
	jsuankeNameRe   = regexp.MustCompile("(?i)^jisuanke$")
)

// parseGeneric 对应 Node 版 parseGeneric(html, site)。
func parseGeneric(html, site string) (map[string]any, error) {
	title := extractTitle(html)
	content := ""
	for _, re := range genericCandidateRes {
		m := re.FindStringSubmatch(html)
		if m != nil && jsLen(strings.TrimSpace(stripTags(m[1]))) > 80 {
			content = m[1]
			break
		}
	}
	if content == "" {
		desc := extractMeta(html, "description")
		if desc == "" {
			desc = extractMeta(html, "og:description")
		}
		if jsLen(desc) > 60 {
			content = "<p>" + desc + "</p>"
		}
	}
	if content == "" {
		return nil, errors.New("未能解析" + siteName(site) + "题目内容（站点反爬、需要登录或页面结构已变化）")
	}
	samples := []map[string]any{}
	for _, mm := range preSampleRe.FindAllStringSubmatch(content, -1) {
		if len(samples) >= 40 {
			break
		}
		if len(mm) < 2 {
			continue
		}
		text := decodeEntities(anyTagRe.ReplaceAllString(mm[1], ""))
		if trimmed := strings.TrimSpace(text); trimmed != "" {
			samples = append(samples, map[string]any{"input": trimmed, "output": ""})
		}
	}
	if len(samples) > 6 {
		samples = samples[:6]
	}
	return map[string]any{
		"title":        firstTruthy(title, "站外题目"),
		"description":  HTML2MD(content),
		"inputFormat":  "",
		"outputFormat": "",
		"hint":         "",
		"samples":      samples,
		"source":       siteName(site),
		"origin":       site,
		"externalId":   "",
	}, nil
}

// fetchJisuankeProblem 对应 Node 版 fetchJisuankeProblem(raw, headers)：兼容新旧域名 /problem/Txxxx 与 /t/xxxx。
func fetchJisuankeProblem(raw string, headers map[string]string) (map[string]any, error) {
	var m []string
	if mm := jsProblemPathRe.FindStringSubmatch(raw); mm != nil {
		m = mm
	} else if mm := jsTRe.FindStringSubmatch(raw); mm != nil {
		m = mm
	} else if mm := jsBareRe.FindStringSubmatch(raw); mm != nil {
		m = mm
	}
	if m == nil {
		return nil, errors.New("请输入计蒜客题目链接，例如 https://www.jisuanke.com/problem/Txxxx")
	}
	id := strings.ToUpper(m[1])
	url := ""
	if jsLetterStartRe.MatchString(id) {
		url = "https://www.jisuanke.com/problem/" + encodeURIComponent(id)
	} else {
		url = "https://nanti.jisuanke.com/t/" + encodeURIComponent(id)
	}
	res, err := httpGet(url, headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if res.Status == 403 {
		return nil, errors.New("计蒜客返回 403：Cookie 无效或触发风控")
	}
	if res.Status == 404 {
		return nil, errors.New("计蒜客题目不存在（404）")
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, fmt.Errorf("计蒜客返回 HTTP %d", res.Status)
	}
	html := string(res.Body)
	data, perr := parseGeneric(html, "jisuanke")
	if perr != nil {
		title := extractTitle(html)
		if title == "" {
			return nil, perr
		}
		data = map[string]any{
			"title":        title,
			"description":  "",
			"inputFormat":  "",
			"outputFormat": "",
			"hint":         "",
			"samples":      []map[string]any{},
			"tests":        []map[string]any{},
			"timeLimit":    1000,
			"memoryLimit":  256,
			"codeLimitKB":  600,
			"stackLimitKB": 0,
			"source":       "计蒜客",
			"origin":       "jisuanke",
			"externalId":   "",
		}
	}
	dTitle := strings.TrimSpace(jsString(firstTruthy(data["title"], "")))
	if dTitle == "" || jsuankeNameRe.MatchString(dTitle) {
		dTitle = "计蒜客 " + id
	}
	data["title"] = dTitle
	data["source"] = "计蒜客"
	data["origin"] = "jisuanke"
	data["externalId"] = "JISUANKE:" + id
	data["officialId"] = id
	return data, nil
}
