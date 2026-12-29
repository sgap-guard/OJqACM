// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// isolate 沙箱执行层（Linux 原生）。Windows 不使用本文件的 probe（改由 WSL，见 wsl.go）。

const (
	wslWallGraceMs  = 8000
	sandboxEnvPath  = "/usr/local/bin:/usr/bin:/bin"
	isolateTimeoutC = 30000
)

var boxIDs = []int{0, 1, 2, 3}

var visibleRoots = []string{"/usr/", "/lib/", "/lib32/", "/lib64/", "/bin/", "/sbin/", "/etc/", "/opt/"}

var debianIDs = map[string]bool{
	"debian": true, "ubuntu": true, "kubuntu": true, "lubuntu": true, "xubuntu": true,
	"ubuntukylin": true, "ubuntu-kylin": true, "ubuntustudio": true, "ubuntumate": true,
	"ubuntubudgie": true, "ubuntucinnamon": true, "linuxmint": true, "lmde": true,
	"kali": true, "devuan": true, "deepin": true, "uos": true, "openkylin": true,
	"kylin": true, "neokylin": true, "nf": true, "founder": true, "zhongkefangde": true,
	"pop": true, "elementary": true, "zorin": true, "mx": true, "parrot": true, "raspbian": true,
}

var (
	isolateVersionRe  = regexp.MustCompile("(\\d+\\.\\d+(?:\\.\\d+)?)")
	isoIncompatModeRe = regexp.MustCompile("(?i)incompatible control group mode|belongs to a different user|not initialized properly")
)

type isoState struct {
	Checked      bool   `json:"checked"`
	Available    bool   `json:"available"`
	Reason       string `json:"reason"`
	Version      string `json:"version"`
	Binary       string `json:"binary"`
	CgRoot       string `json:"cgRoot"`
	CgKeeper     string `json:"cgKeeper"`
	CgMode       bool   `json:"cgMode"`
	DebianFamily bool   `json:"debianFamily"`
}

func (s isoState) toMap() map[string]any {
	return map[string]any{
		"checked":      s.Checked,
		"available":    s.Available,
		"reason":       s.Reason,
		"version":      s.Version,
		"binary":       s.Binary,
		"cgRoot":       s.CgRoot,
		"cgKeeper":     s.CgKeeper,
		"cgMode":       s.CgMode,
		"debianFamily": s.DebianFamily,
	}
}

type syncCmdResult struct {
	Stdout string
	Stderr string
	Status int
	Err    error
}

// runSyncCmd 同步执行短命令（探测用）。
func runSyncCmd(name string, args []string, timeoutMs int) syncCmdResult {
	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(timeoutMs)*time.Millisecond)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	hideWindow(cmd)
	var out, errBuf bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errBuf
	err := cmd.Run()
	status := 0
	if err != nil {
		if ee, ok := err.(*exec.ExitError); ok {
			status = ee.ExitCode()
			err = nil
		} else {
			status = -1
		}
	}
	return syncCmdResult{Stdout: out.String(), Stderr: errBuf.String(), Status: status, Err: err}
}

func lastNonEmptyLine(text string) string {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		t := strings.TrimSpace(lines[i])
		if t != "" {
			return t
		}
	}
	return ""
}

func parseIsolateVersion(text string) string {
	if m := isolateVersionRe.FindStringSubmatch(text); len(m) == 2 {
		return m[1]
	}
	return ""
}

func findIsolateBinary() string {
	if v := os.Getenv("ISOLATE_BIN"); v != "" {
		if st, err := os.Stat(v); err == nil && !st.IsDir() {
			return v
		}
	}
	for _, p := range []string{"/usr/local/bin/isolate", "/usr/bin/isolate", "/usr/local/sbin/isolate"} {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p
		}
	}
	r := runSyncCmd("isolate", []string{"--version"}, 4000)
	if r.Err == nil && r.Status == 0 {
		return "isolate"
	}
	return ""
}

func normOSField(s string) string {
	s = strings.NewReplacer("\"", "", "'", "").Replace(strings.TrimSpace(s))
	return strings.ToLower(s)
}

// isDebianFamilyByRelease 纯函数：根据 os-release 内容、dpkg 是否存在、debian_version 是否存在判断。
func isDebianFamilyByRelease(osr string, hasDpkg, hasDebianVersion bool) bool {
	id := ""
	like := ""
	for _, line := range strings.Split(strings.ReplaceAll(osr, "\r\n", "\n"), "\n") {
		if strings.HasPrefix(line, "ID=") {
			id = normOSField(line[3:])
		} else if strings.HasPrefix(line, "ID_LIKE=") {
			like = normOSField(line[9:])
		}
	}
	if debianIDs[id] {
		return true
	}
	for _, tok := range strings.Fields(like) {
		if tok == "debian" || tok == "ubuntu" {
			return true
		}
	}
	return hasDpkg && hasDebianVersion
}

func isDebianFamily() bool {
	osrFile := os.Getenv("OJ_OS_RELEASE")
	useFallback := osrFile == ""
	if osrFile == "" {
		osrFile = "/etc/os-release"
	}
	osrBytes, err := os.ReadFile(osrFile)
	osr := ""
	if err == nil {
		osr = string(osrBytes)
	}
	hasDpkg := false
	hasDebianVersion := false
	if useFallback {
		for _, p := range []string{"/usr/bin/dpkg", "/bin/dpkg", "/usr/bin/dpkg-query"} {
			if st, err := os.Stat(p); err == nil && !st.IsDir() {
				hasDpkg = true
				break
			}
		}
		if _, err := os.Stat("/etc/debian_version"); err == nil {
			hasDebianVersion = true
		}
	}
	return isDebianFamilyByRelease(osr, hasDpkg, hasDebianVersion)
}

func permissionHint(bin string) string {
	st, err := os.Stat(bin)
	if err != nil {
		return ""
	}
	mode := st.Mode().Perm()
	if st.Mode()&os.ModeSetuid == 0 {
		return fmt.Sprintf("isolate 已安装，但缺少 setuid 位（当前 %04o），普通用户无法运行：执行 sudo chown root:root %s && sudo chmod 4754 %s，或运行 sudo bash tools/isolate-setup.sh 自动修复", mode, bin, bin)
	}
	return "isolate 已安装（" + fmt.Sprintf("%04o", mode) + "），但当前用户无权执行：运行 sudo bash tools/isolate-setup.sh（自动加入 isolate 组并设置 ACL），或单独授权 sudo setfacl -m u:<你的用户名>:r-x " + bin + "；完成后点「重新检测 isolate」，无需重启服务"
}

func hasPermissionErrText(r syncCmdResult) bool {
	text := strings.ToLower(r.Stderr + " " + errText(r.Err))
	return strings.Contains(text, "permission denied") || strings.Contains(strings.ToLower(r.Stderr), "权限不够") ||
		strings.Contains(text, "must be setuid") || strings.Contains(text, "setuid root")
}

func errText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// probeNativeIsolateLocked 探测 isolate（调用方需持有 isoMu）。
func (j *Judge) probeNativeIsolateLocked(force bool) {
	if j.iso.Checked && !force {
		return
	}
	j.iso = isoState{Checked: true, DebianFamily: !isWindows && isDebianFamily()}
	if isWindows {
		j.iso.Reason = "Windows 平台不启用 isolate，判题使用本地进程"
		return
	}
	if !j.iso.DebianFamily {
		j.iso.Reason = "本项目 Linux 沙箱仅支持 Debian / Ubuntu 系；当前发行版使用本机进程判题"
		return
	}
	bin := findIsolateBinary()
	if bin == "" {
		j.iso.Reason = "未安装 isolate（Debian / Ubuntu 可运行 tools/isolate-setup.sh 安装）"
		return
	}
	j.iso.Binary = bin

	ver := runSyncCmd(bin, []string{"--version"}, 5000)
	if ver.Err != nil || ver.Status != 0 {
		errTxt := strings.TrimSpace(ver.Stderr)
		if errTxt == "" && ver.Err != nil {
			errTxt = ver.Err.Error()
		}
		if hasPermissionErrText(ver) {
			if h := permissionHint(bin); h != "" {
				j.iso.Reason = h
			} else {
				j.iso.Reason = "isolate 无法执行：" + firstNonEmpty(errTxt, "权限不足")
			}
		} else {
			j.iso.Reason = "isolate 无法执行：" + firstNonEmpty(errTxt, "未知原因")
		}
		return
	}
	j.iso.Version = parseIsolateVersion(ver.Stdout)

	cg := runSyncCmd(bin, []string{"--print-cg-root"}, 5000)
	if cg.Err == nil && cg.Status == 0 {
		j.iso.CgRoot = strings.TrimSpace(cg.Stdout)
		j.iso.CgMode = j.iso.CgRoot != ""
	}
	for _, unit := range []string{"isolate-cg-keeper.service", "isolate.service"} {
		kp := runSyncCmd("systemctl", []string{"is-active", unit}, 5000)
		v := ""
		if kp.Err == nil {
			v = strings.TrimSpace(kp.Stdout)
		}
		if v == "active" {
			j.iso.CgKeeper = unit
			break
		}
		if j.iso.CgKeeper == "" && v != "" {
			j.iso.CgKeeper = unit + "(" + v + ")"
		}
	}
	if j.iso.CgMode && strings.Contains(j.iso.CgKeeper, "(inactive") {
		j.iso.CgMode = false
	}

	probeID := boxIDs[len(boxIDs)-1]
	initArgs := cleanupArgsFor("", probeID, j.iso.CgMode)
	initArgs = append(initArgs, "--init")
	initR := runSyncCmd(bin, initArgs, 10000)
	if (initR.Err != nil || initR.Status != 0) && j.iso.CgMode {
		j.iso.CgMode = false
		initR = runSyncCmd(bin, []string{"--box-id=" + strconv.Itoa(probeID), "--init"}, 10000)
	}
	if initR.Err != nil || initR.Status != 0 {
		msg := strings.TrimSpace(initR.Stderr)
		if msg == "" && initR.Err != nil {
			msg = initR.Err.Error()
		}
		j.iso.Reason = "isolate 无法创建沙箱：" + firstNonEmpty(msg, "未知原因") +
			"；普通用户权限不足时运行 sudo OJ_USER=<服务用户> bash tools/isolate-setup.sh --repair"
		return
	}
	boxDir := lastNonEmptyLine(initR.Stdout)
	if err := os.WriteFile(filepath.Join(boxDir, "box", ".probe"), []byte("ok"), 0o644); err != nil {
		j.iso.Reason = "沙箱目录不可写（" + boxDir + "）：" + err.Error()
		cleanupArgs := append([]string{"--box-id=" + strconv.Itoa(probeID)}, cgFlag(j.iso.CgMode)...)
		cleanupArgs = append(cleanupArgs, "--cleanup")
		runSyncCmd(bin, cleanupArgs, 5000)
		return
	}
	cleanupArgs := append([]string{"--box-id=" + strconv.Itoa(probeID)}, cgFlag(j.iso.CgMode)...)
	cleanupArgs = append(cleanupArgs, "--cleanup")
	runSyncCmd(bin, cleanupArgs, 5000)
	j.iso.Available = true
	j.iso.Reason = ""
}

func cgFlag(cgMode bool) []string {
	if cgMode {
		return []string{"--cg"}
	}
	return nil
}

func cleanupArgsFor(bin string, boxID int, cgMode bool) []string {
	return []string{"--box-id=" + strconv.Itoa(boxID)}
}

// boxVisible 编译器路径在 isolate 沙箱内是否可见（WSL 的 Linux 路径在 Windows 上也以 / 开头）。
func boxVisible(hostPath string) bool {
	if hostPath == "" {
		return false
	}
	if !strings.HasPrefix(hostPath, "/") && !filepath.IsAbs(hostPath) {
		return false
	}
	for _, root := range visibleRoots {
		if strings.HasPrefix(hostPath, root) {
			return true
		}
	}
	return false
}

/* ---------------- box 执行 ---------------- */

type boxExecOpts struct {
	argv      []string
	env       map[string]string
	stdin     string
	stdout    string
	stderr    string
	timeMs    int
	wallMs    int
	memKB     int
	cgMemKB   int
	stackKB   int
	processes int
	metaDir   string
	chdir     string
}

type boxExecResult struct {
	Status        string
	Msg           string
	ExitCode      *int
	Signal        *int
	TimeMs        int
	WallMs        int
	MemoryKB      int
	CgKB          int
	Meta          map[string]string
	IsolateStderr string
}

type boxSession interface {
	writeFile(which, name string, data []byte) error
	readFile(which, name string, cap int64) []byte
	listCompileFiles(re *regexp.Regexp) []string
	copyCompileToRun(names []string) error
	outSize(which, name string) int64
	execCompile(opt boxExecOpts) boxExecResult
	execRun(opt boxExecOpts) boxExecResult
	close()
}

func parseMeta(text string) map[string]string {
	meta := map[string]string{}
	for _, line := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		i := strings.Index(line, ":")
		if i <= 0 {
			continue
		}
		meta[strings.TrimSpace(line[:i])] = strings.TrimSpace(line[i+1:])
	}
	return meta
}

func toNum(v string) float64 {
	f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
	if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
		return 0
	}
	return f
}

func timeMsOfMeta(meta map[string]string) int {
	raw, ok := meta["time"]
	if !ok || raw == "" {
		return 0
	}
	n, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
	if err != nil || math.IsNaN(n) || math.IsInf(n, 0) {
		return 0
	}
	return int(math.Max(1, math.Round(n*1000)))
}

func classifyMeta(meta map[string]string, killedByUs bool, opt boxExecOpts) (string, string) {
	status := strings.ToUpper(meta["status"])
	message := meta["message"]
	memLimitKB := float64(opt.cgMemKB)
	peak := 0
	if rss := toNum(meta["max-rss"]); rss > 0 {
		peak = int(math.Round(rss))
	}
	if cg := toNum(meta["cg-mem"]); cg > 0 {
		if v := int(math.Round(cg)); v > peak {
			peak = v
		}
	}
	overMem := memLimitKB > 0 && peak > 0 && float64(peak) >= memLimitKB*0.95
	memSuffix := ""
	if memLimitKB > 0 {
		memSuffix = fmt.Sprintf("（限制 %d MB）", int(math.Round(memLimitKB/1024)))
	}
	if killedByUs {
		return "se", "isolate 执行超出外部兜底时间，已被强制终止"
	}
	switch status {
	case "XX":
		return "se", "沙箱内部错误：" + firstNonEmpty(message, "未知原因")
	case "TO":
		return "tle", fmt.Sprintf("运行超时（限制 %d ms）", int(math.Round(float64(opt.timeMs))))
	case "SG":
		if overMem || strings.Contains(strings.ToLower(message), "memory") {
			if memLimitKB > 0 {
				return "mle", "内存超限" + memSuffix
			}
			return "mle", "内存超限"
		}
		msg := message
		if msg == "" {
			sig := meta["exitsig"]
			if sig == "" {
				sig = "?"
			}
			msg = "signal " + sig
		}
		return "re", "进程被信号终止：" + msg
	case "RE":
		code := meta["exitcode"]
		if code == "" {
			code = "?"
		}
		msg := "运行错误（退出码 " + code + "）"
		if message != "" {
			msg += "：" + message
		}
		return "re", msg
	}
	if killed, ok := meta["killed"]; ok && killed != "" && overMem {
		return "mle", "内存超限" + memSuffix
	}
	if code, ok := meta["exitcode"]; ok && code != "" {
		if n, err := strconv.Atoi(code); err == nil && n != 0 {
			msg := "运行错误（退出码 " + code + "）"
			if message != "" {
				msg += "：" + message
			}
			return "re", msg
		}
	}
	if code, ok := meta["exitcode"]; (!ok || code == "" || code == "0") && meta["exitsig"] != "" {
		if overMem {
			return "mle", "内存超限"
		}
		return "re", "进程被信号终止（signal " + meta["exitsig"] + "）"
	}
	return "ok", ""
}

func buildIsolateArgs(boxID int, cgMode bool, metaFile string, opt boxExecOpts) []string {
	args := []string{"--box-id=" + strconv.Itoa(boxID)}
	if cgMode {
		args = append(args, "--cg")
		if opt.cgMemKB > 0 {
			args = append(args, "--cg-mem="+strconv.Itoa(int(math.Max(1024, math.Round(float64(opt.cgMemKB))))))
		}
		if opt.processes > 0 {
			args = append(args, "--processes="+strconv.Itoa(opt.processes))
		}
	}
	if opt.memKB > 0 {
		args = append(args, "--mem="+strconv.Itoa(int(math.Max(1024, math.Round(float64(opt.memKB))))))
	}
	if opt.stackKB > 0 {
		args = append(args, "--stack="+strconv.Itoa(int(math.Max(1, math.Round(float64(opt.stackKB))))))
	}
	if opt.timeMs > 0 {
		args = append(args, fmt.Sprintf("--time=%.3f", float64(int(math.Round(float64(opt.timeMs))))/1000))
	}
	if opt.wallMs > 0 {
		args = append(args, fmt.Sprintf("--wall-time=%.3f", float64(int(math.Round(float64(opt.wallMs))))/1000))
	}
	env := map[string]string{"PATH": sandboxEnvPath, "LANG": "C.UTF-8", "HOME": "/tmp", "TMPDIR": "/tmp"}
	for k, v := range opt.env {
		env[k] = v
	}
	keys := make([]string, 0, len(env))
	for k := range env {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		args = append(args, "--env="+k+"="+env[k])
	}
	args = append(args, "--meta="+metaFile)
	if opt.stdin != "" {
		args = append(args, "--stdin="+opt.stdin)
	}
	if opt.stdout != "" {
		args = append(args, "--stdout="+opt.stdout)
	}
	if opt.stderr != "" {
		args = append(args, "--stderr="+opt.stderr)
	}
	if opt.chdir != "" {
		args = append(args, "--chdir="+opt.chdir)
	}
	args = append(args, "--run", "--")
	args = append(args, opt.argv...)
	return args
}

func finalizeBoxResult(rawMeta, stderrText string, killedByUs bool, opt boxExecOpts) boxExecResult {
	if rawMeta == "" {
		msg := "拿不到 isolate 的运行信息（meta 为空）：" + firstNonEmpty(sliceRunes(strings.TrimSpace(stderrText), 300), "")
		return boxExecResult{Status: "se", Msg: msg, IsolateStderr: sliceRunes(stderrText, 4000)}
	}
	meta := parseMeta(rawMeta)
	timeMs := timeMsOfMeta(meta)
	wallMs := int(math.Round(toNum(meta["time-wall"]) * 1000))
	rssKB := int(math.Round(toNum(meta["max-rss"])))
	cgKB := int(math.Round(toNum(meta["cg-mem"])))
	st, msg := classifyMeta(meta, killedByUs, opt)
	memKB := rssKB
	if memKB <= 0 {
		memKB = cgKB
	}
	res := boxExecResult{
		Status: st, Msg: msg, TimeMs: timeMs, WallMs: wallMs,
		MemoryKB: memKB, CgKB: cgKB, Meta: meta, IsolateStderr: sliceRunes(stderrText, 4000),
	}
	if v, ok := meta["exitcode"]; ok && v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			res.ExitCode = &n
		}
	}
	if v, ok := meta["exitsig"]; ok && v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			res.Signal = &n
		}
	}
	return res
}

// execInBoxNative 在原生 isolate box 内执行一次命令。
func (j *Judge) execInBoxNative(bin string, cgMode bool, boxID int, opt boxExecOpts) boxExecResult {
	metaDir := opt.metaDir
	if metaDir == "" {
		metaDir = os.TempDir()
	}
	j.isoMu.Lock()
	j.isoSeq++
	seq := j.isoSeq
	j.isoMu.Unlock()
	metaFile := filepath.Join(metaDir, fmt.Sprintf(".iso-meta-%d-%d-%d.txt", os.Getpid(), boxID, seq))
	args := buildIsolateArgs(boxID, cgMode, metaFile, opt)

	hardMs := opt.wallMs
	if hardMs <= 0 {
		hardMs = opt.timeMs
	}
	if hardMs <= 0 {
		hardMs = 1000
	}
	hardMs = int(math.Max(3000, float64(hardMs+wslWallGraceMs)))

	cmd := exec.Command(bin, args...)
	cmd.Stdin = nil
	cmd.Stdout = nil
	var errBuf cappedBuffer
	errBuf.cap = 8000
	cmd.Stderr = &errBuf
	hideWindow(cmd)
	if err := cmd.Start(); err != nil {
		return boxExecResult{Status: "se", Msg: "无法启动 isolate：" + err.Error()}
	}
	done := make(chan struct{})
	go func() { _ = cmd.Wait(); close(done) }()
	killedByUs := false
	timer := time.NewTimer(time.Duration(hardMs) * time.Millisecond)
	select {
	case <-done:
		timer.Stop()
	case <-timer.C:
		killedByUs = true
		_ = cmd.Process.Kill()
		<-done
	}
	rawBytes, _ := os.ReadFile(metaFile)
	raw := string(rawBytes)
	_ = os.Remove(metaFile)
	return finalizeBoxResult(raw, errBuf.String(), killedByUs, opt)
}

/* ---------------- 原生 isolate 会话：编译 box + 运行 box ---------------- */

type nativeSession struct {
	j          *Judge
	bin        string
	cgMode     bool
	compileID  int
	runID      int
	compileDir string
	runDir     string
	opened     bool
}

func (j *Judge) initIsolateBox(bin string, cgMode bool, boxID int) (string, error) {
	mk := func(cg bool) []string {
		args := []string{"--box-id=" + strconv.Itoa(boxID)}
		if cg {
			args = append(args, "--cg")
		}
		return append(args, "--init")
	}
	r := runSyncCmd(bin, mk(cgMode), 15000)
	if r.Err == nil && r.Status == 0 {
		return finishInitBox(r.Stdout)
	}
	msg0 := strings.TrimSpace(r.Stderr)
	if msg0 == "" && r.Err != nil {
		msg0 = r.Err.Error()
	}
	if isoIncompatModeRe.MatchString(msg0) {
		cleanup := []string{"--box-id=" + strconv.Itoa(boxID)}
		if !cgMode {
			cleanup = append(cleanup, "--cg")
		}
		cleanup = append(cleanup, "--cleanup")
		runSyncCmd(bin, cleanup, 10000)
		r = runSyncCmd(bin, mk(cgMode), 15000)
		if r.Err == nil && r.Status == 0 {
			return finishInitBox(r.Stdout)
		}
	}
	return "", errors.New("isolate 初始化沙箱失败：" + firstNonEmpty(msg0, "unknown"))
}

func finishInitBox(stdout string) (string, error) {
	dir := lastNonEmptyLine(stdout)
	if dir == "" {
		return "", errors.New("isolate 未返回沙箱目录")
	}
	return dir, nil
}

func cleanupIsolateBox(bin string, cgMode bool, boxID int) {
	args := []string{"--box-id=" + strconv.Itoa(boxID)}
	if cgMode {
		args = append(args, "--cg")
	}
	args = append(args, "--cleanup")
	runSyncCmd(bin, args, 10000)
}

func (j *Judge) openNativeSession() (*nativeSession, error) {
	j.isoMu.Lock()
	j.probeNativeIsolateLocked(false)
	if !j.iso.Available {
		reason := j.iso.Reason
		j.isoMu.Unlock()
		return nil, errors.New(firstNonEmpty(reason, "isolate 不可用"))
	}
	ids := []int{}
	for _, id := range boxIDs {
		if !j.isoBusy[id] {
			ids = append(ids, id)
			if len(ids) == 2 {
				break
			}
		}
	}
	if len(ids) < 2 {
		j.isoMu.Unlock()
		return nil, errors.New("没有空闲的 isolate 沙箱")
	}
	for _, id := range ids {
		j.isoBusy[id] = true
	}
	bin := j.iso.Binary
	cgMode := j.iso.CgMode
	j.isoMu.Unlock()

	s := &nativeSession{j: j, bin: bin, cgMode: cgMode, compileID: ids[0], runID: ids[1]}
	if err := s.open(); err != nil {
		s.close()
		s.release()
		return nil, err
	}
	return s, nil
}

func (s *nativeSession) release() {
	s.j.isoMu.Lock()
	delete(s.j.isoBusy, s.compileID)
	delete(s.j.isoBusy, s.runID)
	s.j.isoMu.Unlock()
}

func (s *nativeSession) open() error {
	cd, err := s.j.initIsolateBox(s.bin, s.cgMode, s.compileID)
	if err != nil {
		return err
	}
	s.compileDir = cd
	rd, err := s.j.initIsolateBox(s.bin, s.cgMode, s.runID)
	if err != nil {
		return err
	}
	s.runDir = rd
	s.opened = true
	return nil
}

func (s *nativeSession) filesDir(which string) string {
	if which == "compile" {
		return filepath.Join(s.compileDir, "box")
	}
	return filepath.Join(s.runDir, "box")
}

func (s *nativeSession) writeFile(which, name string, data []byte) error {
	return os.WriteFile(filepath.Join(s.filesDir(which), name), data, 0o644)
}

func (s *nativeSession) readFile(which, name string, cap int64) []byte {
	return readFileCapped(filepath.Join(s.filesDir(which), name), cap)
}

func (s *nativeSession) listCompileFiles(re *regexp.Regexp) []string {
	entries, err := os.ReadDir(s.filesDir("compile"))
	if err != nil {
		return nil
	}
	out := []string{}
	for _, e := range entries {
		if re.MatchString(e.Name()) {
			out = append(out, e.Name())
		}
	}
	return out
}

func (s *nativeSession) copyCompileToRun(names []string) error {
	for _, name := range names {
		src := filepath.Join(s.filesDir("compile"), name)
		dst := filepath.Join(s.filesDir("run"), name)
		data, err := os.ReadFile(src)
		if err != nil {
			return err
		}
		if err := os.WriteFile(dst, data, 0o755); err != nil {
			return err
		}
		_ = os.Chmod(dst, 0o755)
	}
	return nil
}

func (s *nativeSession) outSize(which, name string) int64 {
	st, err := os.Stat(filepath.Join(s.filesDir(which), name))
	if err != nil {
		return 0
	}
	return st.Size()
}

func (s *nativeSession) execCompile(opt boxExecOpts) boxExecResult {
	return s.j.execInBoxNative(s.bin, s.cgMode, s.compileID, opt)
}

func (s *nativeSession) execRun(opt boxExecOpts) boxExecResult {
	return s.j.execInBoxNative(s.bin, s.cgMode, s.runID, opt)
}

func (s *nativeSession) close() {
	if s.opened {
		cleanupIsolateBox(s.bin, s.cgMode, s.compileID)
		cleanupIsolateBox(s.bin, s.cgMode, s.runID)
		s.opened = false
	}
}
