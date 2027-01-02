// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package judge

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"os"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
)

// WSL 判题执行器（Windows）：在 WSL2 发行版内使用 isolate 沙箱。
// WSL2 不可用（未安装、无 WSL2 发行版、无 isolate）时回退到 Windows 本机进程。

type wslState struct {
	Checked      bool
	Available    bool
	Reason       string
	Distro       string
	Version      string
	Binary       string
	CgRoot       string
	CgKeeper     string
	CgMode       bool
	DebianFamily bool
	Tools        map[string]string
}

func (s wslState) toIsoMap() map[string]any {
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
		"wsl":          true,
		"distro":       s.Distro,
	}
}

// decodeWSLText wsl.exe 自身输出可能是 UTF-16LE（未设 WSL_UTF8 时）；有 NUL 字节则按 UTF-16LE 解码。
func decodeWSLText(b []byte) string {
	if bytes.IndexByte(b, 0) < 0 {
		return string(b)
	}
	if len(b)%2 == 1 {
		b = b[:len(b)-1]
	}
	u := make([]uint16, 0, len(b)/2)
	for i := 0; i+1 < len(b); i += 2 {
		u = append(u, binary.LittleEndian.Uint16(b[i:i+2]))
	}
	if len(u) > 0 && u[0] == 0xFEFF {
		u = u[1:]
	}
	return string(utf16.Decode(u))
}

// wslRun 通过 wsl.exe -d <distro> -- <argv...> 执行命令（stdin 可选）。
func (j *Judge) wslRun(distro string, stdin []byte, timeout time.Duration, argv ...string) (stdout []byte, stderr []byte, code int, err error) {
	if len(argv) == 0 {
		return nil, nil, -1, errors.New("empty argv")
	}
	// --exec（-e）按原样传递参数，不做默认 shell 解析；否则 `sh -c '...' sh 参数` 的尾随参数会丢失。
	args := append([]string{"-d", distro, "--exec"}, argv...)
	cmd := exec.Command("wsl.exe", args...)
	cmd.Env = append(os.Environ(), "WSL_UTF8=1")
	hideWindow(cmd)
	if stdin != nil {
		cmd.Stdin = bytes.NewReader(stdin)
	}
	var outBuf, errBuf cappedBuffer
	outBuf.cap = 72 * 1024 * 1024
	errBuf.cap = 1 * 1024 * 1024
	cmd.Stdout = &outBuf
	cmd.Stderr = &errBuf
	if err := cmd.Start(); err != nil {
		return nil, []byte(err.Error()), -1, err
	}
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case werr := <-done:
		code := 0
		if werr != nil {
			if ee, ok := werr.(*exec.ExitError); ok {
				code = ee.ExitCode()
			} else {
				code = -1
			}
		}
		return outBuf.Bytes(), errBuf.Bytes(), code, nil
	case <-timer.C:
		_ = cmd.Process.Kill()
		<-done
		return nil, errBuf.Bytes(), -1, contextDeadlineErr()
	}
}

func contextDeadlineErr() error { return errors.New("wsl command timeout") }

func (j *Judge) wslListDistros() ([]string, string) {
	cmd := exec.Command("wsl.exe", "-l", "-v")
	cmd.Env = append(os.Environ(), "WSL_UTF8=1")
	hideWindow(cmd)
	var outBuf, errBuf bytes.Buffer
	cmd.Stdout = &outBuf
	cmd.Stderr = &errBuf
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(decodeWSLText(errBuf.Bytes()))
		if msg == "" {
			msg = err.Error()
		}
		return nil, msg
	}
	text := decodeWSLText(outBuf.Bytes())
	defaultDistro := ""
	list := []string{}
	for _, rawLine := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		isDefault := strings.HasPrefix(line, "*")
		if isDefault {
			line = strings.TrimSpace(strings.TrimPrefix(line, "*"))
		}
		fields := strings.Fields(line)
		if len(fields) < 3 {
			continue
		}
		if strings.EqualFold(fields[2], "VERSION") {
			continue
		}
		ver, err := strconv.Atoi(fields[2])
		if err != nil || ver != 2 {
			continue
		}
		list = append(list, fields[0])
		if isDefault {
			defaultDistro = fields[0]
		}
	}
	if defaultDistro != "" {
		return list, defaultDistro
	}
	if len(list) > 0 {
		return list, list[0]
	}
	return nil, ""
}

func (j *Judge) findWSLDistro() (string, string) {
	if v := strings.TrimSpace(os.Getenv("OJQ_WSL_DISTRO")); v != "" {
		return v, ""
	}
	list, def := j.wslListDistros()
	if len(list) > 0 {
		return def, ""
	}
	if def == "" {
		return "", "未检测到可用的 WSL2 发行版（未安装 WSL 或没有 WSL2 发行版）"
	}
	return "", def
}

const wslProbeScript = `set +e
if [ -r /etc/os-release ]; then
  v=$(sed -n 's/^ID=//p' /etc/os-release | head -n1 | tr -d '"'"'"); echo "os_id=$v"
  v=$(sed -n 's/^ID_LIKE=//p' /etc/os-release | head -n1 | tr -d '"'"'"); echo "os_like=$v"
fi
[ -f /etc/debian_version ] && echo has_debian_version=1 || echo has_debian_version=0
command -v dpkg >/dev/null 2>&1 && echo has_dpkg=1 || echo has_dpkg=0
iso=$(command -v isolate 2>/dev/null)
echo "isolate_path=$iso"
cg_root=
if [ -n "$iso" ]; then
  "$iso" --version 2>/dev/null | head -n1 | sed 's/^/isolate_version_line=/'
  cg_root=$("$iso" --print-cg-root 2>/dev/null | head -n1 | tr -d '\r\n')
  echo "cg_root=$cg_root"
fi
keeper1=$(systemctl is-active isolate-cg-keeper.service 2>/dev/null)
keeper2=$(systemctl is-active isolate.service 2>/dev/null)
echo "keeper1=$keeper1"
echo "keeper2=$keeper2"
for c in gcc g++ clang clang++ python3 javac java go; do
  p=$(command -v "$c" 2>/dev/null)
  if [ -n "$p" ]; then
    rp=$(readlink -f "$p" 2>/dev/null)
    [ -n "$rp" ] && p=$rp
  fi
  echo "tool:$c=$p"
done
first_line() { printf '%s\n' "$1" | sed '/^[[:space:]]*$/d' | head -n1; }
last_line() { printf '%s\n' "$1" | sed '/^[[:space:]]*$/d' | tail -n1; }
probe_state=none
probe_cg_mode=0
probe_box_dir=
probe_err=
if [ -n "$iso" ]; then
  allow_cg=0
  if [ -n "$cg_root" ]; then
    if [ "$keeper1" = "active" ] || [ "$keeper2" = "active" ]; then
      allow_cg=1
    else
      fk="$keeper1"; [ -z "$fk" ] && fk="$keeper2"
      case "$fk" in inactive*) allow_cg=0;; *) allow_cg=1;; esac
    fi
  fi
  if [ "$allow_cg" = "1" ]; then
    out=$("$iso" --box-id=__BOXID__ --cg --init 2>&1); rc=$?
    if [ "$rc" = "0" ]; then
      probe_state=ok; probe_cg_mode=1; probe_box_dir=$(last_line "$out")
    else
      probe_err=$(first_line "$out")
      if printf '%s' "$out" | grep -Eiq 'incompatible control group mode|belongs to a different user|not initialized properly'; then
        "$iso" --box-id=__BOXID__ --cg --cleanup >/dev/null 2>&1
        out=$("$iso" --box-id=__BOXID__ --cg --init 2>&1); rc=$?
        if [ "$rc" = "0" ]; then
          probe_state=ok; probe_cg_mode=1; probe_box_dir=$(last_line "$out"); probe_err=
        else
          probe_err=$(first_line "$out")
        fi
      fi
    fi
  fi
  if [ "$probe_state" != "ok" ]; then
    out=$("$iso" --box-id=__BOXID__ --init 2>&1); rc=$?
    if [ "$rc" = "0" ]; then
      probe_state=ok; probe_cg_mode=0; probe_box_dir=$(last_line "$out"); probe_err=
    else
      probe_state=init_fail
      [ -z "$probe_err" ] && probe_err=$(first_line "$out")
    fi
  fi
  if [ "$probe_state" = "ok" ]; then
    if printf ok > "$probe_box_dir/box/.probe" 2>/dev/null; then
      :
    else
      probe_state=write_fail
      probe_err="写入 .probe 失败"
    fi
    if [ "$probe_cg_mode" = "1" ]; then
      "$iso" --box-id=__BOXID__ --cg --cleanup >/dev/null 2>&1
    else
      "$iso" --box-id=__BOXID__ --cleanup >/dev/null 2>&1
    fi
  fi
fi
echo "probe_state=$probe_state"
echo "probe_cg_mode=$probe_cg_mode"
echo "probe_box_dir=$probe_box_dir"
echo "probe_err=$probe_err"
`

func parseKeyValues(text string) map[string]string {
	kv := map[string]string{}
	for _, line := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		i := strings.Index(line, "=")
		if i <= 0 {
			continue
		}
		kv[strings.TrimSpace(line[:i])] = strings.TrimSpace(line[i+1:])
	}
	return kv
}

// probeWSLLocked 探测 WSL2 中的 isolate（调用方需持有 wslMu；不强制要求持锁的路径由 probeWSL 包装）。
func (j *Judge) probeWSLLocked(force bool) {
	if j.wsl.Checked && !force {
		return
	}
	j.wsl = wslState{Checked: true, Tools: map[string]string{}}
	if !isWindows {
		j.wsl.Reason = "WSL 判题仅在 Windows 上可用"
		return
	}
	distro, reason := j.findWSLDistro()
	if distro == "" {
		j.wsl.Reason = reason
		return
	}
	j.wsl.Distro = distro
	probeID := boxIDs[len(boxIDs)-1]
	probeScript := strings.ReplaceAll(wslProbeScript, "__BOXID__", strconv.Itoa(probeID))
	out, stderr, _, err := j.wslRun(distro, []byte(probeScript), 20*time.Second, "bash", "-s")
	text := decodeWSLText(out)
	if err != nil || strings.TrimSpace(text) == "" {
		msg := strings.TrimSpace(decodeWSLText(stderr))
		if msg == "" && err != nil {
			msg = err.Error()
		}
		j.wsl.Reason = "WSL（" + distro + "）无法执行命令：" + firstNonEmpty(msg, "未知原因")
		return
	}
	kv := parseKeyValues(text)
	dl := ""
	if kv["has_debian_version"] == "1" {
		dl = "/etc/debian_version"
	}
	_ = dl
	debian := isDebianFamilyByRelease("ID="+kv["os_id"]+"\nID_LIKE="+kv["os_like"], kv["has_dpkg"] == "1", kv["has_debian_version"] == "1")
	j.wsl.DebianFamily = debian
	if !debian {
		j.wsl.Reason = "WSL（" + distro + "）不是 Debian / Ubuntu 系，无法使用 isolate 沙箱"
		return
	}
	isoPath := kv["isolate_path"]
	if isoPath == "" {
		j.wsl.Reason = "WSL（" + distro + "）中未安装 isolate（可在 WSL 内运行 tools/isolate-setup.sh 安装）"
		return
	}
	j.wsl.Binary = isoPath
	j.wsl.Version = parseIsolateVersion(kv["isolate_version_line"])
	if root := kv["cg_root"]; root != "" {
		j.wsl.CgRoot = root
		j.wsl.CgMode = true
	}
	keeperUnits := []string{"isolate-cg-keeper.service", "isolate.service"}
	keeperVals := []string{kv["keeper1"], kv["keeper2"]}
	for i, unit := range keeperUnits {
		v := keeperVals[i]
		if v == "active" {
			j.wsl.CgKeeper = unit
			break
		}
		if j.wsl.CgKeeper == "" && v != "" {
			j.wsl.CgKeeper = unit + "(" + v + ")"
		}
	}
	if j.wsl.CgMode && strings.Contains(j.wsl.CgKeeper, "(inactive") {
		j.wsl.CgMode = false
	}

	// 沙箱初始化/可写性/清理已并入单个 WSL 探测脚本，避免多次 wsl.exe 启动开销（每次数百毫秒）。
	if kv["probe_cg_mode"] == "0" {
		j.wsl.CgMode = false
	}
	switch kv["probe_state"] {
	case "ok":
		if kv["probe_box_dir"] == "" {
			j.wsl.Reason = "isolate 未返回沙箱目录"
			return
		}
	case "write_fail":
		j.wsl.Reason = "沙箱目录不可写（" + kv["probe_box_dir"] + "）：" + firstNonEmpty(kv["probe_err"], "写入失败")
		return
	default:
		j.wsl.Reason = "isolate 无法创建沙箱：" + firstNonEmpty(kv["probe_err"], "unknown") +
			"；可在 WSL 内运行 sudo bash tools/isolate-setup.sh --repair 修复"
		return
	}

	j.wsl.Tools["gcc"] = kv["tool:gcc"]
	j.wsl.Tools["g++"] = kv["tool:g++"]
	j.wsl.Tools["clang"] = kv["tool:clang"]
	j.wsl.Tools["clang++"] = kv["tool:clang++"]
	j.wsl.Tools["python3"] = kv["tool:python3"]
	j.wsl.Tools["javac"] = kv["tool:javac"]
	j.wsl.Tools["java"] = kv["tool:java"]
	j.wsl.Tools["go"] = kv["tool:go"]
	j.wsl.Available = true
	j.wsl.Reason = ""
}

func (j *Judge) wslWriteFile(distro, path string, data []byte) error {
	_, stderr, code, err := j.wslRun(distro, data, 15*time.Second, "sh", "-c", "mkdir -p \"$(dirname \"$1\")\" && cat > \"$1\"", "sh", path)
	if err != nil {
		return err
	}
	if code != 0 {
		return errors.New(firstNonEmpty(strings.TrimSpace(decodeWSLText(stderr)), fmt.Sprintf("exit %d", code)))
	}
	return nil
}

func (j *Judge) wslReadCapped(distro, path string, cap int64) []byte {
	out, _, code, err := j.wslRun(distro, nil, 30*time.Second, "head", "-c", strconv.FormatInt(cap, 10), path)
	if err != nil || code != 0 {
		// head 在文件不存在时返回非 0；空文件返回 0
		if len(out) == 0 {
			return nil
		}
	}
	return out
}

func (j *Judge) wslStatSize(distro, path string) int64 {
	out, _, code, err := j.wslRun(distro, nil, 10*time.Second, "stat", "-c", "%s", path)
	if err != nil || code != 0 {
		return 0
	}
	n, _ := strconv.ParseInt(strings.TrimSpace(string(out)), 10, 64)
	return n
}

func (j *Judge) wslListDir(distro, dir string) []string {
	out, _, code, err := j.wslRun(distro, nil, 10*time.Second, "ls", "-1", dir)
	if err != nil || code != 0 {
		return nil
	}
	names := []string{}
	for _, line := range strings.Split(strings.ReplaceAll(string(out), "\r\n", "\n"), "\n") {
		t := strings.TrimSpace(line)
		if t != "" {
			names = append(names, t)
		}
	}
	return names
}

func (j *Judge) wslCopyFiles(distro, srcDir, dstDir string, names []string) error {
	if len(names) == 0 {
		return nil
	}
	argv := []string{"sh", "-c", "src=$1; dst=$2; shift 2; for f in \"$@\"; do cp \"$src/$dst\"/\"$f\" 2>/dev/null; done", "sh"}
	_ = argv
	script := "src=$1; dst=$2; shift 2; for f in \"$@\"; do cp \"$src/$f\" \"$dst/$f\" && chmod 755 \"$dst/$f\" || exit 1; done"
	args := []string{"sh", "-c", script, "sh", srcDir, dstDir}
	args = append(args, names...)
	_, stderr, code, err := j.wslRun(distro, nil, 20*time.Second, args...)
	if err != nil {
		return err
	}
	if code != 0 {
		return errors.New(firstNonEmpty(strings.TrimSpace(decodeWSLText(stderr)), fmt.Sprintf("exit %d", code)))
	}
	return nil
}

func (j *Judge) wslRm(distro, path string) {
	_, _, _, _ = j.wslRun(distro, nil, 10*time.Second, "rm", "-rf", path)
}

func (j *Judge) wslInitBox(distro, bin string, cgMode bool, boxID int) (string, error) {
	mk := func(cg bool) []string {
		args := []string{"--box-id=" + strconv.Itoa(boxID)}
		if cg {
			args = append(args, "--cg")
		}
		return append(args, "--init")
	}
	out, stderr, code, err := j.wslRun(distro, nil, 20*time.Second, append([]string{bin}, mk(cgMode)...)...)
	if err == nil && code == 0 {
		return finishInitBox(string(out))
	}
	msg0 := firstNonEmpty(strings.TrimSpace(decodeWSLText(stderr)), errText(err), "unknown")
	if isoIncompatModeRe.MatchString(msg0) {
		cleanup := []string{bin, "--box-id=" + strconv.Itoa(boxID)}
		if !cgMode {
			cleanup = append(cleanup, "--cg")
		}
		cleanup = append(cleanup, "--cleanup")
		_, _, _, _ = j.wslRun(distro, nil, 15*time.Second, cleanup...)
		out, stderr, code, err = j.wslRun(distro, nil, 20*time.Second, append([]string{bin}, mk(cgMode)...)...)
		if err == nil && code == 0 {
			return finishInitBox(string(out))
		}
	}
	return "", errors.New(msg0)
}

func (j *Judge) wslCleanupBox(distro, bin string, cgMode bool, boxID int) {
	args := []string{bin, "--box-id=" + strconv.Itoa(boxID)}
	if cgMode {
		args = append(args, "--cg")
	}
	args = append(args, "--cleanup")
	_, _, _, _ = j.wslRun(distro, nil, 15*time.Second, args...)
}

type wslSession struct {
	j          *Judge
	distro     string
	bin        string
	cgMode     bool
	compileID  int
	runID      int
	compileDir string
	runDir     string
	opened     bool
}

func (j *Judge) openWSLSession() (*wslSession, error) {
	j.wslMu.Lock()
	j.probeWSLLocked(false)
	if !j.wsl.Available {
		reason := j.wsl.Reason
		j.wslMu.Unlock()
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
		j.wslMu.Unlock()
		return nil, errors.New("没有空闲的 isolate 沙箱")
	}
	for _, id := range ids {
		j.isoBusy[id] = true
	}
	distro := j.wsl.Distro
	bin := j.wsl.Binary
	cgMode := j.wsl.CgMode
	j.wslMu.Unlock()

	s := &wslSession{j: j, distro: distro, bin: bin, cgMode: cgMode, compileID: ids[0], runID: ids[1]}
	if err := s.open(); err != nil {
		s.close()
		s.release()
		return nil, err
	}
	return s, nil
}

func (s *wslSession) release() {
	s.j.isoMu.Lock()
	delete(s.j.isoBusy, s.compileID)
	delete(s.j.isoBusy, s.runID)
	s.j.isoMu.Unlock()
}

func (s *wslSession) open() error {
	cd, err := s.j.wslInitBox(s.distro, s.bin, s.cgMode, s.compileID)
	if err != nil {
		return err
	}
	s.compileDir = cd
	rd, err := s.j.wslInitBox(s.distro, s.bin, s.cgMode, s.runID)
	if err != nil {
		return err
	}
	s.runDir = rd
	s.opened = true
	return nil
}

func (s *wslSession) filesDir(which string) string {
	if which == "compile" {
		return s.compileDir + "/box"
	}
	return s.runDir + "/box"
}

func (s *wslSession) writeFile(which, name string, data []byte) error {
	return s.j.wslWriteFile(s.distro, s.filesDir(which)+"/"+name, data)
}

func (s *wslSession) readFile(which, name string, cap int64) []byte {
	return s.j.wslReadCapped(s.distro, s.filesDir(which)+"/"+name, cap)
}

func (s *wslSession) listCompileFiles(re *regexp.Regexp) []string {
	names := s.j.wslListDir(s.distro, s.filesDir("compile"))
	out := []string{}
	for _, n := range names {
		if re.MatchString(n) {
			out = append(out, n)
		}
	}
	return out
}

func (s *wslSession) copyCompileToRun(names []string) error {
	return s.j.wslCopyFiles(s.distro, s.filesDir("compile"), s.filesDir("run"), names)
}

func (s *wslSession) outSize(which, name string) int64 {
	return s.j.wslStatSize(s.distro, s.filesDir(which)+"/"+name)
}

func (s *wslSession) execCompile(opt boxExecOpts) boxExecResult {
	return s.j.execInBoxWSL(s.distro, s.bin, s.cgMode, s.compileID, opt)
}

func (s *wslSession) execRun(opt boxExecOpts) boxExecResult {
	return s.j.execInBoxWSL(s.distro, s.bin, s.cgMode, s.runID, opt)
}

func (s *wslSession) close() {
	if s.opened {
		s.j.wslCleanupBox(s.distro, s.bin, s.cgMode, s.compileID)
		s.j.wslCleanupBox(s.distro, s.bin, s.cgMode, s.runID)
		s.opened = false
	}
}

// execInBoxWSL 在 WSL 的 isolate box 内执行一次命令。
func (j *Judge) execInBoxWSL(distro, bin string, cgMode bool, boxID int, opt boxExecOpts) boxExecResult {
	j.isoMu.Lock()
	j.isoSeq++
	seq := j.isoSeq
	j.isoMu.Unlock()
	metaFile := fmt.Sprintf("/tmp/.iso-meta-%d-%d-%d.txt", os.Getpid(), boxID, seq)
	args := append([]string{bin}, buildIsolateArgs(boxID, cgMode, metaFile, opt)...)

	hardMs := opt.wallMs
	if hardMs <= 0 {
		hardMs = opt.timeMs
	}
	if hardMs <= 0 {
		hardMs = 1000
	}
	hardMs = int(math.Max(6000, float64(hardMs+wslWallGraceMs+3000)))

	_, stderr, _, err := j.wslRun(distro, nil, time.Duration(hardMs)*time.Millisecond, args...)
	killedByUs := err != nil && strings.Contains(err.Error(), "timeout")
	rawBytes := j.wslReadCapped(distro, metaFile, 256*1024)
	_, _, _, _ = j.wslRun(distro, nil, 10*time.Second, "rm", "-f", metaFile)
	return finalizeBoxResult(string(rawBytes), decodeWSLText(stderr), killedByUs, opt)
}
