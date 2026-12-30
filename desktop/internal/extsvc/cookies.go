// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"ojqacm/desktop/internal/store"
)

/* ---------------- 浏览器 Cookie 自动读取（Windows，对应 lib/external.js 尾段） ---------------- */

type browserRoot struct {
	name string
	root string
}

type browserProfile struct {
	profile string
	cookies string
}

type cookiePair struct {
	name  string
	value string
}

type autoCookieBest struct {
	count   int
	browser string
	profile string
	cookie  string
}

var profileDirRe = regexp.MustCompile("^Profile \\d+$")

// AutoCookies 对应 Node 版 external.autoCookies(site)：
// 发现 Edge/Chrome 的浏览器 profile，只读解析 Cookies SQLite，DPAPI 解密密钥、AES-256-GCM 解密 Cookie，
// 成功后通过 st.Update 写入 store cookies 并 Save("cookies")。
func AutoCookies(st *store.Store, site string) (map[string]any, error) {
	if !cookiesPlatformSupported() {
		return nil, errors.New("自动读取 Cookie 目前仅支持 Windows（Chrome / Edge）。请手动粘贴 Cookie。")
	}
	if SiteMeta[site] == nil {
		return nil, errors.New("不支持的站点: " + site)
	}
	if st == nil {
		return nil, errors.New("store 未初始化")
	}
	roots := browserRoots()
	if len(roots) == 0 {
		return nil, errors.New("未找到 Chrome / Edge 的浏览器数据目录")
	}
	var best *autoCookieBest
	v20Hit := false
	failures := []string{}

	for _, br := range roots {
		key, err := getBrowserKey(br.root)
		if err != nil {
			failures = append(failures, br.name+": "+err.Error())
			continue
		}
		for _, prof := range listProfiles(br.root) {
			pairs, v20, count, err := scanProfileCookies(prof.cookies, key, site)
			if v20 {
				v20Hit = true
			}
			if err != nil {
				failures = append(failures, br.name+"/"+prof.profile+": "+err.Error())
				continue
			}
			if count > 0 && (best == nil || count > best.count) {
				parts := make([]string, 0, len(pairs))
				for _, p := range pairs {
					parts = append(parts, p.name+"="+p.value)
				}
				best = &autoCookieBest{
					count:   count,
					browser: br.name,
					profile: prof.profile,
					cookie:  strings.Join(parts, "; "),
				}
			}
		}
	}

	if best == nil {
		if v20Hit {
			return nil, errors.New("浏览器使用了 App-Bound 加密（v20 Cookie），无法自动解密。请手动粘贴 Cookie。")
		}
		msg := "未能从浏览器读取到该站点的 Cookie。"
		if len(failures) > 0 {
			msg += "（" + failures[0] + "）"
		} else {
			msg += "请确认已在浏览器中登录该站点。"
		}
		return nil, errors.New(msg)
	}
	cookie := best.cookie
	if len(cookie) > 20000 {
		cookie = cookie[:20000]
	}
	savedAt := store.NowISO()
	source := "auto:" + best.browser + "/" + best.profile
	err := st.Update(func(s *store.State) error {
		if s.Cookies == nil {
			s.Cookies = map[string]any{}
		}
		s.Cookies[site] = map[string]any{
			"cookie":  cookie,
			"savedAt": savedAt,
			"source":  source,
		}
		return s.Save("cookies")
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"site":         site,
		"count":        best.count,
		"browser":      best.browser,
		"profile":      best.profile,
		"cookieLength": len(cookie),
		"savedAt":      savedAt,
	}, nil
}

// scanProfileCookies 复制 Cookies 数据库（含 -wal/-shm，避免占用浏览器锁）到临时目录后读取并解密。
func scanProfileCookies(srcPath string, key []byte, site string) (pairs []cookiePair, v20 bool, count int, err error) {
	tmpDir, err := os.MkdirTemp("", "ojq-ck-")
	if err != nil {
		return nil, false, 0, err
	}
	defer os.RemoveAll(tmpDir)
	dst := filepath.Join(tmpDir, "Cookies")
	if err := copyFile(srcPath, dst); err != nil {
		return nil, false, 0, err
	}
	for _, suffix := range []string{"-wal", "-shm"} {
		src := srcPath + suffix
		if _, serr := os.Stat(src); serr == nil {
			_ = copyFile(src, dst+suffix)
		}
	}
	dbData, err := os.ReadFile(dst)
	if err != nil {
		return nil, false, 0, err
	}
	var walData []byte
	if b, werr := os.ReadFile(dst + "-wal"); werr == nil {
		walData = b
	}
	rows, err := readCookieRows(dbData, walData)
	if err != nil {
		return nil, false, 0, err
	}
	index := map[string]int{}
	nowMS := float64(time.Now().UnixMilli())
	for _, row := range rows {
		if !matchDomain(row.hostKey, site) {
			continue
		}
		if row.nameMissing {
			continue
		}
		if row.expiresUTC > 0 {
			expMs := row.expiresUTC/1000 - 11644473600000
			if expMs < nowMS {
				continue
			}
		}
		val, isV20 := decryptCookieValue(row.value, row.encryptedValue, key)
		if isV20 {
			v20 = true
			continue
		}
		if val == "" {
			continue
		}
		if i, ok := index[row.name]; ok {
			pairs[i].value = val
		} else {
			index[row.name] = len(pairs)
			pairs = append(pairs, cookiePair{name: row.name, value: val})
		}
		count++
	}
	return pairs, v20, count, nil
}

// decryptCookieValue 对应 Node 版 decryptCookieValue(value, encrypted, key)。
// 返回 (明文, 是否命中 v20 App-Bound 加密)。
func decryptCookieValue(value string, encrypted []byte, key []byte) (string, bool) {
	if value != "" {
		return value, false
	}
	if len(encrypted) == 0 || len(encrypted) < 3 {
		return "", false
	}
	prefix := string(encrypted[:3])
	if prefix == "v20" {
		return "", true
	}
	if prefix == "v10" || prefix == "v11" {
		if len(encrypted) < 3+12+16 {
			return "", false
		}
		iv := encrypted[3:15]
		tag := encrypted[len(encrypted)-16:]
		data := encrypted[15 : len(encrypted)-16]
		if len(key) != 32 {
			return "", false
		}
		block, err := aes.NewCipher(key)
		if err != nil {
			return "", false
		}
		gcm, err := cipher.NewGCM(block)
		if err != nil {
			return "", false
		}
		ct := make([]byte, 0, len(data)+len(tag))
		ct = append(ct, data...)
		ct = append(ct, tag...)
		plain, err := gcm.Open(nil, iv, ct, nil)
		if err != nil {
			return "", false
		}
		return string(plain), false
	}
	return string(encrypted), false
}

func matchDomain(host, site string) bool {
	domains := siteDomains(site)
	h := strings.TrimPrefix(host, ".")
	for _, d := range domains {
		if h == d || strings.HasSuffix(h, "."+d) {
			return true
		}
	}
	return false
}

// dpapiUnprotect 通过 PowerShell 调用 System.Security.Cryptography.ProtectedData（传 OJQ_B64 环境变量）。
func dpapiUnprotect(b64 string) (string, error) {
	script := "Add-Type -AssemblyName System.Security;\n" +
		"$b=[Convert]::FromBase64String($env:OJQ_B64);\n" +
		"$p=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,\"CurrentUser\");\n" +
		"[Convert]::ToBase64String($p)"
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.Env = append(os.Environ(), "OJQ_B64="+b64)
	hideWindow(cmd)
	out, err := cmd.Output()
	s := strings.TrimSpace(string(out))
	if err != nil || s == "" {
		return "", errors.New("DPAPI 解密失败（PowerShell 不可用或被安全软件拦截）")
	}
	return s, nil
}

func decodeBase64Loose(s string) ([]byte, error) {
	s = strings.TrimSpace(s)
	if b, err := base64.StdEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	if b, err := base64.RawStdEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	if b, err := base64.URLEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	return nil, errors.New("base64 解码失败")
}

func getBrowserKey(root string) ([]byte, error) {
	lsPath := filepath.Join(root, "Local State")
	raw, err := os.ReadFile(lsPath)
	if err != nil {
		return nil, err
	}
	var ls map[string]any
	if err := json.Unmarshal(raw, &ls); err != nil {
		return nil, errors.New("浏览器 Local State 不是有效 JSON")
	}
	osCrypt := asMap(ls["os_crypt"])
	ek := ""
	if osCrypt != nil {
		ek, _ = osCrypt["encrypted_key"].(string)
	}
	if osCrypt == nil || ek == "" {
		return nil, errors.New("浏览器 Local State 中没有加密密钥")
	}
	enc, err := decodeBase64Loose(ek)
	if err != nil {
		return nil, err
	}
	stripped := []byte{}
	if len(enc) > 5 {
		// Chrome 的 encrypted_key 前缀为 "DPAPI"（5 字节），与 Node 版 subarray(5) 一致。
		stripped = enc[5:]
	}
	keyB64, err := dpapiUnprotect(base64.StdEncoding.EncodeToString(stripped))
	if err != nil {
		return nil, err
	}
	return decodeBase64Loose(strings.TrimSpace(keyB64))
}

func browserRoots() []browserRoot {
	local := os.Getenv("LOCALAPPDATA")
	roots := []browserRoot{}
	if local != "" {
		roots = append(roots, browserRoot{name: "Edge", root: filepath.Join(local, "Microsoft", "Edge", "User Data")})
		roots = append(roots, browserRoot{name: "Chrome", root: filepath.Join(local, "Google", "Chrome", "User Data")})
	}
	out := []browserRoot{}
	for _, r := range roots {
		if fi, err := os.Stat(r.root); err == nil && fi.IsDir() {
			out = append(out, r)
		}
	}
	return out
}

func listProfiles(root string) []browserProfile {
	out := []browserProfile{}
	entries, err := os.ReadDir(root)
	if err != nil {
		return out
	}
	for _, e := range entries {
		name := e.Name()
		if name != "Default" && !profileDirRe.MatchString(name) {
			continue
		}
		base := filepath.Join(root, name)
		candidates := []string{
			filepath.Join(base, "Network", "Cookies"),
			filepath.Join(base, "Cookies"),
		}
		for _, p := range candidates {
			if fi, err := os.Stat(p); err == nil && fi.Mode().IsRegular() {
				out = append(out, browserProfile{profile: name, cookies: p})
				break
			}
		}
	}
	return out
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}
