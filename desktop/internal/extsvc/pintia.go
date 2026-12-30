// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"regexp"
	"strings"
	"time"
)

var (
	ptaProblemURLRe = regexp.MustCompile("problem-sets/(\\d+)/(?:exam-)?problems/(\\d+)")
	ptaListPageRe1  = regexp.MustCompile("(?i)problem-sets/\\d+/exams?/?")
	ptaListPageRe2  = regexp.MustCompile("(?i)problem-sets/\\d+/exam/problems(?:$|[?#])")
	ptaSetURLRe     = regexp.MustCompile("problem-sets/(\\d+)")

	ptaInFenceRe  = regexp.MustCompile("(?i)\x60\x60\x60(?:in|input)\\s*\\n([\\s\\S]*?)\\x60\x60\x60")
	ptaOutFenceRe = regexp.MustCompile("(?i)\x60\x60\x60(?:out|output)\\s*\\n([\\s\\S]*?)\\x60\x60\x60")

	ptaBrEntityRe    = regexp.MustCompile("(?i)&lt;/?br\\s*/?&gt;")
	ptaCloseBrRe     = regexp.MustCompile("(?i)</br>")
	ptaSampleHeadRe  = regexp.MustCompile("(?i)^#{1,6}\\s*(?:输入|输出)?\\s*样例(?:\\s*\\d+)?[：:]?\\s*$")
	ptaMdHeadingRe   = regexp.MustCompile("^#{1,6}\\s+")
)

func extractPtaContentSamples(content string) []map[string]any {
	inputs := []string{}
	outputs := []string{}
	for _, m := range ptaInFenceRe.FindAllStringSubmatch(content, -1) {
		if len(m) < 2 {
			continue
		}
		v := strings.ReplaceAll(m[1], "\r\n", "\n")
		v = strings.TrimSuffix(v, "\n")
		inputs = append(inputs, v)
	}
	for _, m := range ptaOutFenceRe.FindAllStringSubmatch(content, -1) {
		if len(m) < 2 {
			continue
		}
		v := strings.ReplaceAll(m[1], "\r\n", "\n")
		v = strings.TrimSuffix(v, "\n")
		outputs = append(outputs, v)
	}
	out := []map[string]any{}
	n := len(inputs)
	if len(outputs) < n {
		n = len(outputs)
	}
	for i := 0; i < n; i++ {
		out = append(out, map[string]any{"input": inputs[i], "output": outputs[i]})
	}
	return out
}

// CleanPTADescription 对应 Node 版 cleanPtaDescription(md)。
func CleanPTADescription(md string) string {
	text := strings.ReplaceAll(md, "\r\n", "\n")
	text = ptaBrEntityRe.ReplaceAllString(text, "\n")
	text = brTagRe.ReplaceAllString(text, "\n")
	text = ptaCloseBrRe.ReplaceAllString(text, "\n")
	out := make([]string, 0, 64)
	skipSample := false
	for _, line := range strings.Split(text, "\n") {
		t := strings.TrimSpace(line)
		if ptaSampleHeadRe.MatchString(t) {
			skipSample = true
			continue
		}
		if skipSample {
			if ptaMdHeadingRe.MatchString(t) {
				skipSample = false
			} else {
				continue
			}
		}
		out = append(out, line)
	}
	text = strings.Join(out, "\n")
	text = trailingSpacesNLRe.ReplaceAllString(text, "\n")
	text = multiNLRe.ReplaceAllString(text, "\n\n")
	return strings.TrimSpace(text)
}

// parsePintiaProblem 对应 Node 版 parsePintiaProblem(json, setId, problemId, extra)。
func parsePintiaProblem(jsonVal any, setId, problemId string, extra map[string]any) (map[string]any, error) {
	if extra == nil {
		extra = map[string]any{}
	}
	root := asMap(jsonVal)
	var p map[string]any
	if root != nil {
		p = asMap(root["problemSetProblem"])
	}
	if p == nil {
		return nil, errors.New("PTA 返回中没有题目数据（可能需要登录 Cookie，或题目已下架）")
	}
	pc := asMap(asMap(p["problemConfig"])["programmingProblemConfig"])
	if pc == nil {
		pc = map[string]any{}
	}
	rawSamples := []any{}
	if arr, ok := isArray(pc["exampleTestDatas"]); ok {
		rawSamples = arr
	}
	// PTA 的 content 有时是出题模板占位，description 才是实际题面；优先取 description。
	content := jsString(firstTruthy(p["description"], p["content"], ""))
	if strings.TrimSpace(content) == "" {
		return nil, errors.New("PTA 题目内容为空（可能需要登录 Cookie，或该题不是编程题）")
	}
	seen := map[string]bool{}
	samples := []map[string]any{}
	sampleSource := []map[string]any{}
	if len(rawSamples) > 0 {
		for _, s := range rawSamples {
			sm := asMap(s)
			inVal := any(nil)
			outVal := any(nil)
			if sm != nil {
				inVal = sm["input"]
				outVal = sm["output"]
			}
			sampleSource = append(sampleSource, map[string]any{
				"input":  strings.ReplaceAll(jsString(inVal), "\r\n", "\n"),
				"output": strings.ReplaceAll(jsString(outVal), "\r\n", "\n"),
			})
		}
	} else {
		sampleSource = extractPtaContentSamples(content)
	}
	for _, s := range sampleSource {
		input := jsString(s["input"])
		output := jsString(s["output"])
		key := input + "\x00" + output
		if seen[key] {
			continue
		}
		seen[key] = true
		if strings.TrimSpace(input) != "" || strings.TrimSpace(output) != "" {
			samples = append(samples, map[string]any{"input": input, "output": output})
		}
	}
	label := strings.TrimSpace(jsString(firstTruthy(extra["label"], p["label"], "")))
	score := 0.0
	if n := jsNumber(extra["score"]); isTruthyNum(n) {
		score = n
	} else if n2 := jsNumber(p["score"]); isTruthyNum(n2) {
		score = n2
	}
	tests := []map[string]any{}
	if score > 0 && len(samples) > 0 {
		tests = append(tests, map[string]any{
			"input":  samples[0]["input"],
			"output": samples[0]["output"],
			"points": score,
		})
	}
	memKB := numOr(pc["memoryLimit"], 0)
	title := strings.TrimSpace(jsString(firstTruthy(p["title"], label, "PTA "+problemId)))
	desc := CleanPTADescription(content)
	if desc == "" {
		desc = content
	}
	externalID := ""
	if truthy(extra["externalId"]) {
		externalID = jsString(extra["externalId"])
	} else if label != "" {
		externalID = label
	} else {
		externalID = problemId
	}
	var memoryLimit any
	if memKB != 0 {
		memoryLimit = clampRoundAny(memKB/1024, 16, 4096)
	} else {
		memoryLimit = clampRoundAny(256, 16, 4096)
	}
	sampleOut := samples
	if len(sampleOut) > 40 {
		sampleOut = sampleOut[:40]
	}
	return map[string]any{
		"title":         title,
		"description":   desc,
		"inputFormat":   "",
		"outputFormat":  "",
		"hint":          "",
		"samples":       sampleOut,
		"tests":         tests,
		"difficulty":    "",
		"source":        "拼题A PTA",
		"origin":        "pintia",
		"externalId":    externalID,
		"timeLimit":     clampRoundAny(numOr(pc["timeLimit"], 1000), 100, 20000),
		"memoryLimit":   memoryLimit,
		"codeLimitKB":   clampRoundAny(numOr(pc["codeSizeLimit"], 600), 1, 1024),
		"stackLimitKB":  clampRoundAny(numOr(pc["stackSizeLimit"], 0), 0, 65536),
		"ptaSetId":      setId,
		"ptaProblemId":  problemId,
		"ptaScore":      score,
	}, nil
}

// retryDelayMs 解析 Retry-After，并给 PTA 限流留出比服务端要求略长的等待时间。
func retryDelayMs(res *httpResponse, attempt int) time.Duration {
	if res != nil {
		raw := res.Header.Get("Retry-After")
		if raw != "" {
			text := strings.TrimSpace(raw)
			sec := jsNumber(text)
			if !math.IsNaN(sec) && !math.IsInf(sec, 0) && sec >= 0 {
				ms := clampF(math.Round(sec*1000)+300, 700, 20000)
				return time.Duration(ms) * time.Millisecond
			}
			if t, err := http.ParseTime(text); err == nil {
				ms := clampF(float64(t.UnixMilli()-time.Now().UnixMilli())+300, 700, 20000)
				return time.Duration(ms) * time.Millisecond
			}
		}
	}
	// 1s、2s、4s 指数退避，避免连续导入时把 PTA 的短时限流拖成长时间封禁。
	ms := math.Min(10000, 1000*math.Pow(2, float64(attempt)))
	return time.Duration(ms) * time.Millisecond
}

func ptaRequest(url string, headers map[string]string) (*httpResponse, error) {
	var res *httpResponse
	for attempt := 0; attempt < 4; attempt++ {
		h := cloneHeaders(headers)
		h["Accept"] = "application/json"
		r, err := httpGet(url, h, defaultRedirects)
		if err != nil {
			return nil, err
		}
		res = r
		if res.Status != 429 && res.Status != 503 {
			break
		}
		if attempt >= 3 {
			break
		}
		sleepDur(retryDelayMs(res, attempt))
	}
	// 公开题集不需要 Cookie；保存的旧 Cookie 可能触发 PTA 风控（412）或失效（401/403）。
	if res != nil && (res.Status == 401 || res.Status == 403 || res.Status == 412) && headers["Cookie"] != "" {
		retryHeaders := cloneHeaders(headers)
		delete(retryHeaders, "Cookie")
		retryHeaders["Accept"] = "application/json"
		retry, err := httpGet(url, retryHeaders, defaultRedirects)
		if err != nil {
			return nil, err
		}
		if retry.Status >= 200 && retry.Status < 300 {
			res = retry
		}
	}
	return res, nil
}

func ptaResponseError(res *httpResponse, what string) error {
	if res == nil {
		return errors.New("PTA 请求失败")
	}
	switch res.Status {
	case 401:
		return errors.New("PTA 返回 401：" + what + "需要登录，请在设置中保存有效的 PTA Cookie 后重试")
	case 403:
		return errors.New("PTA 返回 403：" + what + "无权限或 Cookie 无效，请更新 PTA Cookie 后重试")
	case 412:
		return errors.New("PTA 返回 412：请求被风控拦截；请稍后重试，或在设置中更新 PTA Cookie")
	case 429:
		return errors.New("PTA 返回 429：请求过于频繁，已自动重试仍未通过限流；请等待 1~2 分钟后重试，避免连续导入同一题单")
	case 503:
		return errors.New("PTA 返回 503：服务暂时不可用，已自动重试；请稍后再试")
	case 404, 406:
		return fmt.Errorf("PTA %s不存在（HTTP %d）", what, res.Status)
	}
	if res.Status < 200 || res.Status >= 300 {
		return fmt.Errorf("PTA 返回 HTTP %d", res.Status)
	}
	return nil
}

func parsePTAJSON(res *httpResponse, what string) (any, error) {
	var v any
	if err := json.Unmarshal(res.Body, &v); err != nil {
		return nil, errors.New("PTA " + what + "返回内容不是有效 JSON（可能需要登录 Cookie）")
	}
	return v, nil
}

func fetchPintia(raw string, headers map[string]string) (map[string]any, error) {
	m := ptaProblemURLRe.FindStringSubmatch(raw)
	if m == nil {
		if ptaListPageRe1.MatchString(raw) || ptaListPageRe2.MatchString(raw) {
			return nil, errors.New("这是 PTA 题单/题目列表页面，请打开具体题目后复制形如 /problem-sets/<题集>/problems/<题目> 的链接")
		}
		return nil, errors.New("请输入完整的 PTA 题目链接，例如 https://pintia.cn/problem-sets/994805046380707840/problems/994805147132084224")
	}
	setId := m[1]
	problemId := m[2]
	api := "https://pintia.cn/api/problem-sets/" + encodeURIComponent(setId) +
		"/exam-problems/" + encodeURIComponent(problemId)
	res, err := ptaRequest(api, headers)
	if err != nil {
		return nil, err
	}
	if perr := ptaResponseError(res, "题目"); perr != nil {
		return nil, perr
	}
	jsonv, err := parsePTAJSON(res, "题目")
	if err != nil {
		return nil, err
	}
	return parsePintiaProblem(jsonv, setId, problemId, nil)
}

func fetchPintiaSet(raw string, headers map[string]string) (map[string]any, error) {
	m := ptaSetURLRe.FindStringSubmatch(raw)
	if m == nil {
		return nil, errors.New("请输入完整的 PTA 题单/考试链接，例如 https://pintia.cn/problem-sets/<题集>/exam/overview")
	}
	setId := m[1]
	base := "https://pintia.cn/api/problem-sets/" + encodeURIComponent(setId)
	examRes, err := ptaRequest(base+"/exams", headers)
	if err != nil {
		return nil, err
	}
	if examErr := ptaResponseError(examRes, "题单/考试"); examErr != nil {
		return nil, examErr
	}
	examJsonAny, err := parsePTAJSON(examRes, "题单/考试")
	if err != nil {
		return nil, err
	}
	examJson := asMap(examJsonAny)
	var pset map[string]any
	if examJson != nil {
		pset = asMap(examJson["problemSet"])
	}
	if pset == nil || !truthy(pset["id"]) {
		return nil, errors.New("PTA 返回中没有题单信息（可能需要登录 Cookie，或题集已下架）")
	}
	var exam map[string]any
	if examJson != nil {
		exam = asMap(examJson["exam"])
	}

	sleepMS(250)
	typeRes, err := ptaRequest(base+"/exam-problem-types", headers)
	if err != nil {
		return nil, err
	}
	if typeErr := ptaResponseError(typeRes, "题目列表"); typeErr != nil {
		return nil, typeErr
	}
	typeJsonAny, err := parsePTAJSON(typeRes, "题目列表")
	if err != nil {
		return nil, err
	}
	typeJson := asMap(typeJsonAny)
	if typeJson == nil {
		typeJson = map[string]any{}
	}
	labels := []map[string]any{}
	if rawLabels, ok := isArray(typeJson["labels"]); ok {
		for _, item := range rawLabels {
			x := asMap(item)
			if x == nil {
				continue
			}
			t := x["type"]
			if !truthy(t) || (t == "PROGRAMMING") {
				labels = append(labels, x)
				if len(labels) >= 200 {
					break
				}
			}
		}
	}
	if len(labels) == 0 {
		return nil, errors.New("PTA 题单没有可导入的编程题（可能需要登录 Cookie，或该题集只有非编程题）")
	}
	labelMap := asMap(typeJson["examLabelByProblemSetProblemId"])
	// PTA 对短时间大量详情请求会返回 429；题单详情并发降到 2 并留出间隔。
	problems, err := mapLimit(labels, 2, func(label map[string]any, index int) (map[string]any, error) {
		pid := jsString(label["id"])
		if index > 0 {
			sleepMS(300)
		}
		res, err := ptaRequest(base+"/exam-problems/"+encodeURIComponent(pid), headers)
		if err != nil {
			return nil, err
		}
		what := "题目 " + jsString(firstTruthy(label["title"], pid))
		if perr := ptaResponseError(res, what); perr != nil {
			return nil, perr
		}
		detail, err := parsePTAJSON(res, what)
		if err != nil {
			return nil, err
		}
		mappedLabel := any(nil)
		if labelMap != nil {
			mappedLabel = labelMap[pid]
		}
		labelVal := jsString(firstTruthy(mappedLabel, label["label"], ""))
		extVal := jsString(firstTruthy(mappedLabel, pid))
		return parsePintiaProblem(detail, setId, pid, map[string]any{
			"label":      labelVal,
			"score":      numOr(label["score"], 0),
			"externalId": "PTA:" + setId + ":" + extVal,
		})
	})
	if err != nil {
		return nil, err
	}
	totalScore := 0.0
	for _, p := range problems {
		totalScore += numOr(p["ptaScore"], 0)
	}
	isExam := exam != nil && truthy(exam["startAt"]) && truthy(exam["endAt"])
	mode := "free"
	scoring := "acm"
	start := any("")
	end := any("")
	if isExam {
		mode = "exam"
		if totalScore > 0 {
			scoring = "points"
		}
		start = exam["startAt"]
		end = exam["endAt"]
	}
	title := strings.TrimSpace(jsString(firstTruthy(pset["name"], "PTA 题单 "+setId)))
	return map[string]any{
		"site":         "pintia",
		"sourceUrl":    "https://pintia.cn/problem-sets/" + setId + "/exam/overview",
		"setId":        setId,
		"title":        title,
		"description":  jsString(firstTruthy(pset["description"], "")),
		"mode":         mode,
		"scoring":      scoring,
		"start":        start,
		"end":          end,
		"totalScore":   totalScore,
		"problemCount": len(problems),
		"problems":     problems,
	}, nil
}
