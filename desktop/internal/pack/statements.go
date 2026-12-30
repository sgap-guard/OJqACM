// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package pack

import (
	"strconv"
	"strings"
	"time"
)

// 题面包（.zip）导出，与 lib/statements.js 保持等价。
//
// 包结构：
//
//	README.md                             目录索引（题号、标题、限制、样例数）
//	problems/<题号>-<标题>/problem.md      完整题面（描述、输入输出、样例、提示、限制）
//	problems/<题号>-<标题>/samples/1.in, 1.out
//	problems/<题号>-<标题>/tests/1.in, 1.out
const maxDirName = 60

func isForbiddenNameRune(r rune) bool {
	switch r {
	case '\\', '/', ':', '*', '?', '"', '<', '>', '|':
		return true
	}
	return r <= 0x1F
}

// safeName 对应 statements.js 的 safeName（按 UTF-16 长度截断到 60）。
func safeName(raw any, fallback string) string {
	s := ""
	if raw != nil {
		s = jsString(raw)
	}
	var b strings.Builder
	for _, r := range s {
		if isForbiddenNameRune(r) {
			b.WriteByte(' ')
		} else {
			b.WriteRune(r)
		}
	}
	s = collapseJSSpaces(b.String())
	s = jsTrim(s)
	s = strings.TrimRight(s, ".")
	if utf16Len(s) > maxDirName {
		s = utf16Slice(s, maxDirName)
		s = jsTrim(s)
	}
	if s == "" {
		return fallback
	}
	return s
}

func judgeLabel(p map[string]any) string {
	if jt, ok := stringField(p, "judgeType"); ok && jt == "special" {
		if sj, ok := anyMap(p["specialJudge"]); ok && sj != nil {
			if mode, ok := stringField(sj, "mode"); ok && mode == "float" {
				var eps any = 1e-6
				if v, exists := sj["eps"]; exists && v != nil {
					eps = v
				}
				return "特殊评判（浮点误差 eps=" + jsString(eps) + "）"
			}
		}
		return "特殊评判（自定义校验器）"
	}
	if v, ok := mapLookup(p, "strictOutput"); ok && jsTruthy(v) {
		return "严格比对"
	}
	return "忽略行末空格 / CRLF"
}

func fenced(text any) string {
	body := ""
	if text != nil {
		body = jsString(text)
	}
	body = strings.ReplaceAll(body, "\r\n", "\n")
	return "```\n" + body + "\n```"
}

func statementMarkdown(p map[string]any) string {
	out := make([]string, 0, 64)

	title := "(无标题)"
	if v, ok := mapLookup(p, "title"); ok && jsTruthy(v) {
		title = jsString(v)
	}
	out = append(out, "# "+mapConcat(p, "id")+" · "+title)
	out = append(out, "")
	out = append(out, "- 时间限制："+jsString(jsOr(p, "timeLimit", 0))+" ms")
	out = append(out, "- 内存限制："+jsString(jsOr(p, "memoryLimit", 0))+" MB")
	out = append(out, "- 代码长度上限："+jsString(jsOr(p, "codeLimitKB", 600))+" KB")
	if v, ok := mapLookup(p, "stackLimitKB"); ok && jsTruthy(v) {
		out = append(out, "- 栈限制："+jsString(v)+" KB")
	} else {
		out = append(out, "- 栈限制：不限")
	}
	out = append(out, "- 评测方式："+judgeLabel(p))
	if v, ok := mapLookup(p, "source"); ok && jsTruthy(v) {
		out = append(out, "- 来源："+jsString(v))
	}
	if v, ok := mapLookup(p, "difficulty"); ok && jsTruthy(v) {
		out = append(out, "- 难度："+jsString(v))
	}
	if raw, ok := mapLookup(p, "tags"); ok {
		if tags, isArr := anySlice(raw); isArr && len(tags) > 0 {
			out = append(out, "- 标签："+jsArrayJoin(tags, "、"))
		}
	}
	if raw, ok := mapLookup(p, "knowledge"); ok {
		if knowledge, isArr := anySlice(raw); isArr && len(knowledge) > 0 {
			out = append(out, "- 知识点："+jsArrayJoin(knowledge, "、"))
		}
	}

	testsRaw, _ := anySlice(p["tests"])
	if testsRaw == nil {
		testsRaw = []any{}
	}
	points := float64(0)
	for _, tv := range testsRaw {
		tm, _ := anyMap(tv)
		if tm == nil {
			continue
		}
		if pv, ok := tm["points"]; ok {
			if f, isNum := toFloat(pv); isNum {
				points += f
			}
		}
	}
	summary := "- 测试点：" + strconv.Itoa(len(testsRaw)) + " 组"
	if jsTruthy(points) {
		summary += "，合计 " + jsNumberString(points) + " 分"
	}
	out = append(out, summary)
	out = append(out, "")

	out = append(out, "## 题目描述")
	out = append(out, "")
	out = append(out, jsTrim(jsString(jsOr(p, "description", "（无描述）"))))
	out = append(out, "")

	if v, ok := mapLookup(p, "inputFormat"); ok && jsTruthy(v) {
		out = append(out, "## 输入格式")
		out = append(out, "")
		out = append(out, jsTrim(jsString(v)))
		out = append(out, "")
	}
	if v, ok := mapLookup(p, "outputFormat"); ok && jsTruthy(v) {
		out = append(out, "## 输出格式")
		out = append(out, "")
		out = append(out, jsTrim(jsString(v)))
		out = append(out, "")
	}

	samplesRaw, _ := anySlice(p["samples"])
	if samplesRaw != nil && len(samplesRaw) > 0 {
		out = append(out, "## 样例")
		out = append(out, "")
		for i, sv := range samplesRaw {
			var inVal any
			var outVal any
			if sm, ok := anyMap(sv); ok && sm != nil {
				if v, exists := sm["input"]; exists {
					inVal = v
				}
				if v, exists := sm["output"]; exists {
					outVal = v
				}
			}
			n := strconv.Itoa(i + 1)
			out = append(out, "### 样例 "+n+" 输入")
			out = append(out, "")
			out = append(out, fenced(inVal))
			out = append(out, "")
			out = append(out, "### 样例 "+n+" 输出")
			out = append(out, "")
			out = append(out, fenced(outVal))
			out = append(out, "")
		}
	}

	if v, ok := mapLookup(p, "hint"); ok && jsTruthy(v) {
		out = append(out, "## 提示")
		out = append(out, "")
		out = append(out, jsTrim(jsString(v)))
		out = append(out, "")
	}

	if len(testsRaw) > 0 {
		out = append(out, "## 测试点清单")
		out = append(out, "")
		out = append(out, "| 测试点 | 分值 | 说明 | 输入文件 | 输出文件 |")
		out = append(out, "| --- | --- | --- | --- | --- |")
		for i, tv := range testsRaw {
			tm, _ := anyMap(tv)
			pointsText := "—"
			noteText := ""
			if tm != nil {
				if pv, ok := tm["points"]; ok {
					if f, isNum := toFloat(pv); isNum {
						pointsText = jsNumberString(f)
					}
				}
				if nv, ok := tm["note"]; ok && jsTruthy(nv) {
					noteText = jsString(nv)
				}
			}
			noteText = strings.ReplaceAll(noteText, "|", "\\|")
			n := strconv.Itoa(i + 1)
			out = append(out, "| "+n+" | "+pointsText+" | "+noteText+" | tests/"+n+".in | tests/"+n+".out |")
		}
		out = append(out, "")
		out = append(out, "> 测试点文件随包提供（tests/ 目录），注意不要与展示样例混用。")
		out = append(out, "")
	}
	return strings.Join(out, "\n")
}

// StatementMarkdown 生成单题 Markdown 题面。
func StatementMarkdown(p map[string]any) string {
	return statementMarkdown(p)
}

func indexMarkdown(problems []map[string]any, dirs []string) string {
	out := make([]string, 0, 32)
	out = append(out, "# 题面包")
	out = append(out, "")
	out = append(out, "- 导出时间："+time.Now().Local().Format("2006/1/2 15:04:05"))
	out = append(out, "- 题目数量："+strconv.Itoa(len(problems)))
	out = append(out, "")
	out = append(out, "## 目录结构")
	out = append(out, "")
	out = append(out, "```")
	out = append(out, "README.md")
	out = append(out, "problems/<题号>-<标题>/problem.md   完整题面（Markdown）")
	out = append(out, "problems/<题号>-<标题>/samples/1.in  展示样例输入（.out 为对应输出）")
	out = append(out, "problems/<题号>-<标题>/tests/1.in    判题测试点（.out 为对应输出）")
	out = append(out, "```")
	out = append(out, "")
	out = append(out, "## 题目清单")
	out = append(out, "")
	out = append(out, "| 题号 | 标题 | 时间 | 内存 | 样例 | 测试点 | 目录 |")
	out = append(out, "| --- | --- | --- | --- | --- | --- | --- |")
	for i, p := range problems {
		idText := mapConcat(p, "id")
		titleText := ""
		if v, ok := mapLookup(p, "title"); ok && jsTruthy(v) {
			titleText = jsString(v)
		}
		titleText = strings.ReplaceAll(titleText, "|", "\\|")
		timeText := jsString(jsOr(p, "timeLimit", 0))
		memoryText := jsString(jsOr(p, "memoryLimit", 0))
		sampleCount := 0
		if arr, ok := anySlice(p["samples"]); ok {
			sampleCount = len(arr)
		}
		testCount := 0
		if arr, ok := anySlice(p["tests"]); ok {
			testCount = len(arr)
		}
		dir := ""
		if i < len(dirs) {
			dir = dirs[i]
		}
		out = append(out, "| "+idText+" | "+titleText+" | "+timeText+" ms | "+
			memoryText+" MB | "+strconv.Itoa(sampleCount)+" | "+strconv.Itoa(testCount)+" | problems/"+dir+"/ |")
	}
	out = append(out, "")
	return strings.Join(out, "\n")
}

// ExportStatements 导出若干题目的题面包（含样例与测试点）。
func ExportStatements(problems []map[string]any) []byte {
	list := make([]map[string]any, 0, len(problems))
	for _, p := range problems {
		if p != nil {
			list = append(list, p)
		}
	}
	files := make([]zipFile, 0)
	dirs := make([]string, 0, len(list))
	for _, p := range list {
		titleStr := ""
		if v, ok := mapLookup(p, "title"); ok && jsTruthy(v) {
			titleStr = jsString(v)
		}
		rawName := mapConcat(p, "id") + "-" + titleStr
		fallback := "problem"
		if v, ok := mapLookup(p, "id"); ok && jsTruthy(v) {
			fallback = jsString(v)
		}
		dir := safeName(rawName, fallback)
		dirs = append(dirs, dir)
		base := "problems/" + dir + "/"
		files = append(files, zipFile{name: base + "problem.md", data: []byte(statementMarkdown(p))})
		samples, _ := anySlice(p["samples"])
		for i, sv := range samples {
			sm, _ := anyMap(sv)
			n := strconv.Itoa(i + 1)
			files = append(files, zipFile{name: base + "samples/" + n + ".in", data: []byte(fieldOrEmpty(sm, "input"))})
			files = append(files, zipFile{name: base + "samples/" + n + ".out", data: []byte(fieldOrEmpty(sm, "output"))})
		}
		tests, _ := anySlice(p["tests"])
		for i, tv := range tests {
			tm, _ := anyMap(tv)
			n := strconv.Itoa(i + 1)
			files = append(files, zipFile{name: base + "tests/" + n + ".in", data: []byte(fieldOrEmpty(tm, "input"))})
			files = append(files, zipFile{name: base + "tests/" + n + ".out", data: []byte(fieldOrEmpty(tm, "output"))})
		}
	}
	files = append(files, zipFile{name: "README.md", data: []byte(indexMarkdown(list, dirs))})
	return createZip(files)
}
