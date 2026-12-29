// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package store 实现与 Node 版兼容的 JSON 文件存储（data/*.json，原子写）。
package store

import (
	"bytes"
	"embed"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed seed/*.json
var seedFS embed.FS

// SeedVersion 与 lib/seed.js 的 SEED_VERSION 保持一致。
const SeedVersion = "2026-12-17-algorithm-40"

var fileNames = []string{"problems", "submissions", "lists", "templates", "drafts", "cookies", "counters", "config", "notifications", "clarifications", "users"}

var legacySeedIDs = map[string]bool{"L0001": true, "L0002": true, "L0003": true, "L0004": true, "L0005": true}

var algorithmSeedRe = regexp.MustCompile("^B[0-9]{4}$")
var submissionCodeRe = regexp.MustCompile("^[0-9A-Za-z]{14}$")
var legacySubLinkRe = regexp.MustCompile("(?:^|/)submission/([A-Za-z0-9_-]+)")

// NowISO 生成与 JS new Date().toISOString() 相同的毫秒级 UTC 时间字符串。
func NowISO() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}

// IsSubmissionCode 判断 14 位 Base62 提交号。
func IsSubmissionCode(s string) bool { return submissionCodeRe.MatchString(s) }

// MarshalJSONNoEscape 等价于 JSON.stringify：不转义 < > &，结尾无换行。
func MarshalJSONNoEscape(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	b := buf.Bytes()
	if n := len(b); n > 0 && b[n-1] == '\n' {
		b = b[:n-1]
	}
	return b, nil
}

func marshalIndentNoEscape(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	b := buf.Bytes()
	if n := len(b); n > 0 && b[n-1] == '\n' {
		b = b[:n-1]
	}
	return b, nil
}

func defaultTemplates() map[string]any {
	return map[string]any{
		"c":      "#include <stdio.h>\n\nint main(void) {\n    \n    return 0;\n}\n",
		"cpp":    "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    \n    return 0;\n}\n",
		"python": "import sys\n\ndef main():\n    data = sys.stdin.read().split()\n    \n\nif __name__ == \"__main__\":\n    main()\n",
		"java":   "import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        \n    }\n}\n",
	}
}

// State 所有 JSON 数据文件的内存状态（与 Node store.state 同构）。
type State struct {
	Dir            string
	Problems       []map[string]any
	Submissions    []map[string]any
	Lists          []map[string]any
	Templates      map[string]any
	Drafts         map[string]any
	Cookies        map[string]any
	Counters       map[string]any
	Config         map[string]any
	Notifications  []map[string]any
	Clarifications []map[string]any
	Users          []map[string]any
}

// Store 提供读写锁与原子持久化。
type Store struct {
	mu  sync.RWMutex
	st  *State
	ver uint64
}

func (s *Store) View(fn func(*State)) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	fn(s.st)
}

// Version 返回状态版本号，任意 Update 提交后递增（供响应缓存失效判断）。
func (s *Store) Version() uint64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.ver
}

func (s *Store) Update(fn func(*State) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	err := fn(s.st)
	s.ver++
	return err
}

func (s *Store) DataDir() string { return s.st.Dir }

func strField(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	if v, ok := m[key].(string); ok {
		return v
	}
	return ""
}

func cloneMap(m map[string]any) map[string]any {
	if m == nil {
		return nil
	}
	b, err := json.Marshal(m)
	if err != nil {
		return map[string]any{}
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		return map[string]any{}
	}
	return out
}

func cloneProblem(p map[string]any, now string) map[string]any {
	c := cloneMap(p)
	c["createdAt"] = now
	c["updatedAt"] = now
	return c
}

func cloneList(l map[string]any, now string) map[string]any {
	c := cloneMap(l)
	c["createdAt"] = now
	c["updatedAt"] = now
	return c
}

func isSeedAlgorithmProblem(p map[string]any) bool {
	if p == nil {
		return false
	}
	id := strField(p, "id")
	return algorithmSeedRe.MatchString(id) && strField(p, "source") == "基本算法与拔高算法"
}

func isLegacyDefault(problems []map[string]any) bool {
	if len(problems) != len(legacySeedIDs) {
		return false
	}
	for _, p := range problems {
		id := strField(p, "id")
		if !legacySeedIDs[id] {
			return false
		}
	}
	return true
}

func hasLegacyReferences(st *State) bool {
	for _, s := range st.Submissions {
		if s != nil && legacySeedIDs[strField(s, "problemId")] {
			return true
		}
	}
	for _, l := range st.Lists {
		if l == nil {
			continue
		}
		if ids, ok := l["problemIds"].([]any); ok {
			for _, x := range ids {
				if id, ok := x.(string); ok && legacySeedIDs[id] {
					return true
				}
			}
		}
	}
	for key := range st.Drafts {
		for id := range legacySeedIDs {
			if strings.Contains(key, "|"+id+"|") {
				return true
			}
		}
	}
	return false
}

func loadSeedList(name string) ([]map[string]any, error) {
	data, err := seedFS.ReadFile("seed/" + name)
	if err != nil {
		return nil, err
	}
	var out []map[string]any
	if err := json.Unmarshal(data, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func decodeInto(path string, target any) {
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	if strings.TrimSpace(string(data)) == "" {
		return
	}
	if err := json.Unmarshal(data, target); err != nil {
		log.Printf("[store] 读取 %s 失败: %v", filepath.Base(path), err)
	}
}

func updateAlgorithmSeedData(st *State, seedProblems, seedLists []map[string]any, now string) (bool, bool) {
	changedProblems := false
	changedLists := false
	index := make(map[string]int, len(st.Problems))
	for i, p := range st.Problems {
		index[strField(p, "id")] = i
	}
	for _, sp := range seedProblems {
		if !isSeedAlgorithmProblem(sp) {
			continue
		}
		i, ok := index[strField(sp, "id")]
		if !ok {
			continue
		}
		if !isSeedAlgorithmProblem(st.Problems[i]) {
			continue
		}
		st.Problems[i] = cloneProblem(sp, now)
		changedProblems = true
	}
	var seedList map[string]any
	for _, l := range seedLists {
		if strField(l, "id") == "S0002" {
			seedList = l
			break
		}
	}
	if seedList != nil {
		for i, l := range st.Lists {
			if strField(l, "id") != "S0002" {
				continue
			}
			next := cloneList(seedList, now)
			if v, ok := l["start"]; ok && v != nil {
				next["start"] = v
			} else {
				next["start"] = ""
			}
			if v, ok := l["end"]; ok && v != nil {
				next["end"] = v
			} else {
				next["end"] = ""
			}
			if v, ok := l["freezeMinutes"]; ok && v != nil {
				next["freezeMinutes"] = v
			} else {
				next["freezeMinutes"] = 0
			}
			if v, ok := l["createdAt"]; ok && v != nil {
				next["createdAt"] = v
			}
			st.Lists[i] = next
			changedLists = true
			break
		}
	}
	return changedProblems, changedLists
}

func mergeSeededData(st *State, seedProblems, seedLists []map[string]any, now string) (bool, bool) {
	changedProblems := false
	changedLists := false
	problemIDs := make(map[string]bool, len(st.Problems))
	for _, p := range st.Problems {
		problemIDs[strField(p, "id")] = true
	}
	for _, p := range seedProblems {
		id := strField(p, "id")
		if !problemIDs[id] {
			st.Problems = append(st.Problems, cloneProblem(p, now))
			problemIDs[id] = true
			changedProblems = true
		}
	}
	listIDs := make(map[string]bool, len(st.Lists))
	for _, l := range st.Lists {
		listIDs[strField(l, "id")] = true
	}
	for _, l := range seedLists {
		id := strField(l, "id")
		if !listIDs[id] {
			st.Lists = append(st.Lists, cloneList(l, now))
			listIDs[id] = true
			changedLists = true
		}
	}
	return changedProblems, changedLists
}

// Open 加载数据目录并执行与 Node 版一致的初始化/种子合并。
func Open(dir string) (*Store, error) {
	if dir == "" {
		return nil, fmt.Errorf("数据目录为空")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("创建数据目录失败: %w", err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "runs"), 0o755); err != nil {
		return nil, fmt.Errorf("创建 runs 目录失败: %w", err)
	}

	st := &State{
		Dir:       dir,
		Templates: defaultTemplates(),
		Drafts:    map[string]any{},
		Cookies:   map[string]any{},
		Counters:  map[string]any{},
		Config:    map[string]any{},
	}
	for _, name := range fileNames {
		fp := filepath.Join(dir, name+".json")
		switch name {
		case "problems":
			decodeInto(fp, &st.Problems)
		case "submissions":
			decodeInto(fp, &st.Submissions)
		case "lists":
			decodeInto(fp, &st.Lists)
		case "templates":
			decodeInto(fp, &st.Templates)
		case "drafts":
			decodeInto(fp, &st.Drafts)
		case "cookies":
			decodeInto(fp, &st.Cookies)
		case "counters":
			decodeInto(fp, &st.Counters)
		case "config":
			decodeInto(fp, &st.Config)
		case "notifications":
			decodeInto(fp, &st.Notifications)
		case "clarifications":
			decodeInto(fp, &st.Clarifications)
		case "users":
			decodeInto(fp, &st.Users)
		}
	}

	if st.Templates == nil {
		st.Templates = defaultTemplates()
	} else if c, ok := st.Templates["c"].(string); !ok || c == "" {
		st.Templates = defaultTemplates()
	}
	if st.Problems == nil {
		st.Problems = []map[string]any{}
	}
	if st.Lists == nil {
		st.Lists = []map[string]any{}
	}
	if st.Submissions == nil {
		st.Submissions = []map[string]any{}
	}
	if st.Notifications == nil {
		st.Notifications = []map[string]any{}
	}
	if st.Clarifications == nil {
		st.Clarifications = []map[string]any{}
	}
	if st.Users == nil {
		st.Users = []map[string]any{}
	}
	if st.Drafts == nil {
		st.Drafts = map[string]any{}
	}
	if st.Cookies == nil {
		st.Cookies = map[string]any{}
	}
	if st.Counters == nil {
		st.Counters = map[string]any{}
	}
	if st.Config == nil {
		st.Config = map[string]any{}
	}

	changedSubmissions := false
	changedNotifications := false
	changedCounters := false
	beforeSidCount := len(st.Submissions)
	if beforeSidCount > 0 {
		keep := make([]map[string]any, 0, beforeSidCount)
		for _, s := range st.Submissions {
			if s == nil || !submissionCodeRe.MatchString(strField(s, "sid")) {
				continue
			}
			keep = append(keep, s)
		}
		if len(keep) != beforeSidCount {
			st.Submissions = keep
			keepNotes := make([]map[string]any, 0, len(st.Notifications))
			for _, n := range st.Notifications {
				if n == nil {
					continue
				}
				link := strField(n, "link")
				m := legacySubLinkRe.FindStringSubmatch(link)
				if len(m) == 2 && !submissionCodeRe.MatchString(m[1]) {
					continue
				}
				keepNotes = append(keepNotes, n)
			}
			st.Notifications = keepNotes
			st.Counters = map[string]any{}
			changedSubmissions = true
			changedNotifications = true
			changedCounters = true
		}
	}

	seedProblems, err := loadSeedList("seed-problems.json")
	if err != nil {
		return nil, fmt.Errorf("加载内嵌种子题目失败: %w", err)
	}
	algProblems, err := loadSeedList("seed-algorithm-problems.json")
	if err != nil {
		return nil, fmt.Errorf("加载内嵌算法种子题目失败: %w", err)
	}
	seedProblems = append(seedProblems, algProblems...)
	seedLists, err := loadSeedList("seed-lists.json")
	if err != nil {
		return nil, fmt.Errorf("加载内嵌种子题单失败: %w", err)
	}
	algLists, err := loadSeedList("seed-algorithm-lists.json")
	if err != nil {
		return nil, fmt.Errorf("加载内嵌算法种子题单失败: %w", err)
	}
	seedLists = append(seedLists, algLists...)

	now := NowISO()
	changedProblems := false
	changedLists := false
	if len(st.Problems) == 0 {
		for _, p := range seedProblems {
			st.Problems = append(st.Problems, cloneProblem(p, now))
		}
		changedProblems = true
	}
	if len(st.Lists) == 0 {
		for _, l := range seedLists {
			st.Lists = append(st.Lists, cloneList(l, now))
		}
		changedLists = true
	}
	if isLegacyDefault(st.Problems) && !hasLegacyReferences(st) {
		st.Problems = st.Problems[:0]
		for _, p := range seedProblems {
			st.Problems = append(st.Problems, cloneProblem(p, now))
		}
		st.Lists = st.Lists[:0]
		for _, l := range seedLists {
			st.Lists = append(st.Lists, cloneList(l, now))
		}
		changedProblems = true
		changedLists = true
	} else {
		cp, cl := mergeSeededData(st, seedProblems, seedLists, now)
		changedProblems = changedProblems || cp
		changedLists = changedLists || cl
	}

	changedConfig := false
	if strField(st.Config, "seedVersion") != SeedVersion {
		cp, cl := updateAlgorithmSeedData(st, seedProblems, seedLists, now)
		changedProblems = changedProblems || cp
		changedLists = changedLists || cl
		st.Config["seedVersion"] = SeedVersion
		changedConfig = true
	}

	if changedProblems {
		if err := st.Save("problems"); err != nil {
			return nil, err
		}
	}
	if changedLists {
		if err := st.Save("lists"); err != nil {
			return nil, err
		}
	}
	if changedSubmissions {
		if err := st.Save("submissions"); err != nil {
			return nil, err
		}
	}
	if changedNotifications {
		if err := st.Save("notifications"); err != nil {
			return nil, err
		}
	}
	if changedCounters {
		if err := st.Save("counters"); err != nil {
			log.Printf("[store] 清空旧 counters.json 失败: %v", err)
		}
	}
	if changedConfig {
		if err := st.Save("config"); err != nil {
			return nil, err
		}
	}
	if err := st.Save("templates"); err != nil {
		return nil, err
	}
	return &Store{st: st}, nil
}

// Save 原子写入数据文件（临时文件 + rename）。
func (st *State) Save(name string) error {
	var v any
	switch name {
	case "problems":
		v = st.Problems
	case "submissions":
		v = st.Submissions
	case "lists":
		v = st.Lists
	case "templates":
		v = st.Templates
	case "drafts":
		v = st.Drafts
	case "cookies":
		v = st.Cookies
	case "counters":
		v = st.Counters
	case "config":
		v = st.Config
	case "notifications":
		v = st.Notifications
	case "clarifications":
		v = st.Clarifications
	case "users":
		v = st.Users
	default:
		return fmt.Errorf("unknown store file: %s", name)
	}
	data, err := marshalIndentNoEscape(v)
	if err != nil {
		return fmt.Errorf("序列化 %s 失败: %w", name, err)
	}
	fp := filepath.Join(st.Dir, name+".json")
	tmp := fp + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return fmt.Errorf("写入 %s 失败: %w", name, err)
	}
	if err := os.Rename(tmp, fp); err != nil {
		return fmt.Errorf("替换 %s 失败: %w", name, err)
	}
	return nil
}

// GetProblem 按 ID 查找题目。
func (st *State) GetProblem(id string) map[string]any {
	for _, p := range st.Problems {
		if strField(p, "id") == id {
			return p
		}
	}
	return nil
}

// NextProblemID 生成下一个题号（前缀 + 4 位序号）。
func (st *State) NextProblemID(prefix string) string {
	head := "A"
	if len(prefix) == 1 && prefix[0] >= 'A' && prefix[0] <= 'Z' {
		head = prefix
	}
	max := 0
	re := regexp.MustCompile("^" + head + "([0-9]+)$")
	for _, p := range st.Problems {
		m := re.FindStringSubmatch(strField(p, "id"))
		if len(m) == 2 {
			if n, err := strconv.Atoi(m[1]); err == nil && n > max {
				max = n
			}
		}
	}
	return head + fmt.Sprintf("%04d", max+1)
}

// NextListID 生成下一个题单号 Sxxxx。
func (st *State) NextListID() string {
	max := 0
	re := regexp.MustCompile("^S([0-9]+)$")
	for _, l := range st.Lists {
		m := re.FindStringSubmatch(strField(l, "id"))
		if len(m) == 2 {
			if n, err := strconv.Atoi(m[1]); err == nil && n > max {
				max = n
			}
		}
	}
	return "S" + fmt.Sprintf("%04d", max+1)
}
