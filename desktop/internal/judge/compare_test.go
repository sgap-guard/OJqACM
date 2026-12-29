// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"math"
	"testing"
)

func TestCompareOutputLoose(t *testing.T) {
	cases := []struct {
		name     string
		actual   string
		expected string
		strict   bool
		want     string
		diffLine int
	}{
		{"trailing-space-ac", "1 2 3\n", "1 2 3", false, "ac", 0},
		{"trailing-space-pe-strict", "1 2 3\n", "1 2 3", true, "pe", 2},
		{"newline-diff-pe", "1 2\n3", "1 2 3\n", false, "pe", 1},
		{"wrong-wa", "1 2 4\n", "1 2 3\n", false, "wa", 1},
		{"crlf-ac", "1\r\n2\r\n", "1\n2\n", false, "ac", 0},
		{"extra-blank-ac", "a\n\n\n", "a", false, "ac", 0},
		{"extra-blank-pe-strict", "a\n\n", "a", true, "pe", 2},
		{"empty-both-ac", "", "", false, "ac", 0},
	}
	for _, c := range cases {
		status, diff := compareOutput(c.actual, c.expected, c.strict)
		if status != c.want {
			t.Errorf("%s: status=%s want %s", c.name, status, c.want)
		}
		if c.diffLine > 0 {
			if diff == nil {
				t.Errorf("%s: expected diff, got nil", c.name)
			} else if got := asInt(diff["line"], 0); got != c.diffLine {
				t.Errorf("%s: diff.line=%d want %d", c.name, got, c.diffLine)
			}
		}
		if c.want == "ac" && diff != nil {
			t.Errorf("%s: ac should have nil diff", c.name)
		}
	}
}

func TestMakeDiffContext(t *testing.T) {
	actual := "a\nb\nc\nd\ne\nf\ng\nh\n"
	expected := "a\nb\nc\nd\nX\nf\ng\nh\n"
	status, diff := compareOutput(actual, expected, false)
	if status != "wa" {
		t.Fatalf("status=%s", status)
	}
	if asInt(diff["line"], 0) != 5 {
		t.Fatalf("line=%v", diff["line"])
	}
	if diff["expected"] != "X" || diff["actual"] != "e" {
		t.Fatalf("expected/actual = %v/%v", diff["expected"], diff["actual"])
	}
	ctx, _ := diff["expectedCtx"].([]map[string]any)
	if len(ctx) != 5 {
		t.Fatalf("ctx len=%d want 5", len(ctx))
	}
	first := ctx[0]
	if asInt(first["no"], 0) != 3 || first["text"] != "c" {
		t.Fatalf("ctx[0]=%v", first)
	}
}

func TestDistributePoints(t *testing.T) {
	tests := []map[string]any{
		{"input": "1"}, {"input": "2"}, {"input": "3"},
	}
	got := distributePoints(tests)
	want := []int{34, 33, 33}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("points=%v want %v", got, want)
		}
	}
	tests[1]["points"] = 20.0
	got = distributePoints(tests)
	if got[0] != 34 || got[1] != 20 || got[2] != 33 {
		t.Fatalf("with explicit points=%v", got)
	}
}

func TestFloatCompare(t *testing.T) {
	status, msg := floatCompare("1.0000001", "1.0", 1e-6, true)
	if status != "ac" {
		t.Fatalf("within eps status=%s msg=%s", status, msg)
	}
	status, msg = floatCompare("1.01", "1.0", 1e-6, true)
	if status != "wa" || msg == "" {
		t.Fatalf("outside eps status=%s msg=%s", status, msg)
	}
	if want := "第 1 项超出误差：期望 1.0，实际 1.01（允许误差 2.00e-6）"; msg != want {
		t.Fatalf("msg=%q want %q", msg, want)
	}
	status, _ = floatCompare("1 2", "1 2 3", 1e-6, true)
	if status != "wa" {
		t.Fatalf("count mismatch status=%s", status)
	}
	status, _ = floatCompare("abc", "abd", 1e-6, true)
	if status != "wa" {
		t.Fatalf("string mismatch status=%s", status)
	}
	status, _ = floatCompare("1.5", "1.5", 0, false)
	if status != "ac" {
		t.Fatalf("equal status=%s", status)
	}
}

func TestJsToExponential(t *testing.T) {
	if got := jsToExponential(1e-6, 2); got != "1.00e-6" {
		t.Fatalf("got %s", got)
	}
	if got := jsToExponential(1.23e-24, 2); got != "1.23e-24" {
		t.Fatalf("got %s", got)
	}
	if got := jsToExponential(2.5, 2); got != "2.50e+0" {
		t.Fatalf("got %s", got)
	}
}

func TestClampEps(t *testing.T) {
	if v := clampEpsValue(nil, false); v != 1e-6 {
		t.Fatalf("absent=%v", v)
	}
	if v := clampEpsValue(-1.0, true); v != 1e-6 {
		t.Fatalf("neg=%v", v)
	}
	if v := clampEpsValue(0.5, true); v != 0.5 {
		t.Fatalf("0.5=%v", v)
	}
	if v := clampEpsValue(5.0, true); v != 1 {
		t.Fatalf("clamp high=%v", v)
	}
	if v := clampEpsValue(0.0, true); math.Abs(v-1e-12) > 1e-20 {
		t.Fatalf("zero=%v", v)
	}
}

func TestDecodeBuffer(t *testing.T) {
	if got := decodeBuffer([]byte("中文 UTF-8")); got != "中文 UTF-8" {
		t.Fatalf("utf8=%q", got)
	}
	// GB18030 编码的「中文」：D6 D0 CE C4
	gbk := []byte{0xD6, 0xD0, 0xCE, 0xC4}
	if got := decodeBuffer(gbk); got != "中文" {
		t.Fatalf("gb18030=%q", got)
	}
}

func TestIsDebianFamilyByRelease(t *testing.T) {
	if !isDebianFamilyByRelease("ID=ubuntu\n", false, false) {
		t.Fatal("ubuntu should be debian family")
	}
	if !isDebianFamilyByRelease("ID=linuxmint\nID_LIKE=ubuntu\n", false, false) {
		t.Fatal("linuxmint should be debian family")
	}
	if isDebianFamilyByRelease("ID=fedora\n", false, false) {
		t.Fatal("fedora should not be debian family")
	}
	if !isDebianFamilyByRelease("ID=foo\n", true, true) {
		t.Fatal("dpkg + debian_version fallback should match")
	}
}

func TestNormalizeSpecial(t *testing.T) {
	n := normalizeSpecial(map[string]any{"mode": "code", "lang": "python", "eps": 0.01, "code": "x"})
	if n["mode"] != "code" || n["lang"] != "python" || n["eps"] != 0.01 || n["code"] != "x" {
		t.Fatalf("normalized=%v", n)
	}
	n = normalizeSpecial(map[string]any{"mode": "weird"})
	if n["mode"] != "float" || n["lang"] != "cpp" || n["eps"] != 1e-6 {
		t.Fatalf("defaults=%v", n)
	}
}

func TestClassifyMeta(t *testing.T) {
	opt := boxExecOpts{timeMs: 1000, cgMemKB: 256 * 1024}
	st, msg := classifyMeta(map[string]string{"status": "TO", "time": "1.001"}, false, opt)
	if st != "tle" || msg != "运行超时（限制 1000 ms）" {
		t.Fatalf("TO => %s %s", st, msg)
	}
	st, _ = classifyMeta(map[string]string{"status": "SG", "message": "Caught signal 11"}, false, opt)
	if st != "re" {
		t.Fatalf("SG segv => %s", st)
	}
	st, _ = classifyMeta(map[string]string{"status": "SG", "message": "Memory limit exceeded", "max-rss": "300000"}, false, opt)
	if st != "mle" {
		t.Fatalf("SG mem => %s", st)
	}
	st, msg = classifyMeta(map[string]string{"status": "RE", "exitcode": "1", "message": "exited with code 1"}, false, opt)
	if st != "re" || msg != "运行错误（退出码 1）：exited with code 1" {
		t.Fatalf("RE => %s %s", st, msg)
	}
	st, _ = classifyMeta(map[string]string{"status": "OK", "exitcode": "0"}, false, opt)
	if st != "ok" {
		t.Fatalf("OK => %s", st)
	}
}
