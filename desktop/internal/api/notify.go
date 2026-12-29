// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"crypto/rand"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"ojqacm/desktop/internal/store"
)

const notifyMaxItems = 500

func containsUser(v any, user string) bool {
	switch arr := v.(type) {
	case []any:
		for _, x := range arr {
			if s, ok := x.(string); ok && s == user {
				return true
			}
		}
	case []string:
		for _, s := range arr {
			if s == user {
				return true
			}
		}
	}
	return false
}

func toAnySlice(v any) []any {
	switch arr := v.(type) {
	case []any:
		return arr
	case []string:
		out := make([]any, 0, len(arr))
		for _, s := range arr {
			out = append(out, s)
		}
		return out
	}
	return []any{}
}

func isAnnouncement(item map[string]any) bool { return strVal(item, "user") == "" }

func isUnreadNotify(item map[string]any, user string) bool {
	if isAnnouncement(item) {
		return !containsUser(item["readers"], user)
	}
	return !boolVal(item, "read")
}

func notifyListForState(st *store.State, user string, limit int) map[string]any {
	items := make([]map[string]any, 0, len(st.Notifications))
	for _, it := range st.Notifications {
		if it == nil {
			continue
		}
		if isAnnouncement(it) || strVal(it, "user") == user {
			items = append(items, it)
		}
	}
	total := len(items)
	unread := 0
	for _, it := range items {
		if isUnreadNotify(it, user) {
			unread++
		}
	}
	sort.SliceStable(items, func(i, j int) bool {
		ui := isUnreadNotify(items[i], user)
		uj := isUnreadNotify(items[j], user)
		if ui != uj {
			return ui
		}
		return strVal(items[i], "createdAt") > strVal(items[j], "createdAt")
	})
	if len(items) > limit {
		items = items[:limit]
	}
	out := make([]map[string]any, 0, len(items))
	for _, it := range items {
		out = append(out, map[string]any{
			"id":           strVal(it, "id"),
			"type":         strVal(it, "type"),
			"title":        strVal(it, "title"),
			"body":         strVal(it, "body"),
			"link":         strVal(it, "link"),
			"announcement": isAnnouncement(it),
			"unread":       isUnreadNotify(it, user),
			"createdAt":    valueOr(it, "createdAt", ""),
		})
	}
	return map[string]any{"items": out, "unread": unread, "total": total}
}

func markReadState(st *store.State, user string, ids []string) int {
	var wanted map[string]bool
	if len(ids) > 0 {
		wanted = make(map[string]bool, len(ids))
		for _, id := range ids {
			wanted[id] = true
		}
	}
	changed := 0
	for _, item := range st.Notifications {
		if item == nil {
			continue
		}
		visible := isAnnouncement(item) || strVal(item, "user") == user
		if !visible {
			continue
		}
		if wanted != nil && !wanted[strVal(item, "id")] {
			continue
		}
		if isAnnouncement(item) {
			if !containsUser(item["readers"], user) {
				readers := toAnySlice(item["readers"])
				readers = append(readers, user)
				if len(readers) > 500 {
					readers = readers[len(readers)-500:]
				}
				item["readers"] = readers
				changed++
			}
		} else if !boolVal(item, "read") {
			item["read"] = true
			changed++
		}
	}
	return changed
}

const base36Chars = "0123456789abcdefghijklmnopqrstuvwxyz"

func randBase36(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return strings.Repeat("0", n)
	}
	out := make([]byte, n)
	for i, v := range b {
		out[i] = base36Chars[int(v)%len(base36Chars)]
	}
	return string(out)
}

func nextNotifyID() string {
	return "n" + strconv.FormatInt(time.Now().UnixMilli(), 36) + randBase36(4)
}

func pruneNotifications(items []map[string]any) []map[string]any {
	if len(items) <= notifyMaxItems {
		return items
	}
	sorted := make([]map[string]any, len(items))
	copy(sorted, items)
	sort.SliceStable(sorted, func(i, j int) bool {
		return strVal(sorted[i], "createdAt") < strVal(sorted[j], "createdAt")
	})
	keep := make([]map[string]any, 0, len(sorted))
	drop := len(sorted) - notifyMaxItems
	for _, it := range sorted {
		if drop > 0 && boolVal(it, "read") {
			drop--
			continue
		}
		keep = append(keep, it)
	}
	if len(keep) > notifyMaxItems {
		keep = keep[len(keep)-notifyMaxItems:]
	}
	return keep
}

func pushNotification(st *store.State, user, typ, title, body, link string) map[string]any {
	if typ == "" {
		typ = "info"
	}
	if title == "" {
		title = "通知"
	}
	item := map[string]any{
		"id":        nextNotifyID(),
		"user":      user,
		"type":      safeString(typ, 20),
		"title":     safeString(title, 120),
		"body":      safeString(body, 600),
		"link":      safeString(link, 300),
		"read":      false,
		"readers":   []any{},
		"createdAt": store.NowISO(),
	}
	st.Notifications = append(st.Notifications, item)
	st.Notifications = pruneNotifications(st.Notifications)
	return item
}

// PushNotify 推一条站内通知并落盘（供判题完成、批量重判等调用，对应 Node notify.push）。
func PushNotify(st *store.Store, user, typ, title, body, link string) {
	_ = st.Update(func(s *store.State) error {
		pushNotification(s, user, typ, title, body, link)
		return s.Save("notifications")
	})
}

func (h *Handler) notificationsList(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	limit := parseQueryInt(r.URL.Query().Get("limit"), 50, 1, 200)
	h.st.View(func(st *store.State) {
		writeJSON(w, http.StatusOK, notifyListForState(st, a.Name, limit))
	})
}

func (h *Handler) notificationsRead(w http.ResponseWriter, r *http.Request) {
	a := authOf(r)
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	ids := toStringSlice(b["ids"])
	changed := 0
	err := h.st.Update(func(st *store.State) error {
		changed = markReadState(st, a.Name, ids)
		if changed > 0 {
			return st.Save("notifications")
		}
		return nil
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	h.st.View(func(st *store.State) {
		res := notifyListForState(st, a.Name, 50)
		res["ok"] = true
		res["changed"] = changed
		writeJSON(w, http.StatusOK, res)
	})
}

func (h *Handler) notificationsAnnounce(w http.ResponseWriter, r *http.Request) {
	b, ok := h.mustJSON(w, r, 8*1024*1024)
	if !ok {
		return
	}
	title := strings.TrimSpace(safeString(b["title"], 120))
	if title == "" {
		writeErr(w, http.StatusBadRequest, "公告标题不能为空")
		return
	}
	body := safeString(b["body"], 600)
	link := safeString(b["link"], 300)
	id := ""
	err := h.st.Update(func(st *store.State) error {
		item := pushNotification(st, "", "announce", title, body, link)
		id = strVal(item, "id")
		return st.Save("notifications")
	})
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "id": id})
}
