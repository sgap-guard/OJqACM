// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
)

var (
	ncQuestionRe       = regexp.MustCompile("(?i)<div[^>]*class=\"[^\"]*subject-question[^\"]*\"[^>]*>([\\s\\S]*?)</div>")
	ncInputDescRe      = regexp.MustCompile("(?i)输入描述:\\s*</h2>\\s*<pre[^>]*>([\\s\\S]*?)</pre>")
	ncOutputDescRe     = regexp.MustCompile("(?i)输出描述:\\s*</h2>\\s*<pre[^>]*>([\\s\\S]*?)</pre>")
	ncClipboardRe      = regexp.MustCompile("(?i)<textarea[^>]*data-clipboard-text-id=\"(input|output)(\\d+)\"[^>]*>([\\s\\S]*?)</textarea>")
	ncTimeLimitRe      = regexp.MustCompile("(?i)时间限制：C/C\\+\\+/Rust/Pascal\\s*(\\d+)\\s*秒")
	ncMemoryLimitRe    = regexp.MustCompile("(?i)空间限制：C/C\\+\\+/Rust/Pascal\\s*(\\d+)\\s*M")
	ncContestPathRe    = regexp.MustCompile("/acm/contest/(\\d+)")
	ncTopicRe          = regexp.MustCompile("(?i)(?:[?&]topicId=|^topicId=)(\\d+)")
	ncContestBareRe    = regexp.MustCompile("(?i)^contest/(\\d+)$")
	ncCollectionPathRe = regexp.MustCompile("/acm/problem/collection/(\\d+)")
	ncCollectionBareRe = regexp.MustCompile("(?i)^collection/(\\d+)$")
	ncPracticeRe       = regexp.MustCompile("/practice/([A-Za-z0-9]+)")
	ncProblemPathRe    = regexp.MustCompile("(?:problem/)(\\d+)(?:[/?#]|$)")
	ncProblemBareRe    = regexp.MustCompile("(?i)\\b(NC)?(\\d{3,})\\b")

	ncCollectionRowRe   = regexp.MustCompile("(?i)<tr[^>]*data-problemId=[\"'](\\d+)[\"'][^>]*>([\\s\\S]*?)</tr>")
	ncCollectionNameRe  = regexp.MustCompile("(?i)<a[^>]*class=[\"'][^\"']*title[^\"']*[\"'][^>]*>([\\s\\S]*?)</a>")
	ncCollectionLabelRe = regexp.MustCompile("(?i)>\\s*(NC\\d+)\\s*<")
	ncCollectionTagRe   = regexp.MustCompile("(?i)<a[^>]*class=[\"'][^\"']*tag-label[^\"']*[\"'][^>]*>([\\s\\S]*?)</a>")
)

// parseWindowPageInfo 从牛客页面 HTML 中截取 window.pageInfo = {...} 的平衡括号 JSON。
func parseWindowPageInfo(html string) map[string]any {
	at := strings.Index(html, "window.pageInfo")
	if at < 0 {
		return map[string]any{}
	}
	rel := strings.Index(html[at:], "{")
	if rel < 0 {
		return map[string]any{}
	}
	begin := at + rel
	depth := 0
	inStr := false
	var quote byte
	escaped := false
	for i := begin; i < len(html); i++ {
		ch := html[i]
		if inStr {
			if escaped {
				escaped = false
			} else if ch == '\\' {
				escaped = true
			} else if ch == quote {
				inStr = false
			}
			continue
		}
		if ch == '"' || ch == '\'' {
			inStr = true
			quote = ch
			continue
		}
		if ch == '{' {
			depth++
		} else if ch == '}' {
			depth--
			if depth == 0 {
				var v any
				if err := json.Unmarshal([]byte(html[begin:i+1]), &v); err == nil {
					if m := asMap(v); m != nil {
						return m
					}
				}
				return map[string]any{}
			}
		}
	}
	return map[string]any{}
}

// parseNowcoderProblem 对应 Node 版 parseNowcoderProblem(html, extra)。
func parseNowcoderProblem(html string, extra map[string]any) (map[string]any, error) {
	if extra == nil {
		extra = map[string]any{}
	}
	q := ncQuestionRe.FindStringSubmatch(html)
	in := ncInputDescRe.FindStringSubmatch(html)
	out := ncOutputDescRe.FindStringSubmatch(html)
	description := ""
	if q != nil {
		description = HTML2MD(q[1])
	}
	if in != nil {
		description += "\n\n### 输入描述\n\n" + HTML2MD(in[1])
	}
	if out != nil {
		description += "\n\n### 输出描述\n\n" + HTML2MD(out[1])
	}
	if strings.TrimSpace(description) == "" {
		main := regexp.MustCompile(`(?i)<div[^>]*style="[^"]*top:-[^"]*"[^>]*>([\s\S]*?)<h5><b>输入描述:`).FindStringSubmatch(html)
		in2 := regexp.MustCompile(`(?i)<h5><b>输入描述:</b></h5>\s*<pre[^>]*>([\s\S]*?)</pre>`).FindStringSubmatch(html)
		out2 := regexp.MustCompile(`(?i)<h5><b>输出描述:</b></h5>\s*<pre[^>]*>([\s\S]*?)</pre>`).FindStringSubmatch(html)
		if main != nil && in2 != nil {
			description = HTML2MD(main[1])
			description += "\n\n### 输入描述\n\n" + HTML2MD(in2[1])
			if out2 != nil {
				description += "\n\n### 输出描述\n\n" + HTML2MD(out2[1])
			}
		}
	}
	if strings.TrimSpace(description) == "" {
		return nil, errors.New("未能解析牛客题目内容（可能需要 Cookie 或页面结构变化）")
	}
	samples := []map[string]any{}
	inputs := map[string]string{}
	outputs := map[string]string{}
	for _, m := range ncClipboardRe.FindAllStringSubmatch(html, -1) {
		if len(m) < 4 {
			continue
		}
		text := decodeEntities(anyTagRe.ReplaceAllString(m[3], ""))
		if m[1] == "input" {
			inputs[m[2]] = text
		} else {
			outputs[m[2]] = text
		}
	}
	keys := make([]string, 0, len(inputs))
	for k := range inputs {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		return jsNumber(keys[i]) < jsNumber(keys[j])
	})
	for _, k := range keys {
		if outText, ok := outputs[k]; ok {
			samples = append(samples, map[string]any{"input": inputs[k], "output": outText})
		}
	}
	if len(samples) == 0 {
		ins, outs := []string{}, []string{}
		re2 := regexp.MustCompile(`(?i)<textarea[^>]*data-type="(input|output)"[^>]*>([\s\S]*?)</textarea>`)
		for _, m := range re2.FindAllStringSubmatch(html, -1) {
			text := decodeEntities(anyTagRe.ReplaceAllString(m[2], ""))
			if m[1] == "input" {
				ins = append(ins, text)
			} else {
				outs = append(outs, text)
			}
		}
		n := len(ins)
		if len(outs) < n {
			n = len(outs)
		}
		for i := 0; i < n; i++ {
			samples = append(samples, map[string]any{"input": ins[i], "output": outs[i]})
		}
	}
	timeVal := 1.0
	if m := ncTimeLimitRe.FindStringSubmatch(html); m != nil {
		timeVal = numOr(m[1], 1)
	}
	memVal := 256.0
	if m := ncMemoryLimitRe.FindStringSubmatch(html); m != nil {
		memVal = numOr(m[1], 256)
	}
	score := numOr(extra["score"], 0)
	tests := []map[string]any{}
	if score > 0 && len(samples) > 0 {
		tests = append(tests, map[string]any{
			"input":  samples[0]["input"],
			"output": samples[0]["output"],
			"points": score,
		})
	}
	if len(samples) > 40 {
		samples = samples[:40]
	}
	return map[string]any{
		"title":        strings.TrimSpace(jsString(firstTruthy(extra["title"], extractTitle(html), "牛客题目"))),
		"description":  description,
		"inputFormat":  "",
		"outputFormat": "",
		"hint":         "",
		"samples":      samples,
		"tests":        tests,
		"difficulty":   "",
		"source":       "牛客",
		"origin":       "nowcoder",
		"externalId":   jsString(firstTruthy(extra["externalId"], "")),
		"timeLimit":    clampF(timeVal*1000, 100, 20000),
		"memoryLimit":  clampF(memVal, 16, 4096),
		"codeLimitKB":  600,
		"stackLimitKB": 0,
	}, nil
}

func fetchNowcoderProblem(problemId string, headers map[string]string) (map[string]any, error) {
	res, err := httpGet("https://ac.nowcoder.com/acm/problem/"+encodeURIComponent(problemId), headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if res.Status == 403 {
		return nil, errors.New("牛客返回 403：Cookie 无效或触发风控")
	}
	if res.Status == 404 {
		return nil, errors.New("牛客题目不存在（404）")
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, fmt.Errorf("牛客返回 HTTP %d", res.Status)
	}
	return parseNowcoderProblem(string(res.Body), map[string]any{"externalId": "NC" + problemId})
}

func fetchNowcoderPractice(problemId string, headers map[string]string) (map[string]any, error) {
	url := "https://www.nowcoder.com/practice/" + encodeURIComponent(problemId)
	res, err := httpGet(url, headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if res.Status == 403 {
		return nil, errors.New("牛客返回 403：Cookie 无效或触发风控")
	}
	if res.Status == 404 {
		return nil, errors.New("牛客题目不存在（404）")
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, fmt.Errorf("牛客返回 HTTP %d", res.Status)
	}
	data, err := parseNowcoderProblem(string(res.Body), map[string]any{"externalId": "NOWCODER:practice:" + problemId})
	if err != nil {
		return nil, err
	}
	data["officialId"] = problemId
	return data, nil
}

func fetchNowcoderTopicSet(raw string, headers map[string]string) (map[string]any, error) {
	m := ncTopicRe.FindStringSubmatch(raw)
	if m == nil {
		return nil, errors.New("请输入牛客题库链接，例如 https://www.nowcoder.com/exam/oj?topicId=383")
	}
	topicID := m[1]
	items := []map[string]any{}
	for page := 1; page <= 10; page++ {
		api := fmt.Sprintf("https://www.nowcoder.com/api/questiontraining/coding/getTopicQuestion?topicId=%s&page=%d&pageSize=50", topicID, page)
		res, err := httpGet(api, headers, defaultRedirects)
		if err != nil {
			return nil, err
		}
		if res.Status < 200 || res.Status >= 400 {
			return nil, fmt.Errorf("牛客题库列表返回 HTTP %d", res.Status)
		}
		var root map[string]any
		if err := json.Unmarshal(res.Body, &root); err != nil {
			return nil, errors.New("牛客题库列表返回非 JSON")
		}
		if int(numOr(root["code"], -1)) != 0 {
			return nil, errors.New("牛客题库列表读取失败：" + jsString(root["msg"]))
		}
		data := asMap(root["data"])
		items = append(items, asMapSlice(data["questions"])...)
		if len(items) >= 200 || page >= int(numOr(data["totalPage"], 1)) {
			break
		}
	}
	if len(items) == 0 {
		return nil, errors.New("牛客题库没有题目，或需要有效 Cookie")
	}
	if len(items) > 200 {
		items = items[:200]
	}
	problems := make([]map[string]any, 0, len(items))
	for _, item := range items {
		uuid := jsString(item["questionUUid"])
		var data map[string]any
		if uuid != "" {
			res, err := httpGet("https://www.nowcoder.com/practice/"+encodeURIComponent(uuid), headers, defaultRedirects)
			if err == nil && res.Status >= 200 && res.Status < 400 {
				if parsed, perr := parseNowcoderProblem(string(res.Body), map[string]any{}); perr == nil {
					data = parsed
				}
			}
		}
		if data == nil {
			data = map[string]any{
				"description": "从牛客题库导入；题面解析失败，可能需要 Cookie 或页面结构已变化。",
				"inputFormat": "", "outputFormat": "", "hint": "",
				"samples": []any{}, "tests": []any{},
				"timeLimit": 1000, "memoryLimit": 256, "codeLimitKB": 600, "stackLimitKB": 0,
			}
		}
		data["title"] = jsString(firstTruthy(item["questionTitle"], "牛客题"))
		data["source"] = "牛客"
		data["origin"] = "nowcoder"
		data["externalId"] = "NOWCODER:topic:" + topicID + ":" + jsString(firstTruthy(item["questionNo"], uuid))
		data["officialId"] = jsString(firstTruthy(item["questionNo"], uuid))
		tags := []any{"牛客"}
		if arr, ok := item["tags"].([]any); ok {
			tags = append(tags, arr...)
		}
		data["tags"] = tags
		problems = append(problems, data)
	}
	return map[string]any{
		"site": "nowcoder", "sourceUrl": raw, "setId": topicID, "title": "牛客基础题库 " + topicID,
		"description": "从牛客基础题库导入：" + raw, "mode": "free", "scoring": "acm",
		"start": "", "end": "", "totalScore": 0, "problemCount": len(problems), "problems": problems,
	}, nil
}

func fetchNowcoderSet(raw string, headers map[string]string) (map[string]any, error) {
	if m := ncTopicRe.FindStringSubmatch(raw); m != nil {
		return fetchNowcoderTopicSet(raw, headers)
	}
	m := ncContestPathRe.FindStringSubmatch(raw)
	if m == nil {
		m = ncContestBareRe.FindStringSubmatch(raw)
	}
	if m == nil {
		return nil, errors.New("请输入牛客比赛链接，例如 https://ac.nowcoder.com/acm/contest/xxxxx")
	}
	contestId := m[1]
	pageURL := "https://ac.nowcoder.com/acm/contest/" + contestId
	pageRes, err := httpGet(pageURL, headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if pageRes.Status < 200 || pageRes.Status >= 400 {
		return nil, fmt.Errorf("牛客比赛返回 HTTP %d", pageRes.Status)
	}
	pageHTML := string(pageRes.Body)
	info := parseWindowPageInfo(pageHTML)
	title := jsString(firstTruthy(info["competitionName_var"], info["name"], extractTitle(pageHTML), "牛客比赛 "+contestId))
	start := ""
	end := ""
	if truthy(info["startTime"]) {
		n := jsNumber(info["startTime"])
		if math.IsNaN(n) {
			return nil, errors.New("Invalid time value")
		}
		start = formatISOMillis(n)
	}
	if truthy(info["endTime"]) {
		n := jsNumber(info["endTime"])
		if math.IsNaN(n) {
			return nil, errors.New("Invalid time value")
		}
		end = formatISOMillis(n)
	}
	api := "https://ac.nowcoder.com/acm/contest/problem-list?id=" + encodeURIComponent(contestId) + "&page=1&pageSize=100"
	listRes, err := httpGet(api, headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if listRes.Status < 200 || listRes.Status >= 400 {
		return nil, fmt.Errorf("牛客题目列表返回 HTTP %d", listRes.Status)
	}
	var listAny any
	if err := json.Unmarshal(listRes.Body, &listAny); err != nil {
		return nil, errors.New("牛客题目列表返回非 JSON")
	}
	listJson := asMap(listAny)
	if listJson == nil {
		listJson = map[string]any{}
	}
	codeOK := false
	switch c := listJson["code"].(type) {
	case float64:
		codeOK = c == 0
	case int:
		codeOK = c == 0
	case int64:
		codeOK = c == 0
	}
	if !codeOK {
		return nil, errors.New("牛客题目列表读取失败：" + jsString(firstTruthy(listJson["msg"], "未知错误")))
	}
	items := []any{}
	if dataMap := asMap(listJson["data"]); dataMap != nil {
		if arr, ok := isArray(dataMap["data"]); ok {
			items = arr
		}
	}
	if len(items) > 200 {
		items = items[:200]
	}
	if len(items) == 0 {
		return nil, errors.New("牛客比赛没有公开题目（可能未报名、未开始或需要登录）")
	}
	problems, err := mapLimit(items, 4, func(item any, _ int) (map[string]any, error) {
		im := asMap(item)
		pid := ""
		if im != nil {
			pid = jsString(firstTruthy(im["problemId"], ""))
		}
		if pid == "" {
			return nil, errors.New("牛客题目列表缺少题目 ID")
		}
		pr, err := httpGet("https://ac.nowcoder.com/acm/problem/"+encodeURIComponent(pid), headers, defaultRedirects)
		if err != nil {
			return nil, err
		}
		if pr.Status < 200 || pr.Status >= 400 {
			return nil, fmt.Errorf("牛客题目 %s 返回 HTTP %d", pid, pr.Status)
		}
		sel := any(nil)
		titleVal := any(nil)
		indexVal := any(nil)
		if im != nil {
			sel = firstTruthy(im["score"], im["totalScore"])
			titleVal = im["title"]
			indexVal = firstTruthy(im["index"], pid)
		} else {
			sel = pid
		}
		score := jsNumber(sel)
		if !isTruthyNum(score) {
			score = 0
		}
		return parseNowcoderProblem(string(pr.Body), map[string]any{
			"title":      titleVal,
			"score":      score,
			"externalId": "NOWCODER:" + contestId + ":" + jsString(indexVal),
		})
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
	mode := "free"
	scoring := "acm"
	if start != "" && end != "" {
		mode = "exam"
		if totalScore > 0 {
			scoring = "points"
		}
	}
	return map[string]any{
		"site":         "nowcoder",
		"sourceUrl":    pageURL,
		"setId":        contestId,
		"title":        title,
		"description":  jsString(firstTruthy(info["description"], "")),
		"mode":         mode,
		"scoring":      scoring,
		"start":        start,
		"end":          end,
		"totalScore":   totalScore,
		"problemCount": len(problems),
		"problems":     problems,
	}, nil
}

// parseNowcoderCollection 对应 Node 版 parseNowcoderCollection(html, collectionId)。
func parseNowcoderCollection(html, collectionId string) (map[string]any, error) {
	title := ""
	if m := titleTagRe.FindStringSubmatch(html); m != nil {
		strip := strings.TrimSpace(stripTags(m[1]))
		title = strings.TrimSpace(titleSuffixRe.ReplaceAllString(strip, ""))
	}
	if title == "" {
		title = "牛客题单 " + collectionId
	}
	items := []map[string]any{}
	seen := map[string]bool{}
	for _, row := range ncCollectionRowRe.FindAllStringSubmatch(html, -1) {
		if len(row) < 3 {
			continue
		}
		id := row[1]
		if seen[id] {
			continue
		}
		block := row[2]
		nameMatch := ncCollectionNameRe.FindStringSubmatch(block)
		labelMatch := ncCollectionLabelRe.FindStringSubmatch(block)
		tags := []string{}
		for _, tm := range ncCollectionTagRe.FindAllStringSubmatch(block, -1) {
			if len(tm) < 2 {
				continue
			}
			t := strings.TrimSpace(stripTags(tm[1]))
			if t != "" {
				dup := false
				for _, existing := range tags {
					if existing == t {
						dup = true
						break
					}
				}
				if !dup {
					tags = append(tags, t)
				}
			}
		}
		name := ""
		if nameMatch != nil {
			name = strings.TrimSpace(stripTags(nameMatch[1]))
		}
		if name == "" {
			continue
		}
		seen[id] = true
		label := "NC" + id
		if labelMatch != nil {
			label = labelMatch[1]
		}
		if len(tags) > 8 {
			tags = tags[:8]
		}
		items = append(items, map[string]any{
			"id":    id,
			"label": label,
			"title": name,
			"tags":  tags,
		})
	}
	if len(items) == 0 {
		return nil, errors.New("未能从牛客题单页解析出题目（可能需要 Cookie，或页面结构已变化）")
	}
	return map[string]any{
		"collection": map[string]any{
			"id":     collectionId,
			"title":  title,
			"source": "牛客",
			"origin": "nowcoder",
			"url":    "https://ac.nowcoder.com/acm/problem/collection/" + collectionId,
			"items":  items,
		},
	}, nil
}

func fetchNowcoderCollection(collectionId string, headers map[string]string) (map[string]any, error) {
	url := "https://ac.nowcoder.com/acm/problem/collection/" + encodeURIComponent(collectionId)
	res, err := httpGet(url, headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if res.Status == 403 {
		return nil, errors.New("牛客题单返回 403：Cookie 无效或触发风控，请重新获取 Cookie")
	}
	if res.Status == 404 {
		return nil, errors.New("牛客题单不存在（404）")
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, fmt.Errorf("牛客题单返回 HTTP %d", res.Status)
	}
	return parseNowcoderCollection(string(res.Body), collectionId)
}
