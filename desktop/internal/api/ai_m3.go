// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/scrypt"

	"ojqacm/desktop/internal/judge"
	"ojqacm/desktop/internal/store"
)

type aiProvider struct {
	ID      string
	Name    string
	BaseURL string
	Model   string
}

var aiProviders = []aiProvider{
	{ID: "doubao", Name: "豆包（火山方舟）", BaseURL: "https://ark.cn-beijing.volces.com/api/v3", Model: "doubao-seed-1-6-250615"},
	{ID: "qwen", Name: "千问（百炼）", BaseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1", Model: "qwen-plus"},
	{ID: "yuanbao", Name: "元宝（腾讯混元）", BaseURL: "https://api.hunyuan.cloud.tencent.com/v1", Model: "hunyuan-turbos-latest"},
	{ID: "deepseek", Name: "DeepSeek", BaseURL: "https://api.deepseek.com/v1", Model: "deepseek-chat"},
	{ID: "qianfan", Name: "千帆（百度）", BaseURL: "https://qianfan.baidubce.com/v2", Model: "ernie-4.5-turbo-128k"},
	{ID: "kimi", Name: "Kimi（月之暗面）", BaseURL: "https://api.moonshot.cn/v1", Model: "moonshot-v1-8k"},
}

var aiDirections = []string{"基础语法", "数据结构", "基础算法", "图论", "动态规划", "字符串", "数学", "搜索", "高级数据结构", "综合"}

var (
	aiMasterMu    sync.Mutex
	aiMasterCache = map[string][]byte{}
	aiURLRe       = regexp.MustCompile("(?i)^https?://")
	aiChatEndRe   = regexp.MustCompile("(?i)/chat/completions$")
	aiFenceRe     = regexp.MustCompile("(?i)^\\s*```(?:json)?\\s*")
	aiFenceEndRe  = regexp.MustCompile("(?s)\\s*```\\s*$")
	aiCodeFenceRe = regexp.MustCompile("(?i)^```[A-Za-z+#]*\\s*")
)

func aiProvidersPayload() []any {
	out := make([]any, 0, len(aiProviders))
	for _, p := range aiProviders {
		out = append(out, map[string]any{"id": p.ID, "name": p.Name, "baseUrl": p.BaseURL, "model": p.Model})
	}
	return out
}

func aiProviderOf(id string) aiProvider {
	for _, p := range aiProviders {
		if p.ID == id {
			return p
		}
	}
	return aiProviders[0]
}

func findUserInState(st *store.State, name string) map[string]any {
	for _, u := range st.Users {
		if strVal(u, "name") == name {
			return u
		}
	}
	return nil
}

func (h *Handler) aiRawConfig(name string) map[string]any {
	var out map[string]any
	h.st.View(func(st *store.State) {
		u := findUserInState(st, name)
		if u != nil {
			if ai, ok := u["ai"].(map[string]any); ok {
				out = cloneMapJSON(ai)
			}
		}
	})
	return out
}

func (h *Handler) aiMaskConfig(name string) map[string]any {
	c := h.aiRawConfig(name)
	prov := aiProviders[0]
	if len(c) == 0 {
		return map[string]any{
			"provider": prov.ID, "model": prov.Model, "baseUrl": prov.BaseURL,
			"temperature": 0.3, "hasKey": false, "keyHint": "",
		}
	}
	pid := strVal(c, "provider")
	if pid == "" {
		pid = "doubao"
	}
	p := aiProviderOf(pid)
	model := strVal(c, "model")
	if model == "" {
		model = p.Model
	}
	baseURL := strVal(c, "baseUrl")
	if baseURL == "" {
		baseURL = p.BaseURL
	}
	temp := 0.3
	if v, ok := c["temperature"]; ok && v != nil {
		if f, ok2 := jsNumber(v); ok2 {
			temp = f
		}
	}
	hasKey := false
	if k, ok := c["key"]; ok && k != nil {
		if m, ok2 := k.(map[string]any); ok2 && len(m) > 0 {
			hasKey = true
		} else if _, ok2 := k.(string); ok2 {
			hasKey = truthy(k)
		}
	}
	return map[string]any{
		"provider": pid, "model": model, "baseUrl": baseURL,
		"temperature": temp, "hasKey": hasKey, "keyHint": strVal(c, "keyHint"),
	}
}

func (h *Handler) aiMasterKey() []byte {
	dataDir := h.st.DataDir()
	aiMasterMu.Lock()
	defer aiMasterMu.Unlock()
	if env := os.Getenv("OJ_AI_MASTER_KEY"); env != "" {
		sum := sha256.Sum256([]byte(env))
		return sum[:]
	}
	if k, ok := aiMasterCache[dataDir]; ok && len(k) >= 32 {
		return k[:32]
	}
	fp := filepath.Join(dataDir, "ai-master.key")
	if raw, err := os.ReadFile(fp); err == nil && len(raw) >= 32 {
		k := append([]byte(nil), raw[:32]...)
		aiMasterCache[dataDir] = k
		return k
	}
	k := make([]byte, 32)
	_, _ = rand.Read(k)
	_ = os.MkdirAll(dataDir, 0o755)
	_ = os.WriteFile(fp, k, 0o600)
	_ = os.Chmod(fp, 0o600)
	aiMasterCache[dataDir] = k
	return k
}

func (h *Handler) aiEncryptSecret(value string) map[string]any {
	salt := make([]byte, 16)
	iv := make([]byte, 12)
	_, _ = rand.Read(salt)
	_, _ = rand.Read(iv)
	key, err := scrypt.Key(h.aiMasterKey(), salt, 16384, 8, 1, 32)
	if err != nil {
		return map[string]any{}
	}
	block, _ := aes.NewCipher(key)
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return map[string]any{}
	}
	sealed := gcm.Seal(nil, iv, []byte(value), nil)
	data := sealed[:len(sealed)-16]
	tag := sealed[len(sealed)-16:]
	return map[string]any{
		"v":    1,
		"salt": base64.StdEncoding.EncodeToString(salt),
		"iv":   base64.StdEncoding.EncodeToString(iv),
		"tag":  base64.StdEncoding.EncodeToString(tag),
		"data": base64.StdEncoding.EncodeToString(data),
	}
}

func (h *Handler) aiDecryptSecret(record any) string {
	rec, ok := record.(map[string]any)
	if !ok || rec == nil {
		return ""
	}
	if v, ok2 := jsNumber(rec["v"]); !ok2 || v != 1 {
		return ""
	}
	salt, err1 := base64.StdEncoding.DecodeString(strVal(rec, "salt"))
	iv, err2 := base64.StdEncoding.DecodeString(strVal(rec, "iv"))
	tag, err3 := base64.StdEncoding.DecodeString(strVal(rec, "tag"))
	data, err4 := base64.StdEncoding.DecodeString(strVal(rec, "data"))
	if err1 != nil || err2 != nil || err3 != nil || err4 != nil {
		return ""
	}
	key, err := scrypt.Key(h.aiMasterKey(), salt, 16384, 8, 1, 32)
	if err != nil {
		return ""
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return ""
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return ""
	}
	ct := append(append([]byte(nil), data...), tag...)
	plain, err := gcm.Open(nil, iv, ct, nil)
	if err != nil {
		return ""
	}
	return string(plain)
}

func aiHashKey(value, salt string) string {
	sum := sha256.Sum256([]byte(salt + "\x00" + value))
	return hex.EncodeToString(sum[:])
}

func (h *Handler) aiAllowed(name string) bool {
	return h.users.IsAiAllowed(name)
}

func (h *Handler) aiSaveConfig(name string, body map[string]any) (map[string]any, int, string) {
	if !h.aiAllowed(name) {
		return nil, http.StatusForbidden, "当前账号没有 AI 编题权限，请联系管理员开启"
	}
	rawProvider := "doubao"
	if s, ok := body["provider"].(string); ok && s != "" {
		rawProvider = s
	}
	prov := aiProviderOf(rawProvider)
	if prov.ID != rawProvider {
		return nil, http.StatusBadRequest, "不支持的模型平台"
	}
	model := prov.Model
	if v := jsString(body["model"]); strings.TrimSpace(v) != "" {
		model = jsString(body["model"])
	}
	model = safeStringM3(strings.TrimSpace(model), 200)
	baseURL := prov.BaseURL
	if v := jsString(body["baseUrl"]); strings.TrimSpace(v) != "" {
		baseURL = jsString(body["baseUrl"])
	}
	baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	baseURL = safeStringM3(baseURL, 500)
	if !aiURLRe.MatchString(baseURL) {
		return nil, http.StatusBadRequest, "BaseURL 必须是 http(s) 地址"
	}
	temp := 0.3
	if v, ok := body["temperature"]; ok && v != nil {
		if f, ok2 := jsNumber(v); ok2 {
			temp = f
		} else {
			temp = 0
		}
	}
	if temp < 0 {
		temp = 0
	}
	if temp > 2 {
		temp = 2
	}
	errStatus := 0
	var errMsg string
	err := h.st.Update(func(st *store.State) error {
		user := findUserInState(st, name)
		if user == nil {
			errStatus, errMsg = http.StatusNotFound, "账号不存在"
			return nil
		}
		old, _ := user["ai"].(map[string]any)
		var key any
		hashSalt := ""
		keyHash := ""
		keyHint := ""
		if old != nil {
			if k, ok := old["key"]; ok && k != nil {
				key = k
			}
			hashSalt = strVal(old, "hashSalt")
			keyHash = strVal(old, "keyHash")
			keyHint = strVal(old, "keyHint")
		}
		if truthy(body["clearKey"]) {
			key = nil
			hashSalt = ""
			keyHash = ""
			keyHint = ""
		} else if apiKey, ok := body["apiKey"].(string); ok && strings.TrimSpace(apiKey) != "" {
			raw := strings.TrimSpace(apiKey)
			n := utf8.RuneCountInString(raw)
			if n < 8 || n > 500 {
				errStatus, errMsg = http.StatusBadRequest, "API Key 长度不合法"
				return nil
			}
			key = h.aiEncryptSecret(raw)
			salt := make([]byte, 16)
			_, _ = rand.Read(salt)
			hashSalt = hex.EncodeToString(salt)
			keyHash = aiHashKey(raw, hashSalt)
			r := []rune(raw)
			if len(r) > 4 {
				r = r[len(r)-4:]
			}
			keyHint = "****" + string(r)
		}
		user["ai"] = map[string]any{
			"provider": prov.ID, "model": model, "baseUrl": baseURL, "temperature": temp,
			"key": key, "hashSalt": hashSalt, "keyHash": keyHash, "keyHint": keyHint,
			"updatedAt": store.NowISO(),
		}
		return st.Save("users")
	})
	if err != nil {
		return nil, http.StatusInternalServerError, err.Error()
	}
	if errStatus != 0 {
		return nil, errStatus, errMsg
	}
	return h.aiMaskConfig(name), 0, ""
}

func (h *Handler) aiEffectiveConfig(name string, body map[string]any, requireKey bool) (map[string]any, int, string) {
	saved := h.aiMaskConfig(name)
	c := map[string]any{}
	for k, v := range saved {
		c[k] = v
	}
	for k, v := range body {
		c[k] = v
	}
	pidRaw := jsString(c["provider"])
	if pidRaw == "" {
		pidRaw = "doubao"
	}
	prov := aiProviderOf(pidRaw)
	c["provider"] = prov.ID
	model := jsString(c["model"])
	if model == "" {
		model = prov.Model
	}
	c["model"] = strings.TrimSpace(model)
	baseURL := jsString(c["baseUrl"])
	if baseURL == "" {
		baseURL = prov.BaseURL
	}
	c["baseUrl"] = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	temp := 0.3
	if v, ok := c["temperature"]; ok && v != nil {
		if f, ok2 := jsNumber(v); ok2 {
			temp = f
		} else {
			temp = 0
		}
	}
	if temp < 0 {
		temp = 0
	}
	if temp > 2 {
		temp = 2
	}
	c["temperature"] = temp
	key := ""
	if apiKey, ok := body["apiKey"].(string); ok && strings.TrimSpace(apiKey) != "" {
		key = strings.TrimSpace(apiKey)
	} else {
		raw := h.aiRawConfig(name)
		if raw != nil {
			if k, ok := raw["key"]; ok && k != nil {
				key = h.aiDecryptSecret(k)
			}
		}
	}
	if requireKey && key == "" {
		return nil, http.StatusBadRequest, "尚未保存 API Key"
	}
	c["apiKey"] = key
	return c, 0, ""
}

func aiEndpoint(baseURL string) string {
	base := strings.TrimRight(jsString(baseURL), "/")
	if aiChatEndRe.MatchString(base) {
		return base
	}
	return base + "/chat/completions"
}

func (h *Handler) aiChat(cfg map[string]any, messages []any, maxTokens int, timeoutMs int) (string, int, string) {
	if maxTokens <= 0 {
		maxTokens = 1200
	}
	if timeoutMs <= 0 {
		timeoutMs = 60000
	}
	payload := map[string]any{
		"model":       cfg["model"],
		"messages":    messages,
		"temperature": valueOr(cfg, "temperature", 0.3),
		"max_tokens":  maxTokens,
	}
	body, _ := store.MarshalJSONNoEscape(payload)
	req, err := http.NewRequest(http.MethodPost, aiEndpoint(jsString(cfg["baseUrl"])), strings.NewReader(string(body)))
	if err != nil {
		return "", http.StatusBadGateway, err.Error()
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+jsString(cfg["apiKey"]))
	client := &http.Client{Timeout: time.Duration(timeoutMs) * time.Millisecond}
	resp, err := client.Do(req)
	if err != nil {
		var ne net.Error
		if errors.As(err, &ne) && ne.Timeout() {
			return "", http.StatusGatewayTimeout, "模型请求超时"
		}
		return "", http.StatusBadGateway, err.Error()
	}
	defer resp.Body.Close()
	textBytes, _ := io.ReadAll(resp.Body)
	text := string(textBytes)
	var data map[string]any
	_ = json.Unmarshal(textBytes, &data)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		msg := ""
		if data != nil {
			if em, ok := data["error"].(map[string]any); ok {
				m := jsString(em["message"])
				if m == "" {
					m = jsString(em["code"])
				}
				msg = m
			}
			if msg == "" {
				msg = jsString(data["message"])
			}
		}
		if msg == "" {
			msg = safeStringM3(text, 500)
		}
		if msg == "" {
			msg = "HTTP " + http.StatusText(resp.StatusCode)
			_ = msg
			msg = "HTTP " + itoa(resp.StatusCode)
		}
		return "", http.StatusBadGateway, "模型请求失败：" + msg
	}
	content := ""
	if data != nil {
		if choices, ok := data["choices"].([]any); ok && len(choices) > 0 {
			if first, ok := choices[0].(map[string]any); ok {
				if msg, ok := first["message"].(map[string]any); ok {
					content = jsString(msg["content"])
				}
			}
		}
	}
	return content, 0, ""
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	b := make([]byte, 0, 10)
	for n > 0 {
		b = append([]byte{byte('0' + n%10)}, b...)
		n /= 10
	}
	if neg {
		b = append([]byte{'-'}, b...)
	}
	return string(b)
}

func aiExtractJSON(text string) (map[string]any, error) {
	s := strings.TrimSpace(text)
	s = aiFenceRe.ReplaceAllString(s, "")
	s = aiFenceEndRe.ReplaceAllString(s, "")
	start := strings.Index(s, "{")
	end := strings.LastIndex(s, "}")
	if start < 0 || end <= start {
		return nil, errors.New("模型没有返回 JSON 题目数据")
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(s[start:end+1]), &out); err != nil {
		return nil, err
	}
	return out, nil
}

func aiCleanCode(code string) string {
	s := aiCodeFenceRe.ReplaceAllString(code, "")
	s = aiFenceEndRe.ReplaceAllString(s, "")
	return strings.TrimSpace(s)
}

func (h *Handler) aiTestConnection(name string, body map[string]any) (map[string]any, int, string) {
	if !h.aiAllowed(name) {
		return nil, http.StatusForbidden, "当前账号没有 AI 编题权限，请联系管理员开启"
	}
	cfg, status, msg := h.aiEffectiveConfig(name, body, true)
	if status != 0 {
		return nil, status, msg
	}
	reply, status, msg := h.aiChat(cfg, []any{map[string]any{"role": "user", "content": "只回复 OK"}}, 8, 30000)
	if status != 0 {
		return nil, status, msg
	}
	return map[string]any{
		"ok": true, "reply": safeStringM3(reply, 80),
		"provider": cfg["provider"], "model": cfg["model"],
	}, 0, ""
}

func (h *Handler) aiVerifyWithJudge(generated map[string]any) (map[string]any, int, string) {
	ref, _ := generated["reference"].(map[string]any)
	lang := "cpp"
	if l, _ := ref["language"].(string); l == "c" || l == "cpp" || l == "python" || l == "java" {
		lang = l
	}
	code := aiCleanCode(jsString(ref["code"]))
	if code == "" {
		return nil, http.StatusBadGateway, "模型没有提供参考程序，无法验证测试点"
	}
	testsIn := asAnySlice(generated["tests"])
	tests := make([]map[string]any, 0, len(testsIn))
	for _, tAny := range testsIn {
		t, _ := tAny.(map[string]any)
		tests = append(tests, map[string]any{
			"input":  jsString(t["input"]),
			"output": jsString(t["output"]),
			"points": 5,
		})
	}
	title := jsString(generated["title"])
	if title == "" {
		title = "AI 题目"
	}
	problem := map[string]any{
		"id": "AI-VERIFY", "title": title,
		"timeLimit": 2000, "memoryLimit": 256, "stackLimitKB": 0,
		"tests": tests, "runTests": tests, "samples": []any{},
		"judgeType": "normal", "strictOutput": false, "specialJudge": nil,
	}
	if h.judge == nil {
		return nil, http.StatusServiceUnavailable, "判题器不可用"
	}
	std := ""
	if lang == "cpp" {
		std = "gnu++17"
	} else if lang == "java" {
		std = "17"
	}
	result := h.judge.RunOnce(&judge.RunPayload{Problem: problem, RunTests: tests, Lang: lang, Std: std, Code: code, O2: false})
	if result == nil {
		return nil, http.StatusBadGateway, "参考程序编译失败：未知错误"
	}
	if okVal, has := result["ok"]; has && !truthy(okVal) {
		ce := jsString(result["compileError"])
		if ce == "" {
			ce = "未知错误"
		}
		return nil, http.StatusBadGateway, "参考程序编译失败：" + ce
	}
	cases := asAnySlice(result["cases"])
	for i, cAny := range cases {
		c, _ := cAny.(map[string]any)
		st := jsString(c["status"])
		if st != "ac" && st != "ok" {
			idx := i + 1
			if v, ok := jsNumber(c["index"]); ok && v != 0 {
				idx = int(v)
			}
			if st == "" {
				st = "WA"
			}
			return nil, http.StatusBadGateway, "参考程序未通过测试点 " + itoa(idx) + "：" + st
		}
	}
	return map[string]any{"backend": jsString(result["judgedBy"]), "count": len(tests)}, 0, ""
}

func aiSamplesFromTests(tests []map[string]any, limit int, note string) []any {
	out := []any{}
	for i, t := range tests {
		if i >= limit {
			break
		}
		out = append(out, map[string]any{"input": t["input"], "output": t["output"], "note": note})
	}
	return out
}

func (h *Handler) aiGenerateTests(name string, body map[string]any) (map[string]any, int, string) {
	if !h.aiAllowed(name) {
		return nil, http.StatusForbidden, "当前账号没有 AI 编题权限，请联系管理员开启"
	}
	cfg, status, msg := h.aiEffectiveConfig(name, map[string]any{}, true)
	if status != 0 {
		return nil, status, msg
	}
	p := mapVal(body["problem"])
	title := safeStringM3(jsString(p["title"]), 200)
	if title == "" {
		title = "未命名题目"
	}
	description := safeStringM3(jsString(p["description"]), 20000)
	inputFormat := safeStringM3(jsString(p["inputFormat"]), 5000)
	outputFormat := safeStringM3(jsString(p["outputFormat"]), 5000)
	samplesLine := ""
	if samplesIn, ok := p["samples"].([]any); ok && len(samplesIn) > 0 {
		if len(samplesIn) > 5 {
			samplesIn = samplesIn[:5]
		}
		samples := make([]any, 0, len(samplesIn))
		for _, sAny := range samplesIn {
			s, _ := sAny.(map[string]any)
			samples = append(samples, map[string]any{
				"input":  safeStringM3(jsString(s["input"]), 20000),
				"output": safeStringM3(jsString(s["output"]), 20000),
			})
		}
		b, _ := store.MarshalJSONNoEscape(samples)
		samplesLine = "已有样例：" + string(b)
	}
	custom := safeStringM3(strings.TrimSpace(jsString(body["custom"])), 200)
	if strings.TrimSpace(title) == "" || strings.TrimSpace(description) == "" {
		return nil, http.StatusBadGateway, "题目缺少标题或题面，无法生成测试点"
	}
	system := "你是严谨的中文算法竞赛出题人。只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。"
	lines := []string{
		"请为下面已有题目生成恰好 20 个测试点，并给出一个能通过全部测试点的 C++17 参考程序。",
		"题目：" + title,
		"题面：" + description,
	}
	if inputFormat != "" {
		lines = append(lines, "输入格式："+inputFormat)
	}
	if outputFormat != "" {
		lines = append(lines, "输出格式："+outputFormat)
	}
	if samplesLine != "" {
		lines = append(lines, samplesLine)
	}
	if custom != "" {
		lines = append(lines, "补充要求："+custom)
	}
	lines = append(lines,
		"输出 JSON 字段：tests（数组，恰好20项，每项 {input, output}）；reference（{language:\"cpp\", code:\"完整 C++17 参考程序，从 stdin 读入并输出标准答案\"}）。",
		"测试点要覆盖普通值、边界值、极限值；输入输出均用字符串保存，末尾带换行。",
		"不要输出 JSON 外的任何文字。",
	)
	userMsg := strings.Join(lines, "\n")
	text, status, msg := h.aiChat(cfg, []any{
		map[string]any{"role": "system", "content": system},
		map[string]any{"role": "user", "content": userMsg},
	}, 16000, 120000)
	if status != 0 {
		return nil, status, msg
	}
	data, err := aiExtractJSON(text)
	if err != nil {
		return nil, http.StatusBadGateway, err.Error()
	}
	rawTests, ok := data["tests"].([]any)
	if !ok || len(rawTests) != 20 {
		return nil, http.StatusBadGateway, "模型返回的不是 20 个测试点"
	}
	testsWithIdx := make([]map[string]any, 0, 20)
	testsOut := make([]any, 0, 20)
	for i, tAny := range rawTests {
		t, _ := tAny.(map[string]any)
		in := jsString(t["input"])
		out := jsString(t["output"])
		if in == "" && out == "" {
			return nil, http.StatusBadGateway, "模型返回了空测试点"
		}
		testsWithIdx = append(testsWithIdx, map[string]any{"input": in, "output": out, "points": 5, "index": i + 1})
		testsOut = append(testsOut, map[string]any{"input": in, "output": out, "points": 5})
	}
	ref, _ := data["reference"].(map[string]any)
	if ref == nil {
		ref = map[string]any{}
	}
	verification, status, msg := h.aiVerifyWithJudge(map[string]any{
		"title": title, "tests": testsWithIdx, "reference": ref,
	})
	if status != 0 {
		return nil, status, msg
	}
	return map[string]any{
		"ok": true, "tests": testsOut,
		"samples":      aiSamplesFromTests(testsWithIdx, 2, "AI 生成样例"),
		"verification": verification,
		"provider":     cfg["provider"], "model": cfg["model"],
	}, 0, ""
}

func (h *Handler) aiGenerateProblem(name string, body map[string]any) (map[string]any, int, string) {
	if !h.aiAllowed(name) {
		return nil, http.StatusForbidden, "当前账号没有 AI 编题权限，请联系管理员开启"
	}
	cfg, status, msg := h.aiEffectiveConfig(name, map[string]any{}, true)
	if status != 0 {
		return nil, status, msg
	}
	direction := safeStringM3(jsString(body["direction"]), 40)
	if direction == "" {
		direction = "综合"
	}
	custom := safeStringM3(strings.TrimSpace(jsString(body["customDirection"])), 100)
	stars := 0
	if f, ok := jsNumber(body["difficultyStars"]); ok && f == f {
		stars = int(f + 0.5)
	} else {
		stars = 0
	}
	if stars < 0 {
		stars = 0
	}
	if stars > 5 {
		stars = 5
	}
	system := "你是严谨的中文算法竞赛出题人。只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。"
	lines := []string{
		"请生成一道原创算法题。",
		"方向：" + direction + map[bool]string{true: "；补充方向：" + custom, false: ""}[custom != ""],
		"难度：" + itoa(stars) + " 星（0 最简单，5 最难）。",
		"必须包含基础知识点与基础/拔高算法，避免与常见入门题简单重复。",
		"输出 JSON 字段：title, description, inputFormat, outputFormat, hint, tags(数组), knowledge(数组), difficultyStars(0-5), tests(数组，恰好20项，每项 {input, output})。",
		"输入输出均用字符串保存，末尾带换行；20 个测试点要覆盖普通值、边界值、极限值。",
		"再输出 reference：{language:\"cpp\", code:\"完整 C++17 参考程序，从 stdin 读入并输出标准答案\"}。",
		"描述与格式用 Markdown；不要在 JSON 外写任何文字。",
	}
	text, status, msg := h.aiChat(cfg, []any{
		map[string]any{"role": "system", "content": system},
		map[string]any{"role": "user", "content": strings.Join(lines, "\n")},
	}, 16000, 120000)
	if status != 0 {
		return nil, status, msg
	}
	data, err := aiExtractJSON(text)
	if err != nil {
		return nil, http.StatusBadGateway, err.Error()
	}
	rawTests, okT := data["tests"].([]any)
	titleRaw := jsString(data["title"])
	if titleRaw == "" || !okT || len(rawTests) != 20 {
		return nil, http.StatusBadGateway, "模型返回的题目缺少标题或不是 20 个测试点"
	}
	tests := make([]map[string]any, 0, 20)
	testsOut := make([]any, 0, 20)
	for i := 0; i < 20; i++ {
		t, _ := rawTests[i].(map[string]any)
		in := jsString(t["input"])
		out := jsString(t["output"])
		if in == "" && out == "" {
			return nil, http.StatusBadGateway, "存在空测试点"
		}
		tests = append(tests, map[string]any{"input": in, "output": out, "points": 5})
		testsOut = append(testsOut, tests[len(tests)-1])
	}
	tags := []any{}
	if arr, ok := data["tags"].([]any); ok {
		for _, x := range arr {
			if len(tags) >= 20 {
				break
			}
			tags = append(tags, jsString(x))
		}
	}
	knowledge := []any{}
	if arr, ok := data["knowledge"].([]any); ok {
		for _, x := range arr {
			if len(knowledge) >= 20 {
				break
			}
			knowledge = append(knowledge, jsString(x))
		}
	}
	title := safeStringM3(titleRaw, 200)
	ref, _ := data["reference"].(map[string]any)
	if ref == nil {
		ref = map[string]any{}
	}
	verification, status, msg := h.aiVerifyWithJudge(map[string]any{
		"title": title, "tests": tests, "reference": ref,
	})
	if status != 0 {
		return nil, status, msg
	}
	generated := map[string]any{
		"title":           title,
		"description":     jsString(data["description"]),
		"inputFormat":     jsString(data["inputFormat"]),
		"outputFormat":    jsString(data["outputFormat"]),
		"hint":            jsString(data["hint"]),
		"tags":            tags,
		"knowledge":       knowledge,
		"difficultyStars": stars,
		"samples":         aiSamplesFromTests(tests, 2, "AI 样例"),
		"tests":           testsOut,
	}
	return map[string]any{
		"ok": true, "problem": generated, "verification": verification,
		"provider": cfg["provider"], "model": cfg["model"],
	}, 0, ""
}
