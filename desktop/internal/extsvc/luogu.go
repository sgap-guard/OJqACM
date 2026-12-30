// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"
)

var (
	luoguNextDataRe = regexp.MustCompile("(?i)<script id=\"__NEXT_DATA__\" type=\"application/json\">([\\s\\S]*?)</script>")
	luoguLentilleRe = regexp.MustCompile("(?i)<script id=\"lentille-context\"[^>]*>([\\s\\S]*?)</script>")
	luoguProblemPathRe = regexp.MustCompile("/problem/([A-Za-z0-9_]+)")
	luoguBareIDRe      = regexp.MustCompile("^[A-Za-z][A-Za-z0-9_]*\\d[A-Za-z0-9_]*$")
	luoguSetRe         = regexp.MustCompile("(training|contest)/(\\d+)")
)

func formatISOMillis(ms float64) string {
	t := time.UnixMilli(int64(math.Trunc(ms))).UTC()
	return t.Format("2006-01-02T15:04:05.000Z")
}

func parseLuoguSamples(raw any, limit int) []map[string]any {
	out := []map[string]any{}
	if arr, ok := isArray(raw); ok {
		for _, item := range arr {
			if sub, isArr := isArray(item); isArr {
				in := ""
				outv := ""
				if len(sub) > 0 && sub[0] != nil {
					in = jsString(sub[0])
				}
				if len(sub) > 1 && sub[1] != nil {
					outv = jsString(sub[1])
				}
				out = append(out, map[string]any{"input": in, "output": outv})
			} else {
				m := asMap(item)
				in := ""
				outv := ""
				if m != nil {
					in = jsString(firstTruthy(m["input"], ""))
					outv = jsString(firstTruthy(m["output"], ""))
				}
				out = append(out, map[string]any{"input": in, "output": outv})
			}
			if limit > 0 && len(out) >= limit {
				break
			}
		}
	}
	return out
}

// parseLuogu 对应 Node 版旧版 __NEXT_DATA__ 解析（保留用于兼容与单测）。
func parseLuogu(html, id string) (map[string]any, error) {
	m := luoguNextDataRe.FindStringSubmatch(html)
	if m == nil {
		return nil, errors.New("未能解析洛谷页面数据（可能触发了风控，请更新 Cookie 后重试）")
	}
	var jsonv any
	if err := json.Unmarshal([]byte(m[1]), &jsonv); err != nil {
		return nil, errors.New("洛谷页面 JSON 解析失败")
	}
	root := asMap(jsonv)
	var pp map[string]any
	if root != nil {
		pp = asMap(asMap(root["props"])["pageProps"])
	}
	var p map[string]any
	if pp != nil {
		p = asMap(pp["problem"])
		if p == nil {
			p = asMap(asMap(pp["data"])["problem"])
		}
	}
	if p == nil {
		return nil, errors.New("洛谷页面中没有找到题目数据（可能需要登录 Cookie）")
	}
	samples := parseLuoguSamples(p["samples"], 0)
	descriptionParts := []string{}
	if truthy(p["background"]) {
		if s := HTML2MD(jsString(p["background"])); s != "" {
			descriptionParts = append(descriptionParts, s)
		}
	}
	if truthy(p["description"]) {
		if s := HTML2MD(jsString(p["description"])); s != "" {
			descriptionParts = append(descriptionParts, s)
		}
	}
	diffText := ""
	switch {
	case numEquals(p["difficulty"], 1):
		diffText = "入门"
	case numEquals(p["difficulty"], 2):
		diffText = "普及-"
	case numEquals(p["difficulty"], 3):
		diffText = "普及/提高-"
	case numEquals(p["difficulty"], 4):
		diffText = "普及+/提高"
	case numEquals(p["difficulty"], 5):
		diffText = "提高+/省选-"
	case numEquals(p["difficulty"], 6):
		diffText = "省选/NOI-"
	case numEquals(p["difficulty"], 7):
		diffText = "NOI/NOI+/CTSC"
	}
	return map[string]any{
		"title":        firstTruthy(p["title"], "P"+id),
		"description":  strings.Join(descriptionParts, "\n\n"),
		"inputFormat":  HTML2MD(jsString(firstTruthy(p["inputFormat"], ""))),
		"outputFormat": HTML2MD(jsString(firstTruthy(p["outputFormat"], ""))),
		"hint":         HTML2MD(jsString(firstTruthy(p["hint"], ""))),
		"samples":      samples,
		"difficulty":   diffText,
		"source":       "洛谷",
		"origin":       "luogu",
		"externalId":   "P" + id,
	}, nil
}

func parseLentillePage(html string) (any, error) {
	m := luoguLentilleRe.FindStringSubmatch(html)
	if m == nil {
		return nil, errors.New("未能解析洛谷页面数据（可能触发风控，请更新 Cookie 后重试）")
	}
	var v any
	if err := json.Unmarshal([]byte(m[1]), &v); err != nil {
		return nil, errors.New("洛谷页面 JSON 解析失败")
	}
	return v, nil
}

// parseLuoguProblemData 对应 Node 版 parseLuoguProblemData(p, extra)。
func parseLuoguProblemData(p map[string]any, extra map[string]any) map[string]any {
	if extra == nil {
		extra = map[string]any{}
	}
	if p == nil {
		p = map[string]any{}
	}
	c := asMap(p["contenu"])
	if c == nil {
		c = map[string]any{}
	}
	parts := []string{}
	if truthy(c["background"]) {
		if s := HTML2MD(jsString(c["background"])); s != "" {
			parts = append(parts, s)
		}
	}
	if truthy(c["description"]) {
		if s := HTML2MD(jsString(c["description"])); s != "" {
			parts = append(parts, s)
		}
	}
	if len(parts) == 0 && truthy(p["content"]) {
		parts = append(parts, jsString(p["content"]))
	}
	description := strings.Join(parts, "\n\n")
	if truthy(c["inputFormat"]) {
		description += "\n\n### 输入格式\n\n" + HTML2MD(jsString(c["inputFormat"]))
	}
	if truthy(c["outputFormat"]) {
		description += "\n\n### 输出格式\n\n" + HTML2MD(jsString(c["outputFormat"]))
	}
	samples := parseLuoguSamples(p["samples"], 40)
	score := firstTruthyNum(jsNumber(extra["score"]), jsNumber(p["fullScore"]), 0)
	limits := asMap(p["limits"])
	if limits == nil {
		limits = map[string]any{}
	}
	timeF := math.NaN()
	if arr, isArr := isArray(limits["time"]); isArr {
		if len(arr) > 0 && arr[0] != nil {
			timeF = jsNumber(arr[0])
		}
	} else {
		timeF = numOr(limits["time"], 1000)
	}
	memF := math.NaN()
	if arr, isArr := isArray(limits["memory"]); isArr {
		if len(arr) > 0 && arr[0] != nil {
			memF = jsNumber(arr[0])
		}
	} else {
		memF = numOr(limits["memory"], 262144)
	}
	tests := []map[string]any{}
	if score > 0 && len(samples) > 0 {
		tests = append(tests, map[string]any{
			"input":  samples[0]["input"],
			"output": samples[0]["output"],
			"points": score,
		})
	}
	pidStr := jsString(firstTruthy(p["pid"], ""))
	externalID := jsString(firstTruthy(extra["externalId"], pidStr))
	officialID := jsString(firstTruthy(extra["officialId"], pidStr))
	return map[string]any{
		"title":        strings.TrimSpace(jsString(firstTruthy(p["name"], p["pid"], extra["title"], "洛谷题目"))),
		"description":  description,
		"inputFormat":  "",
		"outputFormat": "",
		"hint":         "",
		"samples":      samples,
		"tests":        tests,
		"difficulty":   "",
		"source":       "洛谷",
		"origin":       "luogu",
		"externalId":   externalID,
		"officialId":   officialID,
		"timeLimit":    clampRoundAny(timeF, 100, 20000),
		"memoryLimit":  clampRoundAny(memF/1024, 16, 4096),
		"codeLimitKB":  600,
		"stackLimitKB": 0,
	}
}

func fetchLuoguProblem(raw string, headers map[string]string, jar *cookieJar) (map[string]any, error) {
	// 洛谷官方题号不只有 P：还有 B、CF、AT、SP、UVA 等前缀；
	// 既接受完整链接，也接受直接输入官方题号（如 B2001、CF1A）。
	pid := ""
	if m := luoguProblemPathRe.FindStringSubmatch(raw); m != nil {
		pid = m[1]
	} else {
		bare := strings.TrimSpace(raw)
		if luoguBareIDRe.MatchString(bare) {
			pid = bare
		}
	}
	if pid == "" {
		return nil, errors.New("请输入洛谷题目链接或官方题号，例如 https://www.luogu.com.cn/problem/Pxxxx 或 Bxxxx")
	}
	res, err := httpGetJar("https://www.luogu.com.cn/problem/"+encodeURIComponent(pid), headers, jar)
	if err != nil {
		return nil, err
	}
	if res.Status == 403 {
		return nil, errors.New("洛谷返回 403：触发风控，请更新洛谷 Cookie 后重试")
	}
	if res.Status == 404 {
		return nil, errors.New("洛谷题目不存在（404）")
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, fmt.Errorf("洛谷返回 HTTP %d", res.Status)
	}
	ctxVal, err := parseLentillePage(string(res.Body))
	if err != nil {
		return nil, err
	}
	root := asMap(ctxVal)
	var p map[string]any
	if root != nil {
		p = asMap(asMap(root["data"])["problem"])
	}
	if p == nil {
		return nil, errors.New("洛谷页面没有题目数据（可能需要登录 Cookie）")
	}
	return parseLuoguProblemData(p, map[string]any{"externalId": pid, "officialId": pid}), nil
}

func fetchLuoguSet(raw string, headers map[string]string) (map[string]any, error) {
	m := luoguSetRe.FindStringSubmatch(raw)
	if m == nil {
		return nil, errors.New("请输入洛谷训练题单或比赛链接，例如 https://www.luogu.com.cn/training/xxxxx 或 https://www.luogu.com.cn/contest/xxxxx")
	}
	kind := m[1]
	id := m[2]
	jar := newCookieJar()
	pageURL := "https://www.luogu.com.cn/" + kind + "/" + id
	res, err := httpGetJar(pageURL, headers, jar)
	if err != nil {
		return nil, err
	}
	if res.Status == 403 {
		return nil, errors.New("洛谷返回 403：触发风控，请更新洛谷 Cookie 后重试")
	}
	if res.Status == 404 {
		return nil, errors.New("洛谷题单/比赛不存在（404）")
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, fmt.Errorf("洛谷返回 HTTP %d", res.Status)
	}
	ctxVal, err := parseLentillePage(string(res.Body))
	if err != nil {
		return nil, err
	}
	data := asMap(asMap(ctxVal)["data"])
	if data == nil {
		data = map[string]any{}
	}
	title := ""
	description := ""
	items := []any{}
	mode := "free"
	start := ""
	end := ""
	if kind == "training" {
		t := asMap(data["training"])
		if t == nil {
			t = map[string]any{}
		}
		title = jsString(firstTruthy(t["name"], "洛谷题单"))
		description = jsString(firstTruthy(t["description"], ""))
		if arr, ok := isArray(t["problems"]); ok {
			items = arr
		}
	} else {
		c := asMap(data["contest"])
		if c == nil {
			c = map[string]any{}
		}
		title = jsString(firstTruthy(c["name"], "洛谷比赛"))
		description = jsString(firstTruthy(c["description"], ""))
		mode = "exam"
		if truthy(c["startTime"]) {
			n := jsNumber(c["startTime"])
			if math.IsNaN(n) {
				return nil, errors.New("Invalid time value")
			}
			start = formatISOMillis(n * 1000)
		}
		if truthy(c["endTime"]) {
			n := jsNumber(c["endTime"])
			if math.IsNaN(n) {
				return nil, errors.New("Invalid time value")
			}
			end = formatISOMillis(n * 1000)
		}
		if arr, ok := isArray(c["problems"]); ok {
			items = arr
		}
		if len(items) == 0 {
			return nil, errors.New("洛谷比赛页面没有公开题目列表（可能比赛未开始、未登录或主办方未公开题目）；训练题单可直接导入")
		}
	}
	if len(items) == 0 {
		return nil, errors.New("洛谷题单没有可导入的题目")
	}
	if len(items) > 200 {
		return nil, errors.New("题单超过 200 题，当前版本不支持一次导入")
	}
	problems, err := mapLimit(items, 4, func(item any, _ int) (map[string]any, error) {
		im := asMap(item)
		pid := ""
		if im != nil {
			pid = jsString(firstTruthy(im["pid"], im["problemId"], ""))
		}
		if pid == "" {
			return nil, errors.New("洛谷题单中有题目缺少题号")
		}
		pr, err := httpGetJar("https://www.luogu.com.cn/problem/"+encodeURIComponent(pid), headers, jar)
		if err != nil {
			return nil, err
		}
		if pr.Status < 200 || pr.Status >= 400 {
			return nil, fmt.Errorf("洛谷题目 %s 返回 HTTP %d", pid, pr.Status)
		}
		pctxVal, err := parseLentillePage(string(pr.Body))
		if err != nil {
			return nil, err
		}
		var p map[string]any
		if proot := asMap(pctxVal); proot != nil {
			p = asMap(asMap(proot["data"])["problem"])
		}
		if p == nil {
			return nil, fmt.Errorf("洛谷题目 %s 缺少题面数据", pid)
		}
		itemName := any(nil)
		score := 0.0
		if im != nil {
			itemName = im["name"]
			score = firstTruthyNum(jsNumber(im["fullScore"]), jsNumber(p["fullScore"]), 0)
		} else {
			score = firstTruthyNum(jsNumber(p["fullScore"]), 0)
		}
		return parseLuoguProblemData(p, map[string]any{
			"score":      score,
			"externalId": "LUOGU:" + kind + ":" + id + ":" + pid,
			"officialId": pid,
			"title":      itemName,
		}), nil
	})
	if err != nil {
		return nil, err
	}
	totalScore := 0.0
	for _, p := range problems {
		if tests := asMapSlice(p["tests"]); len(tests) > 0 {
			totalScore += jsNumber(tests[0]["points"])
		}
	}
	scoring := "acm"
	if mode == "exam" && totalScore > 0 {
		scoring = "points"
	}
	return map[string]any{
		"site":         "luogu",
		"sourceUrl":    pageURL,
		"setId":        id,
		"title":        title,
		"description":  description,
		"mode":         mode,
		"scoring":      scoring,
		"start":        start,
		"end":          end,
		"totalScore":   totalScore,
		"problemCount": len(problems),
		"problems":     problems,
	}, nil
}
