// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const desktopVersion = "1.5.5-alpha1"

var updateSources = map[string]string{
	"github":  "https://api.github.com/repos/sgap-guard/OJqACM/releases/latest",
	"gitee":   "https://gitee.com/api/v5/repos/sgap_guard/ojq-acm/releases/latest",
	"atomgit": "https://api.atomgit.com/api/v5/repos/sgap_guard/OJqACM/releases/latest",
}

type releaseAsset struct {
	Name string `json:"name"`
	URL  string `json:"browser_download_url"`
}
type releaseInfo struct {
	Tag    string         `json:"tag_name"`
	Assets []releaseAsset `json:"assets"`
}

type updateResult struct {
	Available bool   `json:"available"`
	Current   string `json:"current"`
	Latest    string `json:"latest"`
	Source    string `json:"source"`
	Asset     string `json:"asset"`
	URL       string `json:"url"`
	Message   string `json:"message"`
}

func (h *Handler) update(w http.ResponseWriter, r *http.Request) {
	b, ok := h.mustJSON(w, r, 64*1024)
	if !ok {
		return
	}
	source := strings.ToLower(strings.TrimSpace(strVal(b, "source")))
	if source == "" {
		source = "atomgit"
	}
	endpoint, ok := updateSources[source]
	if !ok {
		writeErr(w, http.StatusBadRequest, "不支持的下载源")
		return
	}
	if runtime.GOOS != "windows" {
		writeErr(w, http.StatusBadRequest, "桌面端自动更新仅支持 Windows")
		return
	}
	info, err := fetchRelease(endpoint)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	result := updateResult{Current: desktopVersion, Latest: info.Tag, Source: source}
	if !versionNewer(info.Tag, desktopVersion) {
		result.Message = "暂无可用更新"
		writeJSON(w, http.StatusOK, result)
		return
	}
	for _, a := range info.Assets {
		if strings.Contains(strings.ToLower(a.Name), "windows-amd64-portable.zip") && strings.HasPrefix(a.URL, "https://") {
			result.Available = true
			result.Asset = a.Name
			result.URL = a.URL
			break
		}
	}
	if !result.Available {
		writeErr(w, http.StatusBadGateway, "最新版本未提供 Windows x64 更新包")
		return
	}
	apply, _ := b["apply"].(bool)
	if !apply {
		writeJSON(w, http.StatusOK, result)
		return
	}
	archive, err := downloadUpdate(result.URL)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	if err := launchUpdate(archive); err != nil {
		_ = os.Remove(archive)
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "started": true})
	time.AfterFunc(1200*time.Millisecond, func() { os.Exit(0) })
}

func fetchRelease(endpoint string) (releaseInfo, error) {
	req, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		return releaseInfo{}, err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "OJqACM-Updater")
	resp, err := (&http.Client{Timeout: 30 * time.Second}).Do(req)
	if err != nil {
		return releaseInfo{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return releaseInfo{}, fmt.Errorf("Release 接口返回 HTTP %d", resp.StatusCode)
	}
	var info releaseInfo
	if err := json.NewDecoder(io.LimitReader(resp.Body, 2*1024*1024)).Decode(&info); err != nil {
		return releaseInfo{}, fmt.Errorf("解析 Release 失败: %w", err)
	}
	if strings.TrimSpace(info.Tag) == "" {
		return releaseInfo{}, errors.New("Release 缺少版本号")
	}
	return info, nil
}

func versionNewer(latest, current string) bool {
	parse := func(s string) []int {
		s = strings.TrimPrefix(strings.TrimSpace(s), "v")
		parts := strings.Split(s, ".")
		out := make([]int, len(parts))
		for i, p := range parts {
			n, _ := strconv.Atoi(strings.TrimFunc(p, func(r rune) bool { return r < '0' || r > '9' }))
			out[i] = n
		}
		return out
	}
	a, b := parse(latest), parse(current)
	for i := 0; i < len(a) || i < len(b); i++ {
		var x, y int
		if i < len(a) {
			x = a[i]
		}
		if i < len(b) {
			y = b[i]
		}
		if x != y {
			return x > y
		}
	}
	return false
}

func downloadUpdate(url string) (string, error) {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "OJqACM-Updater")
	resp, err := (&http.Client{Timeout: 15 * time.Minute}).Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("下载更新包失败: HTTP %d", resp.StatusCode)
	}
	f, err := os.CreateTemp("", "OJqACM-update-*.zip")
	if err != nil {
		return "", err
	}
	path := f.Name()
	if _, err := io.Copy(f, resp.Body); err != nil {
		f.Close()
		os.Remove(path)
		return "", err
	}
	if err := f.Close(); err != nil {
		os.Remove(path)
		return "", err
	}
	return path, nil
}

func launchUpdate(archive string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	dir := filepath.Dir(exe)
	helper := filepath.Join(dir, "update.exe")
	if st, err := os.Stat(helper); err != nil || st.IsDir() {
		return errors.New("未找到 update.exe")
	}
	cmd := exec.Command(helper,
		"--pid", strconv.Itoa(os.Getpid()),
		"--archive", archive,
		"--target", dir,
		"--exe", "OJqACM.exe",
	)
	cmd.Dir = dir
	return cmd.Start()
}
