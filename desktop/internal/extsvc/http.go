// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"time"
)

const (
	defaultUA        = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
	defaultRedirects = 5
)

type httpResponse struct {
	Status int
	Header http.Header
	Body   []byte
}

var sharedTransport = func() *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	// 由本包按 Content-Encoding 手动解压，与 Node 版行为一致（Go 标准库不支持 brotli，请求时不声明 br）。
	t.DisableCompression = true
	return t
}()

var sharedHTTPClient = &http.Client{
	Timeout: 25 * time.Second,
	Transport: sharedTransport,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		return http.ErrUseLastResponse
	},
}

func isRedirectStatus(code int) bool {
	switch code {
	case 301, 302, 303, 307, 308:
		return true
	}
	return false
}

func isTimeoutErr(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	var ne net.Error
	if errors.As(err, &ne) && ne.Timeout() {
		return true
	}
	return false
}

func decompressBody(body []byte, enc string) []byte {
	switch strings.ToLower(strings.TrimSpace(enc)) {
	case "gzip":
		zr, err := gzip.NewReader(bytes.NewReader(body))
		if err != nil {
			return body
		}
		defer zr.Close()
		out, err := io.ReadAll(zr)
		if err != nil {
			return body
		}
		return out
	case "deflate":
		// Node 用 zlib.inflateSync（zlib 包装）；个别站点发裸 deflate，失败后再尝试 flate 原始流。
		if zr, err := zlib.NewReader(bytes.NewReader(body)); err == nil {
			out, err2 := io.ReadAll(zr)
			zr.Close()
			if err2 == nil {
				return out
			}
		}
		fr := flate.NewReader(bytes.NewReader(body))
		out, err := io.ReadAll(fr)
		fr.Close()
		if err != nil {
			return body
		}
		return out
	}
	return body
}

// httpGet 等价于 Node 的 httpGet(url, headers, redirects)。
func httpGet(rawURL string, headers map[string]string, redirects int) (*httpResponse, error) {
	current := rawURL
	first := true
	for {
		u, err := url.Parse(current)
		if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
			if first {
				return nil, errors.New("无效的 URL: " + rawURL)
			}
			return nil, errors.New("重定向地址无效")
		}
		first = false
		req, err := http.NewRequest(http.MethodGet, u.String(), nil)
		if err != nil {
			return nil, errors.New("无效的 URL: " + rawURL)
		}
		req.Header.Set("User-Agent", defaultUA)
		req.Header.Set("Accept", "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8")
		req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
		req.Header.Set("Accept-Encoding", "gzip, deflate")
		for k, v := range headers {
			if v == "" {
				continue
			}
			req.Header.Set(k, v)
		}
		resp, err := sharedHTTPClient.Do(req)
		if err != nil {
			if isTimeoutErr(err) {
				return nil, errors.New("请求超时（25 秒）")
			}
			return nil, err
		}
		body, err := io.ReadAll(resp.Body)
		resp.Body.Close()
		if err != nil {
			if isTimeoutErr(err) {
				return nil, errors.New("请求超时（25 秒）")
			}
			return nil, err
		}
		body = decompressBody(body, resp.Header.Get("Content-Encoding"))
		loc := resp.Header.Get("Location")
		if isRedirectStatus(resp.StatusCode) && loc != "" && redirects > 0 {
			base, err := url.Parse(current)
			if err != nil {
				return nil, errors.New("重定向地址无效")
			}
			ref, err := url.Parse(loc)
			if err != nil {
				return nil, errors.New("重定向地址无效")
			}
			current = base.ResolveReference(ref).String()
			redirects--
			continue
		}
		return &httpResponse{Status: resp.StatusCode, Header: resp.Header, Body: body}, nil
	}
}

// cookieJar 保留插入顺序（与 JS 对象键顺序一致）并保证并发安全（洛谷题单并发抓题共用）。
type cookieJar struct {
	mu   sync.Mutex
	keys []string
	vals map[string]string
}

func newCookieJar() *cookieJar {
	return &cookieJar{vals: map[string]string{}}
}

// setLocked 需在持有 mu 时调用。
func (j *cookieJar) setLocked(k, v string) {
	if j.vals == nil {
		j.vals = map[string]string{}
	}
	if _, ok := j.vals[k]; !ok {
		j.keys = append(j.keys, k)
	}
	j.vals[k] = v
}

var trailingCookieSemicolonRe = regexp.MustCompile(`;\s*$`)

func cookieJarHeader(headers map[string]string, jar *cookieJar) string {
	base := ""
	if headers != nil {
		base = trailingCookieSemicolonRe.ReplaceAllString(headers["Cookie"], "")
	}
	extra := ""
	if jar != nil {
		jar.mu.Lock()
		var sb strings.Builder
		for i, k := range jar.keys {
			if i > 0 {
				sb.WriteString("; ")
			}
			sb.WriteString(k)
			sb.WriteByte('=')
			sb.WriteString(jar.vals[k])
		}
		jar.mu.Unlock()
		extra = sb.String()
	}
	parts := make([]string, 0, 2)
	if base != "" {
		parts = append(parts, base)
	}
	if extra != "" {
		parts = append(parts, extra)
	}
	return strings.Join(parts, "; ")
}

func collectSetCookies(jar *cookieJar, setCookies []string) {
	if jar == nil {
		return
	}
	jar.mu.Lock()
	defer jar.mu.Unlock()
	for _, raw := range setCookies {
		first := raw
		if i := strings.Index(first, ";"); i >= 0 {
			first = first[:i]
		}
		eq := strings.Index(first, "=")
		if eq > 0 {
			jar.setLocked(strings.TrimSpace(first[:eq]), strings.TrimSpace(first[eq+1:]))
		}
	}
}

// httpGetJar 跟随重定向并保留 Set-Cookie（洛谷会先下发 C3VK）。
func httpGetJar(rawURL string, headers map[string]string, jar *cookieJar) (*httpResponse, error) {
	if jar == nil {
		jar = newCookieJar()
	}
	current := rawURL
	for i := 0; i < 8; i++ {
		merged := cloneHeaders(headers)
		if cookie := cookieJarHeader(headers, jar); cookie != "" {
			merged["Cookie"] = cookie
		}
		res, err := httpGet(current, merged, 0)
		if err != nil {
			return nil, err
		}
		collectSetCookies(jar, res.Header.Values("Set-Cookie"))
		loc := res.Header.Get("Location")
		if isRedirectStatus(res.Status) && loc != "" {
			base, err1 := url.Parse(current)
			ref, err2 := url.Parse(loc)
			if err1 != nil || err2 != nil {
				return nil, errors.New("重定向地址无效")
			}
			current = base.ResolveReference(ref).String()
			continue
		}
		return res, nil
	}
	return nil, errors.New("重定向次数过多")
}

// mapLimit 与 Node 版 mapLimit 语义一致：最多 limit 个并发任务，按原始下标回填结果，遇首个错误即停止调度并返回错误。
func mapLimit[T any, R any](items []T, limit int, fn func(item T, index int) (R, error)) ([]R, error) {
	out := make([]R, len(items))
	if len(items) == 0 {
		return out, nil
	}
	n := limit
	if n < 1 {
		n = 1
	}
	if n > len(items) {
		n = len(items)
	}
	var mu sync.Mutex
	var firstErr error
	var wg sync.WaitGroup
	cursor := 0
	worker := func() {
		defer wg.Done()
		for {
			mu.Lock()
			if firstErr != nil || cursor >= len(items) {
				mu.Unlock()
				return
			}
			i := cursor
			cursor++
			mu.Unlock()
			r, err := fn(items[i], i)
			if err != nil {
				mu.Lock()
				if firstErr == nil {
					firstErr = err
				}
				mu.Unlock()
				return
			}
			out[i] = r
		}
	}
	wg.Add(n)
	for i := 0; i < n; i++ {
		go worker()
	}
	wg.Wait()
	if firstErr != nil {
		return nil, firstErr
	}
	return out, nil
}
