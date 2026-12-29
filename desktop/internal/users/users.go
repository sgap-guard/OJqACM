// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package users 实现与 lib/users.js 兼容的账号、scrypt 密码哈希与内存会话。
package users

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/scrypt"

	"ojqacm/desktop/internal/store"
)

const (
	SessionCookie     = "ojq_sid"
	SessionTTLSeconds = 7 * 24 * 3600
	SessionTTLMillis  = int64(SessionTTLSeconds) * 1000
	NameLenMax        = 64
	DefaultName       = "user"
	DefaultPassword   = "user"
	keyLen            = 64
)

var nameRe = regexp.MustCompile("^[A-Za-z0-9_.\\-\\p{Han}]{1,32}$")

type session struct {
	Token     string
	Name      string
	ExpiresAt int64
}

// Manager 账号与会话管理。
type Manager struct {
	st       *store.Store
	mu       sync.Mutex
	sessions map[string]session
}

func New(st *store.Store) *Manager {
	return &Manager{st: st, sessions: map[string]session{}}
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic("crypto/rand failed: " + err.Error())
	}
	return hex.EncodeToString(b)
}

func hashPassword(password, salt string) (string, error) {
	key, err := scrypt.Key([]byte(password), []byte(salt), 16384, 8, 1, keyLen)
	if err != nil {
		return "", err
	}
	return hex.EncodeToString(key), nil
}

func userStr(u map[string]any, key string) string {
	if u == nil {
		return ""
	}
	if v, ok := u[key].(string); ok {
		return v
	}
	return ""
}

func userBool(u map[string]any, key string) bool {
	if u == nil {
		return false
	}
	if v, ok := u[key].(bool); ok {
		return v
	}
	return false
}

// PublicUser 返回可公开的用户字段（不含 salt / hash / ai 配置等）。
func PublicUser(u map[string]any) map[string]any {
	if u == nil {
		return nil
	}
	role := userStr(u, "role")
	if role == "" {
		role = "user"
	}
	aiAllowed := role == "admin" || userBool(u, "aiAllowed")
	var createdAt any
	if v, ok := u["createdAt"]; ok && v != nil && v != "" {
		createdAt = v
	} else {
		createdAt = nil
	}
	return map[string]any{
		"name":      userStr(u, "name"),
		"role":      role,
		"aiAllowed": aiAllowed,
		"createdAt": createdAt,
	}
}

func findUser(st *store.State, name string) map[string]any {
	for _, u := range st.Users {
		if userStr(u, "name") == name {
			return u
		}
	}
	return nil
}

// NormalizeName 校验并返回用户名，非法时返回空串。
func NormalizeName(raw string) string {
	name := strings.TrimSpace(raw)
	if nameRe.MatchString(name) {
		return name
	}
	return ""
}

func validPassword(p string) bool {
	n := len([]rune(p))
	return n >= 1 && n <= NameLenMax && strings.TrimSpace(p) == p
}

func makeUser(name, password, role string) (map[string]any, error) {
	salt := randomHex(16)
	hash, err := hashPassword(password, salt)
	if err != nil {
		return nil, err
	}
	r := "user"
	if role == "admin" {
		r = "admin"
	}
	now := store.NowISO()
	return map[string]any{
		"name":      name,
		"salt":      salt,
		"hash":      hash,
		"role":      r,
		"aiAllowed": r == "admin",
		"createdAt": now,
		"updatedAt": now,
	}, nil
}

// EnsureSeed 空库时创建默认管理员 user / user。
func (m *Manager) EnsureSeed() error {
	return m.st.Update(func(st *store.State) error {
		if len(st.Users) > 0 {
			return nil
		}
		u, err := makeUser(DefaultName, DefaultPassword, "admin")
		if err != nil {
			return err
		}
		st.Users = append(st.Users, u)
		if err := st.Save("users"); err != nil {
			return err
		}
		log.Printf("[users] 已创建默认账号 %s / %s（请登录后修改密码）", DefaultName, DefaultPassword)
		return nil
	})
}

// CreateUser 创建账号；失败时返回中文错误。
func (m *Manager) CreateUser(rawName, rawPassword, role string) (map[string]any, string) {
	name := NormalizeName(rawName)
	if name == "" {
		return nil, "用户名需为 1~32 位字母、数字、汉字、下划线或短横线"
	}
	if !validPassword(rawPassword) {
		return nil, "密码需为 1~64 位且首尾不能是空格"
	}
	var created map[string]any
	var errMsg string
	err := m.st.Update(func(st *store.State) error {
		if findUser(st, name) != nil {
			errMsg = "用户名已存在"
			return nil
		}
		if len(st.Users) >= 500 {
			errMsg = "账号数量已达上限（500）"
			return nil
		}
		u, err := makeUser(name, rawPassword, role)
		if err != nil {
			return err
		}
		st.Users = append(st.Users, u)
		if err := st.Save("users"); err != nil {
			return err
		}
		created = PublicUser(u)
		return nil
	})
	if err != nil {
		return nil, err.Error()
	}
	if errMsg != "" {
		return nil, errMsg
	}
	return created, ""
}

func verifyPassword(user map[string]any, password string) bool {
	salt := userStr(user, "salt")
	hash := userStr(user, "hash")
	if salt == "" || hash == "" {
		return false
	}
	actualHex, err := hashPassword(password, salt)
	if err != nil {
		return false
	}
	actual, err := hex.DecodeString(actualHex)
	if err != nil {
		return false
	}
	expected, err := hex.DecodeString(hash)
	if err != nil || len(actual) != len(expected) {
		return false
	}
	return subtle.ConstantTimeCompare(actual, expected) == 1
}

// Login 校验账号密码并创建内存会话。
func (m *Manager) Login(rawName, rawPassword string) (string, map[string]any, string) {
	name := strings.TrimSpace(rawName)
	var user map[string]any
	m.st.View(func(st *store.State) {
		user = findUser(st, name)
	})
	if user == nil || !verifyPassword(user, rawPassword) {
		return "", nil, "用户名或密码不正确"
	}
	token := randomHex(24)
	expiresAt := time.Now().UnixMilli() + SessionTTLMillis
	m.mu.Lock()
	m.sessions[token] = session{Token: token, Name: userStr(user, "name"), ExpiresAt: expiresAt}
	m.mu.Unlock()
	return token, PublicUser(user), ""
}

// Logout 删除会话。
func (m *Manager) Logout(token string) bool {
	if token == "" {
		return false
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.sessions[token]; !ok {
		return false
	}
	delete(m.sessions, token)
	return true
}

// UserByToken 按会话令牌返回公开用户信息，无会话返回 nil。
func (m *Manager) UserByToken(token string) map[string]any {
	if token == "" {
		return nil
	}
	m.mu.Lock()
	item, ok := m.sessions[token]
	if ok && item.ExpiresAt <= time.Now().UnixMilli() {
		delete(m.sessions, token)
		ok = false
	}
	m.mu.Unlock()
	if !ok {
		return nil
	}
	var user map[string]any
	m.st.View(func(st *store.State) {
		user = findUser(st, item.Name)
	})
	if user == nil {
		m.mu.Lock()
		delete(m.sessions, token)
		m.mu.Unlock()
		return nil
	}
	return PublicUser(user)
}

// ChangePassword 修改密码并吊销该账号的其他会话。
func (m *Manager) ChangePassword(name, oldPassword, nextPassword, keepToken string) string {
	var errMsg string
	err := m.st.Update(func(st *store.State) error {
		user := findUser(st, name)
		if user == nil {
			errMsg = "账号不存在"
			return nil
		}
		if !verifyPassword(user, oldPassword) {
			errMsg = "原密码不正确"
			return nil
		}
		if !validPassword(nextPassword) {
			errMsg = "新密码需为 1~64 位且首尾不能是空格"
			return nil
		}
		salt := randomHex(16)
		hash, err := hashPassword(nextPassword, salt)
		if err != nil {
			return err
		}
		user["salt"] = salt
		user["hash"] = hash
		user["updatedAt"] = store.NowISO()
		return st.Save("users")
	})
	if err != nil {
		return err.Error()
	}
	if errMsg != "" {
		return errMsg
	}
	m.mu.Lock()
	for tok, item := range m.sessions {
		if item.Name == name && tok != keepToken {
			delete(m.sessions, tok)
		}
	}
	m.mu.Unlock()
	return ""
}

// ListAccounts 按用户名排序的公开账号列表。
func (m *Manager) ListAccounts() []map[string]any {
	out := []map[string]any{}
	m.st.View(func(st *store.State) {
		for _, u := range st.Users {
			if p := PublicUser(u); p != nil {
				out = append(out, p)
			}
		}
	})
	sort.Slice(out, func(i, j int) bool {
		return strings.ToLower(userStr(out[i], "name")) < strings.ToLower(userStr(out[j], "name"))
	})
	return out
}

// RoleOf 返回用户角色。
func (m *Manager) RoleOf(name string) string {
	var role string
	m.st.View(func(st *store.State) {
		if u := findUser(st, name); u != nil {
			role = userStr(u, "role")
			if role == "" {
				role = "user"
			}
		}
	})
	return role
}

// IsAiAllowed 是否允许 AI 编题。
func (m *Manager) IsAiAllowed(name string) bool {
	ok := false
	m.st.View(func(st *store.State) {
		if u := findUser(st, name); u != nil {
			ok = userStr(u, "role") == "admin" || userBool(u, "aiAllowed")
		}
	})
	return ok
}

// SetAiAllowed 管理员调整普通用户的 AI 编题权限。
func (m *Manager) SetAiAllowed(name string, allowed bool) (map[string]any, string) {
	var pub map[string]any
	var errMsg string
	err := m.st.Update(func(st *store.State) error {
		user := findUser(st, name)
		if user == nil {
			errMsg = "账号不存在"
			return nil
		}
		if userStr(user, "role") != "admin" {
			user["aiAllowed"] = allowed
			user["updatedAt"] = store.NowISO()
			if err := st.Save("users"); err != nil {
				return err
			}
		}
		pub = PublicUser(user)
		return nil
	})
	if err != nil {
		return nil, err.Error()
	}
	if errMsg != "" {
		return nil, errMsg
	}
	return pub, ""
}

// SessionTokenFromRequest 读取 ojq_sid Cookie。
func SessionTokenFromRequest(r *http.Request) string {
	c, err := r.Cookie(SessionCookie)
	if err != nil {
		return ""
	}
	v, err := url.QueryUnescape(c.Value)
	if err != nil {
		return c.Value
	}
	return v
}

// CookieHeader 生成会话 Cookie 头（与 Node 版一致：HttpOnly + SameSite=Strict）。
func CookieHeader(token string, maxAgeSeconds int) string {
	return SessionCookie + "=" + url.QueryEscape(token) + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + strconv.Itoa(maxAgeSeconds)
}

// ClearCookieHeader 清除会话 Cookie。
func ClearCookieHeader() string {
	return SessionCookie + "=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
}

var _ = fmt.Sprintf
