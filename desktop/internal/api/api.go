// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package api 实现桌面端 M1 的基础 HTTP API（与 Node server.js 接口契约一致）。
package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"ojqacm/desktop/internal/judge"
	"ojqacm/desktop/internal/langs"
	"ojqacm/desktop/internal/store"
	"ojqacm/desktop/internal/users"
	"ojqacm/desktop/internal/ws"
)

// Environment 环境探测接口（测试可替换）。
type Environment interface {
	Detect(force bool) map[string]any
}

// Deps API 依赖。
type Deps struct {
	Store  *store.Store
	Users  *users.Manager
	Env    Environment
	Judge  *judge.Judge
	WS     *ws.Hub
	Logger *log.Logger
}

// Handler 聚合所有 API 路由。
type Handler struct {
	st     *store.Store
	users  *users.Manager
	env    Environment
	judge  *judge.Judge
	ws     *ws.Hub
	logger *log.Logger
	mux    *http.ServeMux

	// 题目列表响应缓存（按 store 版本 + 观察者失效），避免每次重新序列化大 JSON。
	cacheMu      sync.Mutex
	problemsKey  string
	problemsBody []byte
}

type ctxKey int

const ctxAuth ctxKey = 0

type authInfo struct {
	Me    map[string]any
	Token string
	Name  string
}

var problemItemRe = regexp.MustCompile("^/api/problems/[A-Za-z0-9_-]+$")
var listItemRe = regexp.MustCompile("^/api/lists/[A-Za-z0-9_-]+$")

// New 构造 API 处理器。
func New(d Deps) *Handler {
	if d.Logger == nil {
		d.Logger = log.New(io.Discard, "", 0)
	}
	h := &Handler{st: d.Store, users: d.Users, env: d.Env, judge: d.Judge, ws: d.WS, logger: d.Logger}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/auth/me", h.authMe)
	mux.HandleFunc("POST /api/auth/login", h.login)
	mux.HandleFunc("POST /api/auth/register", h.register)
	mux.HandleFunc("POST /api/auth/logout", h.logout)
	mux.HandleFunc("POST /api/auth/password", h.changePassword)
	mux.HandleFunc("GET /api/users", h.usersList)
	mux.HandleFunc("POST /api/users/ai", h.usersAI)
	mux.HandleFunc("GET /api/env", h.envGet)
	mux.HandleFunc("PUT /api/config", h.configPut)
	mux.HandleFunc("GET /api/templates", h.templatesGet)
	mux.HandleFunc("PUT /api/templates", h.templatesPut)
	mux.HandleFunc("POST /api/update", h.update)
	mux.HandleFunc("/api/drafts", h.drafts)
	mux.HandleFunc("POST /api/uploads", h.uploadCreate)
	mux.HandleFunc("GET /uploads/{name}", h.uploadGet)
	mux.HandleFunc("GET /api/problems", h.problemsList)
	mux.HandleFunc("POST /api/problems", h.problemCreate)
	mux.HandleFunc("GET /api/problems/{id}", h.problemGet)
	mux.HandleFunc("PUT /api/problems/{id}", h.problemUpdate)
	mux.HandleFunc("DELETE /api/problems/{id}", h.problemDelete)
	mux.HandleFunc("GET /api/problems/{id}/export", h.problemExport)
	mux.HandleFunc("POST /api/problems/export", h.problemsExport)
	mux.HandleFunc("POST /api/problems/statements", h.problemsStatements)
	mux.HandleFunc("POST /api/problems/import", h.problemsImport)
	mux.HandleFunc("GET /api/lists", h.listsList)
	mux.HandleFunc("POST /api/lists", h.listCreate)
	mux.HandleFunc("GET /api/lists/{id}", h.listGet)
	mux.HandleFunc("PUT /api/lists/{id}", h.listUpdate)
	mux.HandleFunc("DELETE /api/lists/{id}", h.listDelete)
	mux.HandleFunc("GET /api/lists/{id}/export", h.listExport)
	mux.HandleFunc("/api/lists/{id}/clarifications", h.listClarifications)
	mux.HandleFunc("POST /api/lists/{id}/announce", h.listAnnounce)
	mux.HandleFunc("/api/lists/{id}/virtual", h.listVirtual)
	mux.HandleFunc("POST /api/clarifications/answer", h.clarifyAnswer)
	mux.HandleFunc("GET /api/profile/export", h.profileExport)
	mux.HandleFunc("POST /api/profile/import", h.profileImport)
	mux.HandleFunc("GET /api/ai/config", h.aiConfigGet)
	mux.HandleFunc("PUT /api/ai/config", h.aiConfigPut)
	mux.HandleFunc("POST /api/ai/test", h.aiTest)
	mux.HandleFunc("POST /api/ai/generate", h.aiGenerate)
	mux.HandleFunc("POST /api/ai/tests", h.aiTests)
	mux.HandleFunc("/api/cookies", h.cookies)
	mux.HandleFunc("POST /api/cookies/auto", h.cookiesAuto)
	mux.HandleFunc("POST /api/external/list/preview", h.externalListPreview)
	mux.HandleFunc("POST /api/external/list/import", h.externalListImport)
	mux.HandleFunc("POST /api/external/fetch", h.externalFetch)
	mux.HandleFunc("GET /api/sandbox", h.sandboxGet)
	mux.HandleFunc("POST /api/submit", h.submit)
	mux.HandleFunc("POST /api/run", h.run)
	mux.HandleFunc("POST /api/submissions/clear", h.submissionsClear)
	mux.HandleFunc("POST /api/submissions/{sid}/rejudge", h.submissionRejudge)
	mux.HandleFunc("POST /api/rejudge", h.rejudgeBatch)
	mux.HandleFunc("GET /api/submissions", h.submissionsList)
	mux.HandleFunc("GET /api/submissions/{sid}", h.submissionGet)
	mux.HandleFunc("GET /api/notifications", h.notificationsList)
	mux.HandleFunc("POST /api/notifications/read", h.notificationsRead)
	mux.HandleFunc("POST /api/notifications/announce", h.notificationsAnnounce)
	mux.HandleFunc("/api/", h.notImplemented)
	h.mux = mux
	return h
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	token := users.SessionTokenFromRequest(r)
	me := h.users.UserByToken(token)
	info := authInfo{Me: me, Token: token}
	if me != nil {
		info.Name = strVal(me, "name")
	}
	r = r.WithContext(context.WithValue(r.Context(), ctxAuth, info))

	// /uploads/ 静态图片不做登录校验（与 Node serveUpload 一致）。
	if strings.HasPrefix(path, "/uploads/") {
		h.mux.ServeHTTP(w, r)
		return
	}

	isPublic := path == "/api/ping" || path == "/api/auth/login" || path == "/api/auth/logout" ||
		path == "/api/auth/me" || path == "/api/auth/register"
	publicRead := r.Method == http.MethodGet && (path == "/api/problems" || path == "/api/lists" ||
		path == "/api/templates" || problemItemRe.MatchString(path) || listItemRe.MatchString(path))
	if me == nil && !isPublic && !publicRead {
		writeErr(w, http.StatusUnauthorized, "请先登录（账号数据仅对登录用户开放）")
		return
	}
	h.mux.ServeHTTP(w, r)
}

func authOf(r *http.Request) authInfo {
	v, _ := r.Context().Value(ctxAuth).(authInfo)
	return v
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	b, err := store.MarshalJSONNoEscape(payload)
	if err != nil {
		http.Error(w, "服务器内部错误", http.StatusInternalServerError)
		return
	}
	writeJSONBytes(w, status, b)
}

func writeJSONBytes(w http.ResponseWriter, status int, b []byte) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Length", strconv.Itoa(len(b)))
	w.WriteHeader(status)
	_, _ = w.Write(b)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{"error": msg})
}

func readJSONBody(r *http.Request, limit int64) (map[string]any, int, string) {
	if r.ContentLength > limit {
		return nil, http.StatusRequestEntityTooLarge, "请求体过大"
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil {
		return nil, http.StatusBadRequest, "请求体读取失败"
	}
	if int64(len(body)) > limit {
		return nil, http.StatusRequestEntityTooLarge, "请求体过大"
	}
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return map[string]any{}, 0, ""
	}
	var out map[string]any
	if err := json.Unmarshal([]byte(trimmed), &out); err != nil {
		return nil, http.StatusBadRequest, "JSON 格式错误"
	}
	if out == nil {
		out = map[string]any{}
	}
	return out, 0, ""
}

func (h *Handler) mustJSON(w http.ResponseWriter, r *http.Request, limit int64) (map[string]any, bool) {
	b, status, msg := readJSONBody(r, limit)
	if status != 0 {
		writeErr(w, status, msg)
		return nil, false
	}
	return b, true
}

func strVal(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	if s, ok := m[key].(string); ok {
		return s
	}
	return ""
}

func safeString(v any, max int) string {
	s, ok := v.(string)
	if !ok {
		return ""
	}
	if max <= 0 || len(s) <= max {
		return s
	}
	r := []rune(s)
	if len(r) > max {
		return string(r[:max])
	}
	return s
}

func boolVal(m map[string]any, key string) bool {
	if m == nil {
		return false
	}
	b, _ := m[key].(bool)
	return b
}

func toStringSlice(v any) []string {
	out := []string{}
	arr, ok := v.([]any)
	if !ok {
		return out
	}
	for _, x := range arr {
		if x == nil {
			continue
		}
		if s, ok := x.(string); ok {
			out = append(out, s)
		} else {
			out = append(out, fmt.Sprint(x))
		}
	}
	return out
}

func parseQueryInt(q string, def, min, max int) int {
	n, err := strconv.Atoi(strings.TrimSpace(q))
	if err != nil {
		n = def
	}
	if n < min {
		n = min
	}
	if n > max {
		n = max
	}
	return n
}

func (h *Handler) authMe(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	accounts := []map[string]any{}
	if a.Me != nil {
		accounts = h.users.ListAccounts()
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": a.Me, "accounts": accounts})
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	token, user, errMsg := h.users.Login(strVal(b, "name"), strVal(b, "password"))
	if errMsg != "" {
		writeErr(w, http.StatusUnauthorized, errMsg)
		return
	}
	w.Header().Add("Set-Cookie", users.CookieHeader(token, users.SessionTTLSeconds))
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "user": user, "accounts": h.users.ListAccounts()})
}

func (h *Handler) register(w http.ResponseWriter, r *http.Request) {
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	user, errMsg := h.users.CreateUser(strVal(b, "name"), strVal(b, "password"), "user")
	if errMsg != "" {
		writeErr(w, http.StatusConflict, errMsg)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "user": user})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	h.users.Logout(a.Token)
	w.Header().Add("Set-Cookie", users.ClearCookieHeader())
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) changePassword(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	if a.Me == nil {
		writeErr(w, http.StatusUnauthorized, "请先登录（账号数据仅对登录用户开放）")
		return
	}
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	errMsg := h.users.ChangePassword(a.Name, strVal(b, "oldPassword"), strVal(b, "newPassword"), a.Token)
	if errMsg != "" {
		writeErr(w, http.StatusBadRequest, errMsg)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (h *Handler) usersList(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	writeJSON(w, http.StatusOK, map[string]any{"accounts": h.users.ListAccounts(), "me": a.Me})
}

func (h *Handler) usersAI(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	if a.Me == nil || strVal(a.Me, "role") != "admin" {
		writeErr(w, http.StatusForbidden, "仅管理员可以调整 AI 编题权限")
		return
	}
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	user, errMsg := h.users.SetAiAllowed(strVal(b, "name"), boolVal(b, "allowed"))
	if errMsg != "" {
		writeErr(w, http.StatusBadRequest, errMsg)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "user": user})
}

func (h *Handler) envGet(w http.ResponseWriter, r *http.Request) {
	if h.env == nil {
		writeErr(w, http.StatusInternalServerError, "环境探测不可用")
		return
	}
	writeJSON(w, http.StatusOK, h.env.Detect(false))
}

func (h *Handler) configPut(w http.ResponseWriter, r *http.Request) {
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	paths := map[string]any{}
	for _, k := range langs.PathKeys {
		if v, ok := b[k].(string); ok {
			t := strings.TrimSpace(v)
			if t != "" {
				paths[k] = t
			}
		}
	}
	err := h.st.Update(func(st *store.State) error {
		if st.Config == nil {
			st.Config = map[string]any{}
		}
		st.Config["paths"] = paths
		return st.Save("config")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if h.env == nil {
		writeJSON(w, http.StatusOK, map[string]any{})
		return
	}
	env := h.env.Detect(true)
	if h.judge != nil {
		h.judge.SetEnv(env)
	}
	writeJSON(w, http.StatusOK, env)
}

func (h *Handler) templatesGet(w http.ResponseWriter, r *http.Request) {
	h.st.View(func(st *store.State) {
		writeJSON(w, http.StatusOK, st.Templates)
	})
}

func (h *Handler) templatesPut(w http.ResponseWriter, r *http.Request) {
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	err := h.st.Update(func(st *store.State) error {
		if st.Templates == nil {
			st.Templates = map[string]any{}
		}
		for _, k := range langs.Order {
			if v, ok := b[k].(string); ok {
				st.Templates[k] = safeString(v, 200000)
			}
		}
		return st.Save("templates")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.st.View(func(st *store.State) {
		writeJSON(w, http.StatusOK, st.Templates)
	})
}

func (h *Handler) drafts(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	switch r.Method {
	case http.MethodGet:
		problemID := r.URL.Query().Get("problemId")
		lang := r.URL.Query().Get("lang")
		if problemID == "" || lang == "" {
			writeErr(w, http.StatusBadRequest, "缺少参数")
			return
		}
		key := a.Name + "|" + problemID + "|" + lang
		h.st.View(func(st *store.State) {
			out, ok := st.Drafts[key]
			if !ok {
				out = nil
			}
			writeJSON(w, http.StatusOK, out)
		})
	case http.MethodPut:
		b, ok := h.mustJSON(w, r, 8*1024*1024)
		if !ok {
			return
		}
		problemID := safeString(b["problemId"], 20)
		lang := safeString(b["lang"], 10)
		if _, okLang := langs.ByID[lang]; !okLang || problemID == "" {
			writeErr(w, http.StatusBadRequest, "参数错误")
			return
		}
		code := safeString(b["code"], 2*1024*1024)
		key := a.Name + "|" + problemID + "|" + lang
		now := store.NowISO()
		err := h.st.Update(func(st *store.State) error {
			if st.Drafts == nil {
				st.Drafts = map[string]any{}
			}
			st.Drafts[key] = map[string]any{"code": code, "updatedAt": now}
			return st.Save("drafts")
		})
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "updatedAt": now})
	default:
		writeErr(w, http.StatusMethodNotAllowed, "方法不允许")
	}
}

func (h *Handler) notImplemented(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusNotImplemented, map[string]any{
		"ok":     false,
		"error":  "该接口尚未在桌面端迁移",
		"method": r.Method,
		"path":   r.URL.Path,
	})
}

var _ = time.Now
var _ = context.Background
