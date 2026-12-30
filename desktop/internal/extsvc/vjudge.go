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
	vjProblemPathRe      = regexp.MustCompile("(?:problem/)([\\w.-]+)")
	vjContestPathRe      = regexp.MustCompile("/contest/(\\d+)")
	vjContestBareRe      = regexp.MustCompile("(?i)^contest/(\\d+)$")
	vjContestProblemsRe  = regexp.MustCompile("(?i)id=[\"']contest-problems[\"']")
	vjLoginRe            = regexp.MustCompile("(?i)/\\?login=1|id=[\"']login|登录")
	vjTableRe            = regexp.MustCompile("(?i)<table[^>]*id=[\"']contest-problems[\"'][\\s\\S]*?</table>")
	vjRowRe              = regexp.MustCompile("(?i)<tr[^>]*>([\\s\\S]*?)</tr>")
	vjCellRe             = regexp.MustCompile("(?i)<td[^>]*>([\\s\\S]*?)</td>")
	vjHrefRe             = regexp.MustCompile("/contest/[^\"']+/problem/([A-Za-z0-9]+)")
	vjTitlePrefixRe      = regexp.MustCompile("(?i)^Virtual Judge\\s*[-|_ ]*")
	vjHeaderCellRe       = regexp.MustCompile("(?i)^(?:题目|problem|title)$")
	vjLeadingNonAlphaRe  = regexp.MustCompile("^[^A-Za-z]*")
)

func isVJudgeLoginPage(html string) bool {
	return !vjContestProblemsRe.MatchString(html) && vjLoginRe.MatchString(html)
}

// parseVJudgeContest 对应 Node 版 parseVJudgeContest(html, contestId)。
func parseVJudgeContest(html, contestId string) (map[string]any, error) {
	table := vjTableRe.FindString(html)
	if table == "" {
		if isVJudgeLoginPage(html) {
			return nil, errors.New("VJudge 比赛需要登录：请先在设置中保存 VJudge Cookie 后重试")
		}
		return nil, errors.New("VJudge 比赛页没有找到题目列表（可能未登录、页面结构变化或比赛不存在）")
	}
	title := strings.TrimSpace(vjTitlePrefixRe.ReplaceAllString(extractTitle(html), ""))
	if title == "" {
		title = "VJudge 比赛 " + contestId
	}
	rows := []map[string]any{}
	for _, row := range vjRowRe.FindAllStringSubmatch(table, -1) {
		if len(row) < 2 {
			continue
		}
		rowHTML := row[1]
		cells := []string{}
		for _, cell := range vjCellRe.FindAllStringSubmatch(rowHTML, -1) {
			if len(cell) < 2 {
				continue
			}
			cells = append(cells, strings.TrimSpace(stripTags(cell[1])))
		}
		if len(cells) < 2 {
			continue
		}
		label := ""
		if href := vjHrefRe.FindStringSubmatch(rowHTML); href != nil {
			label = href[1]
		} else {
			label = jsSlice(vjLeadingNonAlphaRe.ReplaceAllString(cells[0], ""), 8)
		}
		name := ""
		for i := len(cells) - 1; i >= 0; i-- {
			if cells[i] != "" && jsLen(cells[i]) > 1 {
				name = cells[i]
				break
			}
		}
		if name == "" {
			continue
		}
		if vjHeaderCellRe.MatchString(name) {
			continue
		}
		if label == "" {
			label = string(rune(65 + len(rows)))
		}
		rows = append(rows, map[string]any{"label": label, "title": name})
	}
	if len(rows) == 0 {
		return nil, errors.New("VJudge 比赛没有可导入的题目")
	}
	return map[string]any{"title": title, "rows": rows}, nil
}

func fetchVJudgeProblem(contestId, label string, headers map[string]string) (map[string]any, error) {
	url := "https://vjudge.net/contest/" + encodeURIComponent(contestId) + "/problem/" + encodeURIComponent(label)
	res, err := httpGet(url, headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, nil
	}
	data, err := parseGeneric(string(res.Body), "vjudge")
	if err != nil {
		return nil, nil
	}
	data["source"] = "VJudge"
	data["origin"] = "vjudge"
	data["externalId"] = "VJUDGE:" + contestId + ":" + label
	data["officialId"] = label
	return data, nil
}

func fetchVJudgeSet(raw string, headers map[string]string) (map[string]any, error) {
	m := vjContestPathRe.FindStringSubmatch(raw)
	if m == nil {
		m = vjContestBareRe.FindStringSubmatch(raw)
	}
	if m == nil {
		return nil, errors.New("请输入 VJudge 比赛链接，例如 https://vjudge.net/contest/xxxxxx")
	}
	contestId := m[1]
	pageURL := "https://vjudge.net/contest/" + contestId
	res, err := httpGet(pageURL, headers, defaultRedirects)
	if err != nil {
		return nil, err
	}
	if res.Status < 200 || res.Status >= 400 {
		return nil, fmt.Errorf("VJudge 比赛返回 HTTP %d", res.Status)
	}
	parsed, err := parseVJudgeContest(string(res.Body), contestId)
	if err != nil {
		return nil, err
	}
	rows := asMapSlice(parsed["rows"])
	if len(rows) > 200 {
		rows = rows[:200]
	}
	problems, err := mapLimit(rows, 2, func(item map[string]any, _ int) (map[string]any, error) {
		label := jsString(firstTruthy(item["label"], ""))
		itemTitle := jsString(firstTruthy(item["title"], ""))
		var data map[string]any
		if d, derr := fetchVJudgeProblem(contestId, label, headers); derr == nil && d != nil {
			data = d
		}
		if data == nil {
			fallbackTitle := itemTitle
			if fallbackTitle == "" {
				fallbackTitle = "VJudge " + label
			}
			data = map[string]any{
				"title":        fallbackTitle,
				"description":  "从 VJudge 比赛导入；原题面需要登录或站点结构更新后手动补充。",
				"inputFormat":  "",
				"outputFormat": "",
				"hint":         "",
				"samples":      []map[string]any{},
				"tests":        []map[string]any{},
				"timeLimit":    1000,
				"memoryLimit":  256,
				"codeLimitKB":  600,
				"stackLimitKB": 0,
				"source":       "VJudge",
				"origin":       "vjudge",
				"externalId":   "VJUDGE:" + contestId + ":" + label,
				"officialId":   label,
			}
		} else if itemTitle != "" {
			data["title"] = itemTitle
		}
		return data, nil
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"site":         "vjudge",
		"sourceUrl":    pageURL,
		"setId":        contestId,
		"title":        parsed["title"],
		"description":  "从 VJudge 比赛导入：" + pageURL,
		"mode":         "free",
		"scoring":      "acm",
		"start":        "",
		"end":          "",
		"totalScore":   0,
		"problemCount": len(problems),
		"problems":     problems,
	}, nil
}
