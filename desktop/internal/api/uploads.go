// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"crypto/sha1"
	"encoding/base64"
	"encoding/hex"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"ojqacm/desktop/internal/store"
)

var uploadNameRe = regexp.MustCompile("^[A-Za-z0-9_-]+\\.(png|jpe?g|gif|webp)$")
var dataURLRe = regexp.MustCompile("(?i)^data:image/([a-z+]+);base64,")

func (h *Handler) uploadCreate(w http.ResponseWriter, r *http.Request) {
	b, ok := h.mustJSON(w, r, 12*1024*1024)
	if !ok {
		return
	}
	name := strings.TrimSpace(safeString(b["name"], 200))
	raw := safeString(b["data"], 20*1024*1024)
	if raw == "" {
		writeErr(w, http.StatusBadRequest, "缺少图片数据")
		return
	}
	byMime := map[string]string{"png": "png", "jpeg": "jpg", "jpg": "jpg", "gif": "gif", "webp": "webp"}
	b64 := raw
	ext := ""
	if m := dataURLRe.FindStringSubmatch(raw); len(m) == 2 {
		b64 = raw[len(m[0]):]
		ext = byMime[strings.ToLower(m[1])]
	}
	if ext == "" {
		e := strings.ToLower(strings.TrimPrefix(filepath.Ext(name), "."))
		if e == "jpeg" {
			e = "jpg"
		}
		ext = byMime[e]
	}
	if ext == "" {
		writeErr(w, http.StatusBadRequest, "仅支持 png / jpg / gif / webp")
		return
	}
	b64 = strings.NewReplacer("\r", "", "\n", "", " ", "", "\t", "").Replace(b64)
	buf, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "图片数据无效")
		return
	}
	if len(buf) == 0 {
		writeErr(w, http.StatusBadRequest, "图片数据为空")
		return
	}
	if len(buf) > 4*1024*1024 {
		writeErr(w, http.StatusBadRequest, "图片超过 4 MB")
		return
	}
	sigOK := false
	switch ext {
	case "png":
		sigOK = len(buf) >= 4 && string(buf[1:4]) == "PNG"
	case "jpg":
		sigOK = len(buf) >= 2 && buf[0] == 0xFF && buf[1] == 0xD8
	case "gif":
		sigOK = len(buf) >= 3 && string(buf[:3]) == "GIF"
	case "webp":
		sigOK = len(buf) >= 4 && string(buf[:4]) == "RIFF"
	}
	if !sigOK {
		writeErr(w, http.StatusBadRequest, "图片内容与扩展名不符")
		return
	}
	sum := sha1.Sum(buf)
	filename := hex.EncodeToString(sum[:])[:24] + "." + ext
	uploadDir := filepath.Join(h.st.DataDir(), "uploads")
	if err := os.MkdirAll(uploadDir, 0o755); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if err := os.WriteFile(filepath.Join(uploadDir, filename), buf, 0o644); err != nil {
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"url": "/uploads/" + filename, "size": len(buf)})
}

func (h *Handler) uploadGet(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if !uploadNameRe.MatchString(name) {
		writeErr(w, http.StatusBadRequest, "非法的文件名")
		return
	}
	fp := filepath.Join(h.st.DataDir(), "uploads", name)
	f, err := os.Open(fp)
	if err != nil {
		writeErr(w, http.StatusNotFound, "文件不存在")
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		writeErr(w, http.StatusNotFound, "文件不存在")
		return
	}
	ct := "application/octet-stream"
	switch strings.ToLower(filepath.Ext(name)) {
	case ".png":
		ct = "image/png"
	case ".jpg", ".jpeg":
		ct = "image/jpeg"
	case ".gif":
		ct = "image/gif"
	case ".webp":
		ct = "image/webp"
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "public, max-age=31536000")
	http.ServeContent(w, r, name, info.ModTime(), f)
}

var _ = store.NowISO
