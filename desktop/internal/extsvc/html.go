// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package extsvc

import (
	"regexp"
	"strconv"
	"strings"
)

var (
	scriptRe        = regexp.MustCompile("(?i)<script[\\s\\S]*?</script>")
	styleRe         = regexp.MustCompile("(?i)<style[\\s\\S]*?</style>")
	preRe           = regexp.MustCompile("(?i)<pre[^>]*>([\\s\\S]*?)</pre>")
	codeRe          = regexp.MustCompile("(?i)<code[^>]*>([\\s\\S]*?)</code>")
	headingOpenRe   = regexp.MustCompile("(?i)<h([1-6])[^>]*>")
	headingCloseRes = [7]*regexp.Regexp{
		nil,
		regexp.MustCompile("(?i)</h1>"),
		regexp.MustCompile("(?i)</h2>"),
		regexp.MustCompile("(?i)</h3>"),
		regexp.MustCompile("(?i)</h4>"),
		regexp.MustCompile("(?i)</h5>"),
		regexp.MustCompile("(?i)</h6>"),
	}
	liOpenRe      = regexp.MustCompile("(?i)<li[^>]*>")
	blockCloseRe  = regexp.MustCompile("(?i)</(li|ul|ol|p|div|tr|h[1-6])>")
	brTagRe       = regexp.MustCompile("(?i)<br\\s*/?>")
	imgAltTagRe   = regexp.MustCompile("(?i)<img[^>]*alt=\"([^\"]*)\"[^>]*>")
	anyTagRe      = regexp.MustCompile("<[^>]+>")
	titleTagRe    = regexp.MustCompile("(?i)<title[^>]*>([\\s\\S]*?)</title>")
	titleSuffixRe = regexp.MustCompile("\\s*[-_|].*$")

	nbspRe      = regexp.MustCompile("(?i)&nbsp;")
	ltRe        = regexp.MustCompile("(?i)&lt;")
	gtRe        = regexp.MustCompile("(?i)&gt;")
	quotRe      = regexp.MustCompile("(?i)&quot;")
	aposRe      = regexp.MustCompile("(?i)&#39;|&apos;")
	ampRe       = regexp.MustCompile("(?i)&amp;")
	hexEntityRe = regexp.MustCompile("(?i)&#x([0-9a-f]+);")
	decEntityRe = regexp.MustCompile("&#(\\d+);")

	trailingSpacesNLRe = regexp.MustCompile("[ \\t]+\\n")
	multiNLRe          = regexp.MustCompile("\\n{3,}")
)

// decodeEntities 与 Node 版替换顺序一致：&amp; 在数值实体之前处理。
func decodeEntities(s string) string {
	s = nbspRe.ReplaceAllString(s, " ")
	s = ltRe.ReplaceAllString(s, "<")
	s = gtRe.ReplaceAllString(s, ">")
	s = quotRe.ReplaceAllString(s, "\"")
	s = aposRe.ReplaceAllString(s, "'")
	s = ampRe.ReplaceAllString(s, "&")
	s = hexEntityRe.ReplaceAllStringFunc(s, func(m string) string {
		sub := hexEntityRe.FindStringSubmatch(m)
		if len(sub) < 2 {
			return m
		}
		v, err := strconv.ParseUint(sub[1], 16, 32)
		if err != nil || v > 0x10FFFF {
			return string(rune(0xFFFD))
		}
		return string(rune(v))
	})
	s = decEntityRe.ReplaceAllStringFunc(s, func(m string) string {
		sub := decEntityRe.FindStringSubmatch(m)
		if len(sub) < 2 {
			return m
		}
		v, err := strconv.ParseUint(sub[1], 10, 32)
		if err != nil || v > 0x10FFFF {
			return string(rune(0xFFFD))
		}
		return string(rune(v))
	})
	return s
}

func stripTags(html string) string {
	return decodeEntities(anyTagRe.ReplaceAllString(html, ""))
}

// replaceHeadings 等价于 JS 的 /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi 替换；
// Go 正则不支持反向引用，这里按级别动态匹配对应的闭合标签。
func replaceHeadings(s string) string {
	var out strings.Builder
	pos := 0
	for pos < len(s) {
		loc := headingOpenRe.FindStringSubmatchIndex(s[pos:])
		if loc == nil {
			out.WriteString(s[pos:])
			break
		}
		start := pos + loc[0]
		openEnd := pos + loc[1]
		lv := s[pos+loc[2] : pos+loc[3]]
		lvInt, _ := strconv.Atoi(lv)
		if lvInt < 1 || lvInt > 6 {
			out.WriteString(s[pos:openEnd])
			pos = openEnd
			continue
		}
		closeLoc := headingCloseRes[lvInt].FindStringIndex(s[openEnd:])
		if closeLoc == nil {
			out.WriteString(s[pos:openEnd])
			pos = openEnd
			continue
		}
		innerEnd := openEnd + closeLoc[0]
		closeEnd := openEnd + closeLoc[1]
		out.WriteString(s[pos:start])
		out.WriteString("\n")
		out.WriteString(strings.Repeat("#", lvInt))
		out.WriteString(" ")
		out.WriteString(strings.TrimSpace(stripTags(s[openEnd:innerEnd])))
		out.WriteString("\n")
		pos = closeEnd
	}
	return out.String()
}

// HTML2MD 逐段对应 Node 版 html2md：只用标准库正则/字符串处理。
func HTML2MD(html string) string {
	if html == "" {
		return ""
	}
	s := html
	s = scriptRe.ReplaceAllString(s, "")
	s = styleRe.ReplaceAllString(s, "")
	s = preRe.ReplaceAllStringFunc(s, func(m string) string {
		sub := preRe.FindStringSubmatch(m)
		inner := ""
		if len(sub) > 1 {
			inner = sub[1]
		}
		return "\n```\n" + decodeEntities(anyTagRe.ReplaceAllString(inner, "")) + "\n```\n"
	})
	s = codeRe.ReplaceAllStringFunc(s, func(m string) string {
		sub := codeRe.FindStringSubmatch(m)
		inner := ""
		if len(sub) > 1 {
			inner = sub[1]
		}
		return "`" + decodeEntities(anyTagRe.ReplaceAllString(inner, "")) + "`"
	})
	s = replaceHeadings(s)
	s = liOpenRe.ReplaceAllString(s, "\n- ")
	s = blockCloseRe.ReplaceAllString(s, "\n")
	s = brTagRe.ReplaceAllString(s, "\n")
	// 与 Node 版 /<img[^>]*alt="([^"]*)"[^>]*>/gi 一致，只匹配双引号 alt。
	s = imgAltTagRe.ReplaceAllString(s, "$1")
	s = anyTagRe.ReplaceAllString(s, "")
	s = decodeEntities(s)
	s = trailingSpacesNLRe.ReplaceAllString(s, "\n")
	s = multiNLRe.ReplaceAllString(s, "\n\n")
	return strings.TrimSpace(s)
}

func extractMeta(html, prop string) string {
	re := regexp.MustCompile("(?i)<meta[^>]+(?:property|name)=[\"']" + regexp.QuoteMeta(prop) + "[\"'][^>]+content=[\"']([\\s\\S]*?)[\"']")
	m := re.FindStringSubmatch(html)
	if m == nil {
		return ""
	}
	return decodeEntities(m[1])
}

func extractTitle(html string) string {
	raw := extractMeta(html, "og:title")
	if raw == "" {
		if m := titleTagRe.FindStringSubmatch(html); m != nil {
			raw = m[1]
		}
	}
	if raw == "" {
		return ""
	}
	return strings.TrimSpace(titleSuffixRe.ReplaceAllString(raw, ""))
}

// jsLen 按 UTF-16 码元计数，贴近 JS 字符串 length（用于长度阈值判断）。
func jsLen(s string) int {
	n := 0
	for _, r := range s {
		if r > 0xFFFF {
			n += 2
		} else {
			n++
		}
	}
	return n
}

// jsSlice 按 UTF-16 码元截取，贴近 JS String.prototype.slice。
func jsSlice(s string, max int) string {
	count := 0
	for i, r := range s {
		w := 1
		if r > 0xFFFF {
			w = 2
		}
		if count+w > max {
			return s[:i]
		}
		count += w
	}
	return s
}
