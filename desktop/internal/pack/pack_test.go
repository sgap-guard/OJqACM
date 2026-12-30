// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package pack

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func mustZipEntries(t *testing.T, zipped []byte) ([]zipEntry, map[string][]byte) {
	t.Helper()
	entries, err := readZip(zipped)
	if err != nil {
		t.Fatalf("readZip failed: %v", err)
	}
	m := make(map[string][]byte, len(entries))
	for _, e := range entries {
		m[e.name] = e.data
	}
	return entries, m
}

func mustJSONMap(t *testing.T, data []byte) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(data, &m); err != nil {
		t.Fatalf("invalid json: %v\n%s", err, data)
	}
	return m
}

func TestExportParsePackRoundTrip(t *testing.T) {
	p1 := map[string]any{
		"id":            "1001",
		"title":         "两数之和",
		"description":   "求两数之和",
		"timeLimit":     1000,
		"memoryLimit":   256,
		"judgeType":     "special",
		"specialJudge":  map[string]any{"mode": "float", "eps": 1e-6, "helper": "spj.cpp"},
		"strictOutput":  false,
		"tags":          []string{"数组", "数学"},
		"createdAt":     "2020-01-01T00:00:00.000Z",
		"updatedAt":     "2020-01-02T00:00:00.000Z",
		"format":        "legacy-format",
		"formatVersion": 99,
		"customField":   map[string]any{"keep": true},
		"samples": []any{
			map[string]any{"input": "1 2\n", "output": "3\n"},
			map[string]any{"input": "10 20\n", "output": "30\n"},
		},
		"tests": []any{
			map[string]any{"input": "3 4\n", "output": "7\n", "points": float64(30), "note": "普通测试"},
			map[string]any{"input": "5 6\n", "output": "11\n", "points": float64(70), "note": "边界|用例"},
			map[string]any{"input": "0 0\n", "output": "0\n", "points": int(0), "note": "零分"},
			map[string]any{"input": "4 4\n", "output": "8\n", "points": "100", "note": ""},
		},
	}
	p2 := map[string]any{
		"id":    "../2002",
		"title": "第二题",
		"samples": []map[string]any{
			{"input": "a\n", "output": "b\n"},
		},
		"tests": []map[string]any{
			{"input": "t\n", "output": "u\n", "points": 100, "note": "第二题测试"},
		},
	}

	zipped := ExportPack([]map[string]any{p1, p2})
	if len(zipped) < 22 {
		t.Fatalf("ExportPack returned too short zip: %d", len(zipped))
	}

	entries, byName := mustZipEntries(t, zipped)
	wantNames := []string{
		"1001/samples/1.in", "1001/samples/1.out", "1001/samples/2.in", "1001/samples/2.out",
		"1001/tests/1.in", "1001/tests/1.out", "1001/tests/4.in", "1001/tests/4.out",
		"1001/problem.json",
		"2002/samples/1.in", "2002/tests/1.out", "2002/problem.json",
		"manifest.json",
	}
	for _, name := range wantNames {
		if _, ok := byName[name]; !ok {
			t.Errorf("export zip missing entry %q", name)
		}
	}
	if _, ok := byName["../2002/problem.json"]; ok {
		t.Errorf("unsafe dir should be normalized")
	}
	if entries[len(entries)-1].name != "manifest.json" {
		t.Errorf("manifest.json should be the last entry, got %q", entries[len(entries)-1].name)
	}

	manifest := mustJSONMap(t, byName["manifest.json"])
	if manifest["format"] != PackFormat || manifest["version"] != float64(PackVersion) || manifest["count"] != float64(2) {
		t.Errorf("unexpected manifest header: %#v", manifest)
	}
	exportedAt, _ := manifest["exportedAt"].(string)
	if !regexp.MustCompile("^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$").MatchString(exportedAt) {
		t.Errorf("unexpected exportedAt: %q", exportedAt)
	}
	manifestProblems, ok := manifest["problems"].([]any)
	if !ok || len(manifestProblems) != 2 {
		t.Fatalf("unexpected manifest.problems: %#v", manifest["problems"])
	}
	mp0 := manifestProblems[0].(map[string]any)
	if mp0["dir"] != "1001" || mp0["id"] != "1001" || mp0["title"] != "两数之和" {
		t.Errorf("unexpected manifest problem 0: %#v", mp0)
	}
	mp1 := manifestProblems[1].(map[string]any)
	if mp1["dir"] != "2002" || mp1["id"] != "../2002" || mp1["title"] != "第二题" {
		t.Errorf("unexpected manifest problem 1: %#v", mp1)
	}

	pj := mustJSONMap(t, byName["1001/problem.json"])
	if pj["format"] != "ojq-problem" || pj["formatVersion"] != float64(1) {
		t.Errorf("problem.json format fields mismatch: %#v", pj)
	}
	for _, gone := range []string{"createdAt", "updatedAt"} {
		if _, exists := pj[gone]; exists {
			t.Errorf("problem.json should omit %s", gone)
		}
	}
	pjTests := pj["tests"].([]any)
	lastRef := pjTests[3].(map[string]any)
	if lastRef["inputFile"] != "tests/4.in" || lastRef["outputFile"] != "tests/4.out" {
		t.Errorf("unexpected test ref: %#v", lastRef)
	}
	if _, exists := lastRef["points"]; exists {
		t.Errorf("string points should not be exported: %#v", lastRef)
	}
	if _, exists := lastRef["note"]; exists {
		t.Errorf("empty note should not be exported: %#v", lastRef)
	}
	zeroRef := pjTests[2].(map[string]any)
	if zeroRef["points"] != float64(0) || zeroRef["note"] != "零分" {
		t.Errorf("zero points/note ref mismatch: %#v", zeroRef)
	}
	if byName["1001/samples/1.in"] == nil || string(byName["1001/samples/1.in"]) != "1 2\n" {
		t.Errorf("sample file mismatch: %q", byName["1001/samples/1.in"])
	}

	problems, warnings, err := ParsePack(zipped)
	if err != nil {
		t.Fatalf("ParsePack failed: %v", err)
	}
	if len(warnings) != 0 {
		t.Errorf("unexpected warnings: %v", warnings)
	}
	if len(problems) != 2 {
		t.Fatalf("ParsePack returned %d problems, want 2", len(problems))
	}
	got0 := problems[0]
	if got0["__packDir"] != "1001/" {
		t.Errorf("__packDir = %#v, want 1001/", got0["__packDir"])
	}
	if _, exists := got0["format"]; exists {
		t.Errorf("parsed problem should drop format")
	}
	if _, exists := got0["formatVersion"]; exists {
		t.Errorf("parsed problem should drop formatVersion")
	}
	if _, exists := got0["createdAt"]; exists {
		t.Errorf("exported problem should not carry createdAt")
	}
	if got0["title"] != "两数之和" || got0["judgeType"] != "special" {
		t.Errorf("parsed meta mismatch: %#v", got0)
	}
	gotSamples := got0["samples"].([]any)
	if len(gotSamples) != 2 {
		t.Fatalf("sample count %d", len(gotSamples))
	}
	s0 := gotSamples[0].(map[string]any)
	if s0["input"] != "1 2\n" || s0["output"] != "3\n" {
		t.Errorf("sample 0 mismatch: %#v", s0)
	}
	gotTests := got0["tests"].([]any)
	if len(gotTests) != 4 {
		t.Fatalf("test count %d", len(gotTests))
	}
	t1 := gotTests[1].(map[string]any)
	if t1["points"] != float64(70) || t1["note"] != "边界|用例" || t1["input"] != "5 6\n" {
		t.Errorf("test 1 mismatch: %#v", t1)
	}
	t2 := gotTests[2].(map[string]any)
	if t2["points"] != float64(0) {
		t.Errorf("test 2 points mismatch: %#v", t2)
	}
	t3 := gotTests[3].(map[string]any)
	if _, exists := t3["points"]; exists {
		t.Errorf("test 3 should not have points: %#v", t3)
	}
	if _, exists := t3["note"]; exists {
		t.Errorf("test 3 should not have note: %#v", t3)
	}
	tags, ok := got0["tags"].([]any)
	if !ok || len(tags) != 2 || tags[0] != "数组" || tags[1] != "数学" {
		t.Errorf("[]string tags not preserved: %#v", got0["tags"])
	}

	got1 := problems[1]
	if got1["__packDir"] != "2002/" || got1["id"] != "../2002" {
		t.Errorf("second parsed problem mismatch: %#v", got1)
	}
	if len(got1["samples"].([]any)) != 1 || len(got1["tests"].([]any)) != 1 {
		t.Errorf("second problem cases mismatch: %#v", got1)
	}
	got1Test := got1["tests"].([]any)[0].(map[string]any)
	if got1Test["points"] != float64(100) || got1Test["note"] != "第二题测试" {
		t.Errorf("second problem test mismatch: %#v", got1Test)
	}
}

func TestParseRootProblemJSON(t *testing.T) {
	longNote := strings.Repeat("注", 550)
	root := map[string]any{
		"id":            "9001",
		"title":         "根目录题",
		"format":        "ojq-problem",
		"formatVersion": 1,
		"description":   "根目录 problem.json",
		"samples": []any{
			map[string]any{"input": "2 3\n", "output": "5\n"},
			map[string]any{"inputFile": "samples/2.in", "outputFile": "samples/2.out"},
		},
		"tests": []any{
			map[string]any{"input": "4 5\n", "output": "9\n", "points": 25, "note": "直接内嵌"},
			map[string]any{"inputFile": "tests/2.in", "outputFile": "tests/2.out", "points": 75, "note": longNote},
		},
	}
	zipped := createZip([]zipFile{
		{name: "problem.json", data: marshalPretty(root)},
		{name: "samples/2.in", data: []byte("样例二输入\n")},
		{name: "samples/2.out", data: []byte("样例二输出\n")},
		{name: "tests/2.in", data: []byte("测试二输入\n")},
		{name: "tests/2.out", data: []byte("测试二输出\n")},
	})
	problems, warnings, err := ParsePack(zipped)
	if err != nil {
		t.Fatalf("ParsePack root pack failed: %v", err)
	}
	if len(warnings) != 0 {
		t.Errorf("unexpected warnings: %v", warnings)
	}
	if len(problems) != 1 {
		t.Fatalf("got %d problems", len(problems))
	}
	p := problems[0]
	if p["__packDir"] != "" {
		t.Errorf("root __packDir = %#v, want empty", p["__packDir"])
	}
	if _, exists := p["format"]; exists {
		t.Errorf("format should be deleted")
	}
	if _, exists := p["formatVersion"]; exists {
		t.Errorf("formatVersion should be deleted")
	}
	if p["title"] != "根目录题" {
		t.Errorf("title mismatch: %#v", p["title"])
	}
	samples := p["samples"].([]any)
	if len(samples) != 2 {
		t.Fatalf("samples %d", len(samples))
	}
	if samples[0].(map[string]any)["input"] != "2 3\n" {
		t.Errorf("direct sample mismatch: %#v", samples[0])
	}
	s1Ref := samples[1].(map[string]any)
	if s1Ref["input"] != "样例二输入\n" || s1Ref["output"] != "样例二输出\n" {
		t.Errorf("root ref sample mismatch: %#v", s1Ref)
	}
	tests := p["tests"].([]any)
	if len(tests) != 2 {
		t.Fatalf("tests %d", len(tests))
	}
	t0 := tests[0].(map[string]any)
	if t0["points"] != float64(25) || t0["input"] != "4 5\n" || t0["output"] != "9\n" {
		t.Errorf("direct test mismatch: %#v", t0)
	}
	t1 := tests[1].(map[string]any)
	if t1["points"] != float64(75) || t1["input"] != "测试二输入\n" || t1["output"] != "测试二输出\n" {
		t.Errorf("root ref test mismatch: %#v", t1)
	}
	if t1["note"] != strings.Repeat("注", 500) {
		t.Errorf("note should be truncated to 500 UTF-16 units, got %d runes", len([]rune(t1["note"].(string))))
	}
}

func TestParsePackWarningsAndErrors(t *testing.T) {
	if _, _, err := ParsePack(nil); err == nil || err.Error() != "缺少压缩包内容" {
		t.Errorf("nil error = %v", err)
	}
	if _, _, err := ParsePack([]byte{}); err == nil || err.Error() != "不是有效的 zip 文件" {
		t.Errorf("empty error = %v", err)
	}

	noProblem := createZip([]zipFile{{name: "hello.txt", data: []byte("hi")}})
	if _, _, err := ParsePack(noProblem); err == nil || err.Error() != "压缩包里没有找到 problem.json，可能不是题目包" {
		t.Errorf("no-problem error = %v", err)
	}

	unsafe := createZip([]zipFile{
		{name: "../evil.txt", data: []byte("x")},
		{name: "problem.json", data: []byte("{\"id\":\"safe\"}")},
	})
	problems, warnings, err := ParsePack(unsafe)
	if err != nil {
		t.Fatalf("unsafe zip parse failed: %v", err)
	}
	if len(problems) != 1 || problems[0]["id"] != "safe" {
		t.Errorf("unsafe zip problems mismatch: %#v", problems)
	}
	if len(warnings) != 1 || warnings[0] != "已跳过不安全的路径：../evil.txt" {
		t.Errorf("unsafe warnings mismatch: %#v", warnings)
	}

	badJSON := createZip([]zipFile{{name: "bad/problem.json", data: []byte("{bad")}})
	_, warnings, err = ParsePack(badJSON)
	if err == nil || err.Error() != "压缩包里没有可导入的题目" {
		t.Errorf("bad json error = %v", err)
	}
	if len(warnings) != 1 || !strings.HasPrefix(warnings[0], "problem.json 解析失败（bad/problem.json）：") {
		t.Errorf("bad json warning mismatch: %#v", warnings)
	}

	invalidJSON := createZip([]zipFile{{name: "x/problem.json", data: []byte("123")}})
	_, warnings, err = ParsePack(invalidJSON)
	if err == nil || err.Error() != "压缩包里没有可导入的题目" {
		t.Errorf("invalid content error = %v", err)
	}
	if len(warnings) != 1 || warnings[0] != "problem.json 内容无效：x/problem.json" {
		t.Errorf("invalid content warning mismatch: %#v", warnings)
	}
}

func TestExportStatements(t *testing.T) {
	p1 := map[string]any{
		"id":           "1001",
		"title":        "两数|之和",
		"description":  "  两数之和描述  \n",
		"inputFormat":  " 两个整数 ",
		"outputFormat": " 一个整数 ",
		"hint":         " 提示内容 ",
		"timeLimit":    1000,
		"memoryLimit":  256,
		"judgeType":    "special",
		"specialJudge": map[string]any{"mode": "float"},
		"source":       "自编",
		"difficulty":   "简单",
		"tags":         []string{"数组", "字符串"},
		"knowledge":    []string{"模拟", "数学"},
		"samples": []any{
			map[string]any{"input": "1 2\r\n3 4", "output": "3"},
			map[string]any{"input": "5 6", "output": "11"},
		},
		"tests": []any{
			map[string]any{"input": "3 4", "output": "7", "points": float64(40), "note": "样例|含竖线"},
			map[string]any{"input": "5 6", "output": "11", "points": int(60), "note": "完整"},
		},
	}
	p2 := map[string]any{
		"id":           "1002",
		"title":        "第二题",
		"timeLimit":    2000,
		"memoryLimit":  512,
		"stackLimitKB": 128,
		"judgeType":    "special",
		"specialJudge": map[string]any{"mode": "custom"},
	}

	zipped := ExportStatements([]map[string]any{p1, p2})
	entries, byName := mustZipEntries(t, zipped)
	if entries[len(entries)-1].name != "README.md" {
		t.Errorf("README.md should be last, got %q", entries[len(entries)-1].name)
	}

	readmeBytes, ok := byName["README.md"]
	if !ok {
		t.Fatalf("README.md missing")
	}
	readme := string(readmeBytes)
	if !strings.HasPrefix(readme, "# 题面包\n\n- 导出时间：") {
		t.Errorf("README header mismatch:\n%s", readme)
	}
	timeLine := regexp.MustCompile("(?m)^- 导出时间：[0-9]{4}/[0-9]{1,2}/[0-9]{1,2} [0-9]{2}:[0-9]{2}:[0-9]{2}$")
	if !timeLine.MatchString(readme) {
		t.Errorf("README export time format mismatch")
	}
	for _, want := range []string{
		"- 题目数量：2\n",
		"README.md\nproblems/<题号>-<标题>/problem.md   完整题面（Markdown）\n",
		"| 题号 | 标题 | 时间 | 内存 | 样例 | 测试点 | 目录 |\n",
		"| 1001 | 两数\\|之和 | 1000 ms | 256 MB | 2 | 2 | problems/1001-两数 之和/ |\n",
		"| 1002 | 第二题 | 2000 ms | 512 MB | 0 | 0 | problems/1002-第二题/ |\n",
	} {
		if !strings.Contains(readme, want) {
			t.Errorf("README missing %q\n--- README ---\n%s", want, readme)
		}
	}
	if !strings.HasSuffix(readme, "\n") {
		t.Errorf("README should end with newline")
	}

	mdPath := "problems/1001-两数 之和/problem.md"
	mdBytes, ok := byName[mdPath]
	if !ok {
		t.Fatalf("missing %s", mdPath)
	}
	md := string(mdBytes)
	for _, want := range []string{
		"# 1001 · 两数|之和\n",
		"- 时间限制：1000 ms\n",
		"- 内存限制：256 MB\n",
		"- 代码长度上限：600 KB\n",
		"- 栈限制：不限\n",
		"- 评测方式：特殊评判（浮点误差 eps=0.000001）\n",
		"- 来源：自编\n",
		"- 难度：简单\n",
		"- 标签：数组、字符串\n",
		"- 知识点：模拟、数学\n",
		"- 测试点：2 组，合计 100 分\n",
		"## 题目描述\n\n两数之和描述\n",
		"## 输入格式\n\n两个整数\n",
		"## 输出格式\n\n一个整数\n",
		"### 样例 1 输入\n\n\x60\x60\x60\n1 2\n3 4\n\x60\x60\x60\n\n### 样例 1 输出\n\n\x60\x60\x60\n3\n\x60\x60\x60\n",
		"## 提示\n\n提示内容\n",
		"| 测试点 | 分值 | 说明 | 输入文件 | 输出文件 |\n| --- | --- | --- | --- | --- |\n",
		"| 1 | 40 | 样例\\|含竖线 | tests/1.in | tests/1.out |\n",
		"| 2 | 60 | 完整 | tests/2.in | tests/2.out |\n",
		"> 测试点文件随包提供（tests/ 目录），注意不要与展示样例混用。\n",
	} {
		if !strings.Contains(md, want) {
			t.Errorf("problem.md missing %q\n--- problem.md ---\n%s", want, md)
		}
	}
	if !strings.HasSuffix(md, "\n") {
		t.Errorf("problem.md should end with newline")
	}

	for name, want := range map[string]string{
		"problems/1001-两数 之和/samples/1.in":  "1 2\r\n3 4",
		"problems/1001-两数 之和/samples/1.out": "3",
		"problems/1001-两数 之和/samples/2.in":  "5 6",
		"problems/1001-两数 之和/samples/2.out": "11",
		"problems/1001-两数 之和/tests/1.in":    "3 4",
		"problems/1001-两数 之和/tests/1.out":   "7",
		"problems/1001-两数 之和/tests/2.in":    "5 6",
		"problems/1001-两数 之和/tests/2.out":   "11",
	} {
		got, ok := byName[name]
		if !ok {
			t.Errorf("missing statement entry %s", name)
			continue
		}
		if string(got) != want {
			t.Errorf("%s = %q, want %q", name, got, want)
		}
	}

	md2, ok := byName["problems/1002-第二题/problem.md"]
	if !ok {
		t.Fatalf("missing second problem.md")
	}
	md2s := string(md2)
	for _, want := range []string{
		"# 1002 · 第二题\n",
		"- 时间限制：2000 ms\n",
		"- 内存限制：512 MB\n",
		"- 代码长度上限：600 KB\n",
		"- 栈限制：128 KB\n",
		"- 评测方式：特殊评判（自定义校验器）\n",
		"- 测试点：0 组\n",
		"## 题目描述\n\n（无描述）\n",
	} {
		if !strings.Contains(md2s, want) {
			t.Errorf("second problem.md missing %q", want)
		}
	}
	for _, absent := range []string{"## 输入格式", "## 样例", "## 提示", "## 测试点清单", "合计"} {
		if strings.Contains(md2s, absent) {
			t.Errorf("second problem.md should not contain %q", absent)
		}
	}
	for name := range byName {
		if strings.HasPrefix(name, "problems/1002-第二题/samples/") || strings.HasPrefix(name, "problems/1002-第二题/tests/") {
			t.Errorf("second problem should not export cases: %s", name)
		}
	}

	md3 := StatementMarkdown(map[string]any{
		"id":           "1003",
		"title":        "",
		"strictOutput": true,
		"tags":         []int{1, 2},
		"description":  "",
		"tests": []any{
			map[string]any{"points": 5.5, "note": "a|b"},
		},
	})
	for _, want := range []string{
		"# 1003 · (无标题)\n",
		"- 评测方式：严格比对\n",
		"- 标签：1、2\n",
		"- 测试点：1 组，合计 5.5 分\n",
		"## 题目描述\n\n（无描述）\n",
		"| 1 | 5.5 | a\\|b | tests/1.in | tests/1.out |\n",
	} {
		if !strings.Contains(md3, want) {
			t.Errorf("StatementMarkdown missing %q\n%s", want, md3)
		}
	}

	if got := safeName("a/b:c*d?e\"f<g>h|i\x01j", "fb"); got != "a b c d e f g h i j" {
		t.Errorf("safeName = %q", got)
	}
	if got := safeName(strings.Repeat("题", 65), "fb"); utf16Len(got) != maxDirName {
		t.Errorf("safeName length = %d, want %d", utf16Len(got), maxDirName)
	}
	if got := safeName("...", "fb"); got != "fb" {
		t.Errorf("safeName fallback = %q", got)
	}
	if got := safeName("...  ...", "fb"); got != "... " {
		t.Errorf("safeName trailing-dots behavior = %q", got)
	}
}

func runNode(t *testing.T, script string, stdin []byte, env ...string) []byte {
	t.Helper()
	cmd := exec.Command("node", "-e", script)
	cmd.Env = append(os.Environ(), env...)
	cmd.Stdin = bytes.NewReader(stdin)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		t.Fatalf("node failed: %v\nstderr: %s", err, stderr.String())
	}
	return stdout.Bytes()
}

func TestNodeBinaryCompatibility(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not installed")
	}
	zipPath, err := filepath.Abs(filepath.Join("..", "..", "..", "lib", "zip.js"))
	if err != nil {
		t.Skip(err)
	}
	transferPath, err := filepath.Abs(filepath.Join("..", "..", "..", "lib", "transfer.js"))
	if err != nil {
		t.Skip(err)
	}
	if _, err := os.Stat(zipPath); err != nil {
		t.Skip("lib/zip.js not found")
	}
	if _, err := os.Stat(transferPath); err != nil {
		t.Skip("lib/transfer.js not found")
	}
	statementsPath, err := filepath.Abs(filepath.Join("..", "..", "..", "lib", "statements.js"))
	if err != nil {
		t.Skip(err)
	}
	if _, err := os.Stat(statementsPath); err != nil {
		t.Skip("lib/statements.js not found")
	}

	problems := []map[string]any{
		{
			"id":          "na",
			"title":       "节点兼容",
			"description": strings.Repeat("长描述", 40),
			"judgeType":   "special",
			"specialJudge": map[string]any{
				"mode": "float",
				"eps":  1e-6,
			},
			"samples": []any{
				map[string]any{"input": "输入数据\n", "output": "输出数据\n"},
			},
			"tests": []any{
				map[string]any{"input": strings.Repeat("a", 200), "output": strings.Repeat("b", 200), "points": float64(100), "note": "来自Go"},
			},
		},
	}
	zipped := ExportPack(problems)
	nodeScript := `const fs = require('fs');
const zip = require(process.env.PACK_LIB_ZIP);
const buf = Buffer.from(fs.readFileSync(0, 'utf8').trim(), 'base64');
const files = zip.readZip(buf);
const names = files.map(f => f.name);
const get = n => files.find(f => f.name === n);
const manifest = JSON.parse(get('manifest.json').data.toString('utf8'));
const pj = JSON.parse(get('na/problem.json').data.toString('utf8'));
const s1 = get('na/samples/1.in').data.toString('utf8');
process.stdout.write(JSON.stringify({ names, format: manifest.format, version: manifest.version, count: manifest.count, pjTitle: pj.title, s1 }));
`
	out := runNode(t, nodeScript, []byte(base64.StdEncoding.EncodeToString(zipped)), "PACK_LIB_ZIP="+zipPath)
	var res map[string]any
	if err := json.Unmarshal(out, &res); err != nil {
		t.Fatalf("invalid node output: %v\n%s", err, out)
	}
	if res["format"] != PackFormat || res["version"] != float64(PackVersion) || res["count"] != float64(1) {
		t.Errorf("node manifest mismatch: %#v", res)
	}
	if res["pjTitle"] != "节点兼容" || res["s1"] != "输入数据\n" {
		t.Errorf("node problem content mismatch: %#v", res)
	}
	names, _ := res["names"].([]any)
	foundStruct := false
	for _, n := range names {
		if n == "na/tests/1.in" {
			foundStruct = true
		}
	}
	if !foundStruct {
		t.Errorf("node did not see expected entries: %#v", names)
	}

	nodeProblems := []map[string]any{
		{
			"id":          "nodeb",
			"title":       "节点导出",
			"description": "由 Node 导出",
			"judgeType":   "special",
			"specialJudge": map[string]any{
				"mode": "float",
				"eps":  1e-6,
			},
			"samples": []any{
				map[string]any{"input": "甲\n", "output": "乙\n"},
			},
			"tests": []any{
				map[string]any{"input": "1\n", "output": "2\n", "points": float64(20), "note": "来自Node"},
			},
		},
	}
	inputJSON, err := json.Marshal(nodeProblems)
	if err != nil {
		t.Fatal(err)
	}
	exportScript := `const fs = require('fs');
const transfer = require(process.env.PACK_LIB_TRANSFER);
const problems = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(transfer.exportPack(problems).toString('base64'));
`
	b64 := runNode(t, exportScript, inputJSON,
		"PACK_LIB_TRANSFER="+transferPath,
		"PACK_LIB_ZIP="+zipPath,
	)
	nodeZip, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(b64)))
	if err != nil {
		t.Fatalf("decode node zip: %v", err)
	}
	got, warnings, err := ParsePack(nodeZip)
	if err != nil {
		t.Fatalf("ParsePack(node zip) failed: %v", err)
	}
	if len(warnings) != 0 {
		t.Errorf("unexpected warnings: %v", warnings)
	}
	if len(got) != 1 {
		t.Fatalf("got %d problems from node zip", len(got))
	}
	if got[0]["title"] != "节点导出" || got[0]["__packDir"] != "nodeb/" {
		t.Errorf("node exported meta mismatch: %#v", got[0])
	}
	samples := got[0]["samples"].([]any)
	if len(samples) != 1 || samples[0].(map[string]any)["input"] != "甲\n" {
		t.Errorf("node exported samples mismatch: %#v", samples)
	}
	tests := got[0]["tests"].([]any)
	if len(tests) != 1 {
		t.Fatalf("node exported tests mismatch: %#v", tests)
	}
	tm := tests[0].(map[string]any)
	if tm["points"] != float64(20) || tm["note"] != "来自Node" || tm["input"] != "1\n" {
		t.Errorf("node exported test mismatch: %#v", tm)
	}

	statementProblems := []map[string]any{
		{
			"id":           "1001",
			"title":        "两数|之和",
			"description":  "  描述文本  \n",
			"inputFormat":  " 输入格式 ",
			"outputFormat": " 输出格式 ",
			"hint":         " 提示文本 ",
			"timeLimit":    1000,
			"memoryLimit":  256,
			"judgeType":    "special",
			"specialJudge": map[string]any{"mode": "float", "eps": 1e-6},
			"source":       "自编",
			"difficulty":   "简单",
			"tags":         []string{"数组", "数学"},
			"knowledge":    []int{1, 2},
			"samples": []any{
				map[string]any{"input": "1 2\r\n3 4", "output": "3"},
				map[string]any{"input": "5 6", "output": "11"},
			},
			"tests": []any{
				map[string]any{"input": "3 4", "output": "7", "points": float64(40.5), "note": "样例|竖线"},
				map[string]any{"input": "5 6", "output": "11", "points": int(60), "note": ""},
				map[string]any{"input": "0 0", "output": "0", "points": 0, "note": "零分"},
				"非对象测试点",
			},
		},
		{
			"id":           "1002",
			"title":        "第二题",
			"timeLimit":    2000,
			"memoryLimit":  512,
			"stackLimitKB": 128,
			"judgeType":    "special",
			"specialJudge": map[string]any{"mode": "custom"},
		},
		{
			"id":           "1003",
			"title":        "",
			"strictOutput": true,
			"description":  "",
		},
	}
	statementJSON, err := json.Marshal(statementProblems)
	if err != nil {
		t.Fatal(err)
	}
	statementsScript := `const fs = require('fs');
const statements = require(process.env.PACK_LIB_STATEMENTS);
const problems = JSON.parse(fs.readFileSync(0, 'utf8'));
const md = statements.statementMarkdown(problems[0]);
const zip = statements.exportStatements(problems).toString('base64');
process.stdout.write(JSON.stringify({ md, zip }));
`
	stOut := runNode(t, statementsScript, statementJSON, "PACK_LIB_STATEMENTS="+statementsPath)
	var stRes map[string]any
	if err := json.Unmarshal(stOut, &stRes); err != nil {
		t.Fatalf("invalid node statements output: %v\n%s", err, stOut)
	}
	if stRes["md"] != StatementMarkdown(statementProblems[0]) {
		t.Errorf("StatementMarkdown differs from Node\n--- Go ---\n%s\n--- Node ---\n%s", StatementMarkdown(statementProblems[0]), stRes["md"])
	}
	nodeStmtZip, err := base64.StdEncoding.DecodeString(stRes["zip"].(string))
	if err != nil {
		t.Fatalf("decode node statements zip: %v", err)
	}
	_, nodeStmtEntries := mustZipEntries(t, nodeStmtZip)
	_, goStmtEntries := mustZipEntries(t, ExportStatements(statementProblems))
	if len(nodeStmtEntries) != len(goStmtEntries) {
		t.Errorf("statement entry count differs: go=%d node=%d", len(goStmtEntries), len(nodeStmtEntries))
	}
	timeLineRe := regexp.MustCompile("(?m)^- 导出时间：.*$")
	for name, nodeData := range nodeStmtEntries {
		goData, ok := goStmtEntries[name]
		if !ok {
			t.Errorf("Go statements zip missing entry %q", name)
			continue
		}
		if name == "README.md" {
			normNode := timeLineRe.ReplaceAllString(string(nodeData), "- 导出时间：<TIME>")
			normGo := timeLineRe.ReplaceAllString(string(goData), "- 导出时间：<TIME>")
			if normNode != normGo {
				t.Errorf("README.md differs from Node\n--- Go ---\n%s\n--- Node ---\n%s", normGo, normNode)
			}
			continue
		}
		if !bytes.Equal(goData, nodeData) {
			t.Errorf("statement entry %q differs from Node\n--- Go ---\n%s\n--- Node ---\n%s", name, goData, nodeData)
		}
	}
	for name := range goStmtEntries {
		if _, ok := nodeStmtEntries[name]; !ok {
			t.Errorf("Go statements zip has extra entry %q", name)
		}
	}
}
