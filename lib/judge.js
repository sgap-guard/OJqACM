// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFile } = require('child_process');
const store = require('./store');
const spjLib = require('./spj');
const notify = require('./notify');
const ws = require('./ws');
const isolate = require('./isolate');
const { LANGUAGES: LANGS, isC, isCxx, isClang } = require('./languages');

const IS_WIN = process.platform === 'win32';
const RUNS_DIR = path.join(store.DATA_DIR, 'runs');
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const COMPILE_TIMEOUT = 30000;

let ENV = null;
const queue = [];
let working = false;
const activeProcs = new Set();

/* 固定策略：Linux 上检测到 isolate 可用就始终使用 isolate；只有 isolate
 * 整体不可用（Windows、非 Debian/Ubuntu、未安装或无权限）时才使用本机进程。
 * 不再读取 sandbox.mode，也不提供自动/本机后端切换。 */
let sandboxFallback = '';

/** 当前实际使用的后端：'isolate' 或 'local'。 */
function activeBackend() {
  if (IS_WIN) return 'local';
  return isolate.available() ? 'isolate' : 'local';
}

function sandboxState() {
  const backend = activeBackend();
  return {
    mode: backend,
    backend,
    platform: process.platform,
    isolate: isolate.info(),
    fallback: sandboxFallback
  };
}

/** 重新探测 isolate（设置页「重新检测」用）。 */
function refreshSandbox() {
  sandboxFallback = '';
  if (!IS_WIN) isolate.probe(true);
  return sandboxState();
}

function init(env) {
  ENV = env;
  sandboxFallback = '';
  if (!IS_WIN) isolate.probe(true);
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const cleanup = () => {
    for (const p of activeProcs) killTree(p);
  };
  process.on('exit', cleanup);
  process.on('SIGINT', () => { cleanup(); process.exit(130); });
  process.on('SIGTERM', () => { cleanup(); process.exit(143); });
}

function updateEnv(env) { ENV = env; }

function baseEnv() {
  const keys = IS_WIN
    ? ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'USERNAME', 'PATHEXT', 'COMSPEC', 'HOME', 'LANG']
    : ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'USER'];
  const env = {};
  for (const k of keys) if (process.env[k] != null) env[k] = process.env[k];
  if (!env.PATH && process.env.Path) env.PATH = process.env.Path;
  return env;
}

const PRLIMIT_AVAILABLE = !IS_WIN && (() => {
  try { return spawnSync('prlimit', ['--version'], { stdio: 'ignore' }).status === 0; }
  catch (e) { return false; }
})();

/** 本机进程的栈限制：Linux 用 prlimit 包一层；Windows 在 C/C++ 链接参数里处理。 */
function wrapStackLimit(cmd, args, stackKB) {
  if (IS_WIN || !stackKB || stackKB <= 0) return { cmd, args };
  if (!PRLIMIT_AVAILABLE) return { error: '系统缺少 prlimit（util-linux），无法应用栈限制' };
  return { cmd: 'prlimit', args: ['--stack=' + (Math.round(stackKB) * 1024), '--', cmd].concat(args) };
}

function killTree(proc) {
  if (!proc || !proc.pid) return;
  try {
    if (IS_WIN) {
      spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      try { process.kill(-proc.pid, 'SIGKILL'); } catch (e) {
        try { process.kill(proc.pid, 'SIGKILL'); } catch (e2) { /* ignore */ }
      }
    }
  } catch (e) { /* ignore */ }
}

function decodeBuffer(buf) {
  if (!buf || !buf.length) return '';
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch (e) {
    try { return new TextDecoder('gb18030', { fatal: true }).decode(buf); }
    catch (e2) { return Buffer.from(buf).toString('utf8'); }
  }
}

function readFileCapped(fp, cap) {
  try {
    const st = fs.statSync(fp);
    const size = Math.min(st.size, cap || MAX_OUTPUT_BYTES + 1);
    const buf = Buffer.alloc(size);
    const fd = fs.openSync(fp, 'r');
    const n = fs.readSync(fd, buf, 0, size, 0);
    fs.closeSync(fd);
    return buf.subarray(0, n);
  } catch (e) {
    return Buffer.alloc(0);
  }
}

/* 异步内存采样。
 * Windows 的 tasklist 单次调用要几十到几百毫秒；若同步调用会阻塞事件循环，
 * 进而把子进程的 close 事件推迟，使 wall clock 全部计入判题耗时（表现为全量 TLE）。
 * 因此采样期间一律异步。 */
function readMemoryKBAsync(pid) {
  return new Promise((resolve) => {
    if (IS_WIN) {
      execFile('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], {
        encoding: 'utf8', windowsHide: true, timeout: 3000
      }, (err, stdout) => {
        if (err || !stdout) return resolve(0);
        const pick = stdout.split(/\r?\n/).find((l) => l.startsWith('"')) || '';
        const m = /"([\d,. ]+)\s*K"\s*$/.exec(pick);
        resolve(m ? (parseInt(m[1].replace(/[^\d]/g, ''), 10) || 0) : 0);
      });
      return;
    }
    fs.readFile('/proc/' + pid + '/status', 'utf8', (err, txt) => {
      if (err || !txt) return resolve(0);
      const m = /VmRSS:\s+(\d+)\s+kB/.exec(txt);
      resolve(m ? parseInt(m[1], 10) : 0);
    });
  });
}

/* 同步内存采样，仅供预热阶段使用：预热不计入判题时间，允许阻塞几十毫秒。
 * 作用是为「正式执行太快、异步采样赶不上」的极短程序留一个兜底内存值。 */
function readMemoryKBSync(pid) {
  try {
    if (IS_WIN) {
      const r = spawnSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], {
        encoding: 'utf8', windowsHide: true, timeout: 3000
      });
      const pick = (r.stdout || '').split(/\r?\n/).find((l) => l.startsWith('"')) || '';
      const m = /"([\d,. ]+)\s*K"\s*$/.exec(pick);
      return m ? (parseInt(m[1].replace(/[^\d]/g, ''), 10) || 0) : 0;
    }
    const txt = fs.readFileSync('/proc/' + pid + '/status', 'utf8');
    const m = /VmRSS:\s+(\d+)\s+kB/.exec(txt);
    return m ? parseInt(m[1], 10) : 0;
  } catch (e) { /* ignore */ }
  return 0;
}

function execCapture(cmd, args, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    let child;
    const out = [];
    const err = [];
    let outSize = 0;
    let errSize = 0;
    let timedOut = false;
    let settled = false;
    try {
      child = spawn(cmd, args, {
        cwd: opts.cwd,
        env: opts.env || process.env,
        windowsHide: true,
        detached: !IS_WIN
      });
    } catch (e) {
      return resolve({ code: -1, stdout: '', stderr: String(e.message || e), timedOut: false, spawnError: true });
    }
    activeProcs.add(child);
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, opts.timeout || COMPILE_TIMEOUT);
    child.stdout.on('data', (d) => { if (outSize < 1024 * 1024) { out.push(d); outSize += d.length; } });
    child.stderr.on('data', (d) => { if (errSize < 1024 * 1024) { err.push(d); errSize += d.length; } });
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeProcs.delete(child);
      resolve({ code: -1, stdout: decodeBuffer(Buffer.concat(out)), stderr: decodeBuffer(Buffer.concat(err)) + '\n' + e.message, timedOut, spawnError: true });
    });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      activeProcs.delete(child);
      resolve({ code: code === null ? -1 : code, signal, timedOut, stdout: decodeBuffer(Buffer.concat(out)), stderr: decodeBuffer(Buffer.concat(err)) });
    });
  });
}

function normalizeLoose(s) {
  return s.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n+$/g, '');
}

function tokensOf(s) {
  return s.replace(/\r\n?/g, '\n').split(/\s+/).filter(Boolean);
}

function makeDiff(actual, expected, strict) {
  const A = actual.replace(/\r\n?/g, '\n').split('\n');
  const E = expected.replace(/\r\n?/g, '\n').split('\n');
  const f = (line) => (strict ? line : line.replace(/[ \t]+$/, ''));
  const max = Math.max(A.length, E.length);
  let at = -1;
  for (let i = 0; i < max; i++) {
    const a = A[i] === undefined ? '\u0000MISSING' : f(A[i]);
    const e = E[i] === undefined ? '\u0000MISSING' : f(E[i]);
    if (a !== e) { at = i; break; }
  }
  if (at === -1) return null;
  const ctxStart = Math.max(0, at - 2);
  const ctxEnd = Math.min(max, at + 3);
  const expectedCtx = [];
  const actualCtx = [];
  for (let i = ctxStart; i < ctxEnd; i++) {
    expectedCtx.push({ no: i + 1, text: (E[i] === undefined ? '' : E[i]).slice(0, 400), missing: i >= E.length });
    actualCtx.push({ no: i + 1, text: (A[i] === undefined ? '' : A[i]).slice(0, 400), missing: i >= A.length });
  }
  return {
    line: at + 1,
    expected: (E[at] === undefined ? '' : E[at]).slice(0, 400),
    actual: (A[at] === undefined ? '' : A[at]).slice(0, 400),
    expectedMissing: at >= E.length,
    actualMissing: at >= A.length,
    expectedCtx,
    actualCtx
  };
}

function compareOutput(actual, expected, strict) {
  const a = actual.replace(/\r\n?/g, '\n');
  const e = expected.replace(/\r\n?/g, '\n');
  if (strict) {
    if (a === e) return { status: 'ac' };
    const ta = tokensOf(a), te = tokensOf(e);
    if (ta.length === te.length && ta.every((v, i) => v === te[i])) {
      return { status: 'pe', diff: makeDiff(a, e, true) };
    }
    return { status: 'wa', diff: makeDiff(a, e, true) };
  }
  if (normalizeLoose(a) === normalizeLoose(e)) return { status: 'ac' };
  const ta = tokensOf(a), te = tokensOf(e);
  if (ta.length === te.length && ta.every((v, i) => v === te[i])) {
    return { status: 'pe', diff: makeDiff(a, e, false) };
  }
  return { status: 'wa', diff: makeDiff(a, e, false) };
}

function distributePoints(tests) {
  if (!tests.length) return [];
  const base = Math.floor(100 / tests.length);
  let rem = 100 - base * tests.length;
  return tests.map((t, i) => {
    if (t && typeof t.points === 'number' && isFinite(t.points)) return Math.max(0, t.points);
    const p = base + (i < rem ? 1 : 0);
    return p;
  });
}

/** clang 模式拒绝万能头；该检查在判题编译前执行，返回可直接展示的编译错误。 */
function clangHeaderError(langKey, code) {
  if (!isClang(langKey)) return '';
  if (/#\s*include\s*[<"]bits\/stdc\+\+\.h[>"]/i.test(String(code || ''))) {
    return '编译错误：' + (isC(langKey) ? 'C(clang)' : 'C++(clang++)') +
      ' 模式不允许使用万能头 <bits/stdc++.h>，请改为显式包含所需的 C/C++ 标准头文件。';
  }
  return '';
}

/** C/C++ 编译参数：判题编译与启动基线校准程序必须使用同一套参数，否则基线不可比。 */
function cxxBuildArgs(langKey, std, stackKB, src, exe, o2) {
  const args = ['-std=' + std];
  if (isClang(langKey)) args.push('-pedantic-errors');
  if (o2 !== false) args.push('-O2');
  args.push('-pipe', '-finput-charset=UTF-8');
  if (IS_WIN) args.push('-Wl,--stack,' + (stackKB > 0 ? Math.max(64, stackKB) * 1024 : 67108864));
  args.push(src, '-o', exe);
  if (isC(langKey)) args.push('-lm');
  return args;
}

async function compileSubmissionLegacy(sub, dir, stackLimitKB) {
  const langKey = sub.lang;
  const comp = ENV.compilers;
  const stackKB = Math.max(0, Number(stackLimitKB) || 0);

  if (isCxx(langKey)) {
    const headerErr = clangHeaderError(langKey, sub.code);
    if (headerErr) return { ok: false, error: headerErr };
    const g = comp[langKey];
    if (!g || !g.ok) return { ok: false, error: '未检测到 ' + (LANGS[langKey] ? LANGS[langKey].name : langKey) + ' 编译器，请检查设置中的路径。' };
    const src = path.join(dir, 'Main.' + LANGS[langKey].ext);
    fs.writeFileSync(src, sub.code, 'utf8');
const exe = path.join(dir, IS_WIN ? 'Main.exe' : 'main');
    const args = cxxBuildArgs(langKey, sub.std, stackKB, src, exe, sub.o2 !== false);
    const r = await execCapture(g.path, args, { timeout: COMPILE_TIMEOUT, cwd: dir });
    if (r.timedOut) return { ok: false, error: '编译超时（超过 ' + (COMPILE_TIMEOUT / 1000) + ' 秒）' };
    if (r.spawnError) return { ok: false, error: '无法启动编译器: ' + r.stderr };
    if (r.code !== 0) return { ok: false, error: (r.stderr || r.stdout || '编译失败').slice(0, 8000) };
    return { ok: true, exe, src };
  }

  if (langKey === 'python') {
    const py = comp.python;
    if (!py || !py.ok) return { ok: false, error: '未检测到 Python 解释器，请检查设置中的路径。' };
    const src = path.join(dir, 'Main.py');
    fs.writeFileSync(src, sub.code, 'utf8');
    const pathLit = JSON.stringify(src.replace(/\\/g, '/'));
    const env = { ...baseEnv(), PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' };
    const r = await execCapture(py.path, ['-X', 'utf8', '-c', 'import py_compile; py_compile.compile(' + pathLit + ', doraise=True)'], {
      timeout: 15000, cwd: dir, env
    });
    if (r.timedOut) return { ok: false, error: '语法检查超时' };
    if (r.code !== 0) {
      try { fs.rmSync(path.join(dir, '__pycache__'), { recursive: true, force: true }); } catch (e) { /* ignore */ }
      return { ok: false, error: (r.stderr || r.stdout || '编译失败').slice(0, 8000) };
    }
    try { fs.rmSync(path.join(dir, '__pycache__'), { recursive: true, force: true }); } catch (e) { /* ignore */ }
    return { ok: true, src };
  }

  if (langKey === 'go') {
    const g = comp.go;
    if (!g || !g.ok) return { ok: false, error: '未检测到 Go 工具链，请检查设置中的路径。' };
    const src = path.join(dir, 'Main.go');
    fs.writeFileSync(src, sub.code, 'utf8');
    const exe = path.join(dir, IS_WIN ? 'main.exe' : 'main');
    const env = {
      ...baseEnv(),
      GOCACHE: path.join(dir, '.gocache'),
      GOPATH: path.join(dir, '.gopath'),
      GO111MODULE: 'off',
      GOTOOLCHAIN: 'local',
      CGO_ENABLED: '0'
    };
    const r = await execCapture(g.path, ['build', '-o', exe, src], { timeout: COMPILE_TIMEOUT, cwd: dir, env });
    if (r.timedOut) return { ok: false, error: '编译超时（超过 ' + (COMPILE_TIMEOUT / 1000) + ' 秒）' };
    if (r.spawnError) return { ok: false, error: '无法启动 Go 编译器: ' + r.stderr };
    if (r.code !== 0) return { ok: false, error: (r.stderr || r.stdout || '编译失败').slice(0, 8000) };
    return { ok: true, exe, src };
  }

  if (langKey === 'java') {
    const jc = comp.java;
    if (!jc || !jc.ok) return { ok: false, error: '未检测到 JDK（javac/java），请检查设置中的路径。' };
    const src = path.join(dir, 'Main.java');
    fs.writeFileSync(src, sub.code, 'utf8');
    const r = await execCapture(jc.path, ['--release', String(sub.std), '-encoding', 'UTF-8', '-d', dir, src], {
      timeout: COMPILE_TIMEOUT, cwd: dir
    });
    if (r.timedOut) return { ok: false, error: '编译超时（超过 ' + (COMPILE_TIMEOUT / 1000) + ' 秒）' };
    if (r.code !== 0) {
      let err = (r.stderr || r.stdout || '编译失败').slice(0, 8000);
      const m = /public\s+(?:final\s+)?class\s+(\w+)/.exec(sub.code);
      if (m && m[1] !== 'Main') err += '\n\n提示：Java 提交必须使用 public class Main。';
      return { ok: false, error: err };
    }
    return { ok: true, src };
  }

  return { ok: false, error: '不支持的语言: ' + langKey };
}


/** 统一编译入口：既有 C/C++/Python/Java/Go 保留原行为，其余语言走本机工具链。 */
async function compileSubmission(sub, dir, stackLimitKB) {
  const langKey = sub.lang;
  const meta = LANGS[langKey];
  const comp = ENV.compilers;
  const stackKB = Math.max(0, Number(stackLimitKB) || 0);
  if (!meta) return { ok: false, error: '不支持的语言: ' + langKey };
  const tool = comp[langKey] || {};
  if (!tool.ok) return { ok: false, error: (tool.error || '未检测到 ' + meta.name + ' 工具链') + '，请在设置中检查路径。' };

  const write = (name, content) => {
    const fp = path.join(dir, name);
    fs.writeFileSync(fp, content == null ? sub.code : content, 'utf8');
    return fp;
  };
  const exeName = IS_WIN ? 'main.exe' : 'main';
  const exe = path.join(dir, exeName);
  const runCompile = async (cmd, args, extra) => {
    const r = await execCapture(cmd, args, { timeout: COMPILE_TIMEOUT, cwd: dir, ...(extra || {}) });
    if (r.timedOut) return { ok: false, error: '编译超时（超过 ' + (COMPILE_TIMEOUT / 1000) + ' 秒）' };
    if (r.spawnError) return { ok: false, error: '无法启动编译器: ' + r.stderr };
    if (r.code !== 0) return { ok: false, error: (r.stderr || r.stdout || '编译失败').slice(0, 8000) };
    return { ok: true };
  };

  if (isCxx(langKey)) {
    const headerErr = clangHeaderError(langKey, sub.code);
    if (headerErr) return { ok: false, error: headerErr };
    const src = write('Main.' + meta.ext);
    const args = cxxBuildArgs(langKey, sub.std, stackKB, src, exe, sub.o2 !== false);
    const r = await runCompile(tool.path, args);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'python' || langKey === 'pypy3') {
    const src = write('Main.py');
    const env = { ...baseEnv(), PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' };
    if (langKey === 'python') {
      const pathLit = JSON.stringify(src.replace(/\\/g, '/'));
      const r = await execCapture(tool.path, ['-X', 'utf8', '-c', 'import py_compile; py_compile.compile(' + pathLit + ', doraise=True)'], {
        timeout: 15000, cwd: dir, env
      });
      if (r.timedOut) return { ok: false, error: '语法检查超时' };
      if (r.code !== 0) {
        try { fs.rmSync(path.join(dir, '__pycache__'), { recursive: true, force: true }); } catch (e) { /* ignore */ }
        return { ok: false, error: (r.stderr || r.stdout || '编译失败').slice(0, 8000) };
      }
      try { fs.rmSync(path.join(dir, '__pycache__'), { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['-X', 'utf8', '-u', path.basename(src)], runEnv: env };
  }

  if (langKey === 'go') {
    const src = write('Main.go');
    const env = {
      ...baseEnv(), GOCACHE: path.join(dir, '.gocache'), GOPATH: path.join(dir, '.gopath'),
      GO111MODULE: 'off', GOTOOLCHAIN: 'local', CGO_ENABLED: '0'
    };
    const r = await runCompile(tool.path, ['build', '-o', exe, src], { env });
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'java') {
    const src = write('Main.java');
    const r = await runCompile(tool.path, ['--release', String(sub.std), '-encoding', 'UTF-8', '-d', dir, src]);
    if (!r.ok) {
      const m = /public\s+(?:final\s+)?class\s+(\w+)/.exec(sub.code);
      if (m && m[1] !== 'Main') r.error += '\n\n提示：Java 提交必须使用 public class Main。';
      return r;
    }
    return { ok: true, kind: 'java', src };
  }

  if (langKey === 'kotlin') {
    const src = write('Main.kt');
    const jar = path.join(dir, 'main.jar');
    const r = await runCompile(tool.path, ['Main.kt', '-include-runtime', '-d', jar]);
    if (!r.ok) return r;
    return { ok: true, kind: 'java', src, javaJar: jar };
  }

  if (langKey === 'scala') {
    const src = write('Main.scala');
    const r = await runCompile(tool.path, ['Main.scala', '-d', dir]);
    if (!r.ok) return r;
    return { ok: true, kind: 'scala', src };
  }

  if (langKey === 'csharp') {
    const src = write('Main.cs');
    write('Main.csproj', '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable><EnableDefaultCompileItems>false</EnableDefaultCompileItems><RestoreIgnoreFailedSources>true</RestoreIgnoreFailedSources></PropertyGroup><ItemGroup><Compile Include="Main.cs" /></ItemGroup></Project>');
    const outDir = path.join(dir, 'out');
    const r = await runCompile(tool.path, ['build', '-c', 'Release', '-o', outDir, 'Main.csproj', '--nologo']);
    if (!r.ok) return r;
    return { ok: true, kind: 'dotnet', src, runCmd: tool.path, runArgs: [path.join(outDir, 'Main.dll')], runEnv: baseEnv() };
  }

  if (langKey === 'mono') {
    const src = write('Main.cs');
    const out = path.join(dir, 'main.exe');
    const r = await runCompile(tool.path, ['-out:' + out, 'Main.cs']);
    if (!r.ok) return r;
    return { ok: true, kind: 'mono', src, runCmd: tool.extraPath, runArgs: [out], runEnv: baseEnv() };
  }

  if (langKey === 'rust') {
    const src = write('Main.rs');
    const r = await runCompile(tool.path, ['-O', 'Main.rs', '-o', exe]);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'swift') {
    const src = write('Main.swift');
    const r = await runCompile(tool.path, ['-O', 'Main.swift', '-o', exe]);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'objc') {
    const src = write('Main.m');
    const r = await runCompile(tool.path, ['-x', 'objective-c', 'Main.m', '-o', exe, '-lobjc', '-lm']);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'd') {
    const src = write('Main.d');
    let args;
    const base = path.basename(tool.path).toLowerCase();
    if (base.includes('ldc')) args = ['-O', 'Main.d', '-of=' + exe];
    else if (base.includes('gdc')) args = ['-O2', 'Main.d', '-o', exe];
    else args = ['-O', 'Main.d', '-of=' + exe];
    const r = await runCompile(tool.path, args);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'pascal') {
    const src = write('Main.pas');
    const r = await runCompile(tool.path, ['-O2', '-o' + exe, 'Main.pas']);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'haskell') {
    const src = write('Main.hs');
    const r = await runCompile(tool.path, ['-O2', '-o', exe, 'Main.hs']);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'ocaml') {
    const src = write('Main.ml');
    const r = await runCompile(tool.path, ['-o', exe, 'Main.ml']);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'ada') {
    const src = write('Main.adb');
    const r = await runCompile(tool.path, ['-O2', '-o', exe, 'Main.adb']);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'nim') {
    const src = write('Main.nim');
    const r = await runCompile(tool.path, ['c', '-d:release', '--out:' + exe, 'Main.nim']);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'crystal') {
    const src = write('Main.cr');
    const r = await runCompile(tool.path, ['build', '--release', '-o', exe, 'Main.cr']);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'vala') {
    const src = write('Main.vala');
    const r = await runCompile(tool.path, ['Main.vala', '-o', exe]);
    return r.ok ? { ok: true, exe, src } : r;
  }

  if (langKey === 'asm') {
    const src = write('Main.asm');
    const obj = path.join(dir, 'main.o');
    const r = await runCompile(tool.path, ['-f', 'elf64', 'Main.asm', '-o', obj]);
    if (!r.ok) return r;
    const linker = tool.extraPath || 'ld';
    const r2 = await runCompile(linker, ['-o', exe, obj]);
    return r2.ok ? { ok: true, exe, src } : r2;
  }

  if (langKey === 'ruby') {
    const src = write('Main.rb');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['Main.rb'], runEnv: baseEnv() };
  }
  if (langKey === 'php') {
    const src = write('Main.php');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['Main.php'], runEnv: baseEnv() };
  }
  if (langKey === 'javascript') {
    const src = write('Main.js');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['Main.js'], runEnv: baseEnv() };
  }
  if (langKey === 'typescript') {
    const src = write('Main.ts');
    const r = await runCompile(tool.path, ['Main.ts', '--outFile', 'main.js', '--target', 'ES2020', '--module', 'none', '--skipLibCheck']);
    if (!r.ok) return r;
    return { ok: true, kind: 'interp', src, runCmd: ENV.compilers.javascript.path, runArgs: ['main.js'], runEnv: baseEnv() };
  }
  if (langKey === 'racket') {
    const src = write('Main.rkt');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['Main.rkt'], runEnv: baseEnv() };
  }
  if (langKey === 'commonlisp') {
    const src = write('Main.lisp');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['--script', 'Main.lisp'], runEnv: baseEnv() };
  }
  if (langKey === 'lua') {
    const src = write('Main.lua');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['Main.lua'], runEnv: baseEnv() };
  }
  if (langKey === 'perl') {
    const src = write('Main.pl');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['Main.pl'], runEnv: baseEnv() };
  }
  if (langKey === 'awk') {
    const src = write('Main.awk');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['-f', 'Main.awk'], runEnv: baseEnv() };
  }
  if (langKey === 'octave') {
    const src = write('Main.m');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['--no-gui', '--quiet', 'Main.m'], runEnv: baseEnv() };
  }
  if (langKey === 'r') {
    const src = write('Main.R');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['--vanilla', 'Main.R'], runEnv: baseEnv() };
  }
  if (langKey === 'prolog') {
    const src = write('Main.pl');
    return { ok: true, kind: 'interp', src, runCmd: tool.path, runArgs: ['-q', '-f', 'Main.pl', '-g', 'main', '-t', 'halt'], runEnv: baseEnv() };
  }

  return { ok: false, error: '不支持的语言: ' + langKey };
}

/* 预热：把程序空跑一次，输出丢弃。
 * Windows 首次执行新编译的二进制会有约 0.6 s 的一次性扫描/加载开销（实测：同一 exe
 * 首次 621 ms，之后 119~137 ms），若直接计入判题时间，接近时限的程序会被误判 TLE。
 * 预热放在正式计时之前，超时即放弃预热（死循环程序随后仍会正式判 TLE）。 */
function warmupProgram(cmd, args, env, cwd, timeoutMs) {
  return new Promise((resolve) => {
    let p = null;
    let done = false;
    let timer = null;
    let timedOut = false;
    let memKB = 0;
    const started = process.hrtime.bigint();
    const finish = (ok) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
      resolve({ memKB, elapsedMs: ok ? elapsedMs : 0 });
    };
    timer = setTimeout(() => {
      timedOut = true;
      try { if (p) killTree(p); } catch (e) { /* ignore */ }
      finish(false);
    }, Math.max(1000, Math.min(timeoutMs, 5000)));
    try {
      p = spawn(cmd, args, { cwd, env, windowsHide: true, stdio: 'ignore', detached: !IS_WIN });
    } catch (e) {
      finish(false);
      return;
    }
    try {
      const m0 = readMemoryKBSync(p.pid);
      if (m0 > memKB) memKB = m0;
    } catch (e) { /* ignore */ }
p.on('close', () => finish(!timedOut));
    p.on('error', () => finish(false));
  });
}

/* Windows 本机进程的启动基线（仅 C/C++ 使用）。
 * 计时起点是「子进程已创建」之后（spawn() 返回），但仍包含 CreateProcess 之后的
 * MinGW 运行时初始化、DLL 映射、文件句柄继承等固定开销，本机实测约 15 ms。若直接计入，
 * 几毫秒的程序会被放大十几倍，TLE 边界也会被这层开销影响。
 * 因此用同一编译器、同一标准编译一个空 main 程序，按与正式判题完全相同的 stdio 方式
 * 空跑若干次取最小值作为基线，正式计时时扣除。基线只反映判题环境，不含选手代码，
 * 且用独立的空程序测量，不会把选手的预计算吃掉（若改用「用选手程序跑空输入」测基线，
 * 读入前就有大量计算的程序会被少报）。
 * 结果按「语言 + 标准 + 编译器路径」缓存在进程内，每个服务进程只测一次。 */
const LAUNCH_OVERHEAD_CACHE = new Map();

/** 用与正式判题相同的 stdio 方式跑一次，返回 spawn() 返回到 exit 的毫秒数。 */
function measureLaunchOnceMs(exe, cwd) {
  return new Promise((resolve) => {
    const inFile = path.join(cwd, 'calib.in');
    const outFile = path.join(cwd, 'calib.out');
    const errFile = path.join(cwd, 'calib.err');
    let fds;
    try {
      fs.writeFileSync(inFile, '', 'utf8');
      fds = [fs.openSync(inFile, 'r'), fs.openSync(outFile, 'w'), fs.openSync(errFile, 'w')];
    } catch (e) {
      return resolve(0);
    }
    let proc = null;
    let done = false;
    const timer = setTimeout(() => { settle(0); }, 5000);
    const settle = (ms) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { for (const fd of fds) fs.closeSync(fd); } catch (e) { /* ignore */ }
      if (ms <= 0) { try { if (proc) killTree(proc); } catch (e) { /* ignore */ } }
      resolve(ms);
    };
    try {
      proc = spawn(exe, [], { cwd, stdio: fds, windowsHide: true });
    } catch (e) {
      settle(0);
      return;
    }
    const startedAt = process.hrtime.bigint(); // spawn() 返回即子进程已创建，与正式判题同一起点
    try { for (const fd of fds) fs.closeSync(fd); } catch (e) { /* ignore */ }
    proc.on('exit', () => settle(Number(process.hrtime.bigint() - startedAt) / 1e6));
    proc.on('error', () => settle(0));
  });
}

/** 返回该语言在本机的启动基线（毫秒）；非 Windows、非 C/C++、无编译器或校准失败时返回 0。 */
async function measureLaunchOverheadMs(langKey, std, stackKB) {
  if (!IS_WIN || !isCxx(langKey)) return 0;
  const comp = ENV && ENV.compilers ? ENV.compilers : null;
  const g = comp ? comp[langKey] : null;
  if (!g || !g.ok) return 0;
  const key = [langKey, std, g.path].join('|');
  if (LAUNCH_OVERHEAD_CACHE.has(key)) return LAUNCH_OVERHEAD_CACHE.get(key);
  let dir = '';
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ojq-calib-'));
    const src = path.join(dir, 'calib.' + (isC(langKey) ? 'c' : 'cpp'));
    const exe = path.join(dir, 'calib.exe');
    fs.writeFileSync(src, 'int main(void) { return 0; }\n', 'utf8');
    const r = await execCapture(g.path, cxxBuildArgs(langKey, std, stackKB || 0, src, exe, true), {
      timeout: COMPILE_TIMEOUT, cwd: dir
    });
    let base = 0;
    if (r.code === 0) {
      const samples = [];
      for (let i = 0; i < 5; i++) {
        const ms = await measureLaunchOnceMs(exe, dir);
        // 首跑可能带磁盘扫描等一次性开销，只作热身，不参与取最小值
        if (i > 0 && ms > 0) samples.push(ms);
      }
      if (samples.length) base = Math.min(...samples);
    }
    LAUNCH_OVERHEAD_CACHE.set(key, base);
    return base;
  } catch (e) {
    return 0;
  } finally {
    try { if (dir) fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

/* 极短程序的抖动抑制。
 * Windows 上一次运行测到的净耗时，受「进程退出事件被投递到 JS 线程」的延迟影响：
 * 实测同一份 puts("Hello World") 程序净时间 p50≈5 ms、最大≈10 ms，而它本身只花不到 1 ms。
 * 因此每个极短测试点最多再跑 2 次，取其中更小的净时间（实测 p50≈2.7 ms、最大≈5.7 ms），
 * 更接近程序真实耗时，也和 Linux isolate 的 2 ms 量级对得上。
 * 判定始终沿用第一次的结果：重跑只用来挑更小的耗时，不改变 AC/WA/TLE 结论；
 * 若重跑的状态与第一次不同（随机程序），直接放弃重跑结果。
 * 只对 Windows 的 C/C++ 且净时间在阈值内的运行生效，长程序与其它语言完全不受影响。 */
const REMEASURE_MAX_MS = 25;
const REMEASURE_TARGET_MS = 3;
const REMEASURE_MAX_EXTRA = 2;

async function runOneTest(opts) {
  const first = await runOneTestOnce(opts);
  const langKey = opts.sub && opts.sub.lang;
  if (!IS_WIN || opts.noRemeasure) return first;
  if (!isCxx(langKey)) return first;
  if (!first || first.timeMs > REMEASURE_MAX_MS) return first;
  if (first.status === 'se' || first.status === 're' || first.status === 'tle' || first.status === 'mle' || first.status === 'ole') return first;
  let best = first;
  for (let i = 0; i < REMEASURE_MAX_EXTRA && best.timeMs > REMEASURE_TARGET_MS; i++) {
    const again = await runOneTestOnce({ ...opts, noRemeasure: true });
    if (!again || again.status !== first.status) break;
    if (!(again.timeMs < best.timeMs)) break;
    best = { ...first, timeMs: again.timeMs };
  }
  return best;
}

/** 单个测试点的一次完整运行（编译产物已在 ctx 中）。抖动抑制见外层 runOneTest。 */
async function runOneTestOnce(opts) {
  const { problem, sub, dir, ctx, test, index, custom, raw } = opts;
  const langKey = sub.lang;
  const lang = LANGS[langKey];
  const tlBase = Math.max(100, Number(problem.timeLimit) || 1000);
  const limitMs = Math.max(100, Math.round(tlBase * lang.timeMult));
const memLimitMb = Math.max(16, Number(problem.memoryLimit) || 256);
  // 仅对 C/C++/Go 用 rss 兜底判 MLE；解释器/JVM/.NET 自身占用波动大，交给各自限制。
  const memCapKB = (isCxx(langKey) || langKey === 'go') ? memLimitMb * 1024 : 0;
  const stackLimitKB = Math.max(0, Number(problem.stackLimitKB) || 0);
  // Windows 上 C/C++ 的启动基线（MinGW 运行时/DLL 加载等固定开销），见 measureLaunchOverheadMs。
  // 其他语言/平台返回 0，即沿用原来的实际测得时间。
  const startupOverheadMs = await measureLaunchOverheadMs(langKey, sub.std, stackLimitKB);
  // 扣除基线后仍需少量容差覆盖进程收尾与事件循环抖动；基线不可用时退回原来的宽容差
  const startupAllowance = startupOverheadMs > 0 ? 100 : (IS_WIN ? 250 : 50);
  const jvmLike = (langKey === 'java' || langKey === 'kotlin' || langKey === 'scala');
  const hardLimit = Math.round(limitMs + 600 + (jvmLike ? 800 : 0) + (langKey === 'csharp' || langKey === 'mono' ? 1500 : 0) + startupOverheadMs);

  const inFile = path.join(dir, 'case.in');
  const outFile = path.join(dir, 'case.out');
  const errFile = path.join(dir, 'case.err');
  fs.writeFileSync(inFile, (test && test.input) || '', 'utf8');
  let stdinFd, stdoutFd, stderrFd;
  try {
    stdinFd = fs.openSync(inFile, 'r');
    stdoutFd = fs.openSync(outFile, 'w');
    stderrFd = fs.openSync(errFile, 'w');
  } catch (e) {
    return { idx: index, status: 'se', timeMs: 0, memoryKB: 0, msg: '无法创建输入输出文件: ' + e.message };
  }

  let cmd, args, env;
  if (ctx.exe) {
    cmd = ctx.exe;
    args = [];
    env = baseEnv();
  } else if (ctx.kind === 'java') {
    cmd = ENV.compilers.java.javaPath;
    const jvmArgs = ['-Xmx' + memLimitMb + 'm', '-Xss' + (stackLimitKB > 0 ? Math.round(stackLimitKB) + 'k' : '64m'),
      '-XX:+UseSerialGC', '-Dfile.encoding=UTF-8'];
    if (ctx.javaJar) args = jvmArgs.concat(['-jar', ctx.javaJar]);
    else args = jvmArgs.concat(['-cp', '.', 'Main']);
    env = baseEnv();
  } else if (ctx.kind === 'scala') {
    cmd = ENV.compilers.scala.extraPath || 'scala';
    args = ['-classpath', '.', 'Main'];
    env = baseEnv();
  } else if (ctx.runCmd) {
    cmd = ctx.runCmd;
    args = ctx.runArgs || [];
    env = ctx.runEnv || baseEnv();
  } else if (langKey === 'java') {
    cmd = ENV.compilers.java.javaPath;
    args = ['-Xmx' + memLimitMb + 'm', '-Xss' + (stackLimitKB > 0 ? Math.round(stackLimitKB) + 'k' : '64m'),
      '-XX:+UseSerialGC', '-Dfile.encoding=UTF-8', '-cp', '.', 'Main'];
    env = baseEnv();
  } else {
    return { idx: index, status: 'se', timeMs: 0, memoryKB: 0, msg: '判题上下文缺少运行命令' };
  }

  if (stackLimitKB > 0 && !jvmLike) {
    const wrapped = wrapStackLimit(cmd, args, stackLimitKB);
    if (wrapped.error) return { idx: index, status: 'se', timeMs: 0, memoryKB: 0, msg: wrapped.error };
    cmd = wrapped.cmd;
    args = wrapped.args;
  }

  // 第一个测试点前预热一次：把首次执行的扫描/加载开销排除在计时之外，
  // 同时把预热期间采到的内存留作兜底值（极短程序正式执行时异步采样常常赶不上）。
  let warmMemKB = 0;
// 抖动抑制带来的重跑不再预热：同一个二进制已经被预热过，重复预热只会白花时间。
  if (index === 1 && !opts.noRemeasure) {
    const warm = await warmupProgram(cmd, args, env, dir, hardLimit);
    warmMemKB = warm.memKB;
  }

let proc;
  let start = 0n;
  let exitAt = 0n;
  try {
    proc = spawn(cmd, args, {
      cwd: dir,
      env,
      windowsHide: true,
      detached: !IS_WIN,
      stdio: [stdinFd, stdoutFd, stderrFd]
    });
  } catch (e) {
    try { fs.closeSync(stdinFd); fs.closeSync(stdoutFd); fs.closeSync(stderrFd); } catch (e2) { /* ignore */ }
    return { idx: index, status: 'se', timeMs: 0, memoryKB: 0, msg: '无法启动程序: ' + e.message };
  }
// spawn() 返回即子进程已创建：从这里开始计时，Node 自身的进程创建开销不进计时。
  // 不能用 Node 的 spawn 事件——该事件由事件循环投递，实测会被推迟几十到上百毫秒，
  // 极短程序上 spawn→exit 只剩零点几毫秒（四舍五入成 0），长程序上又少报时间。
  // 计时终点取 exit 事件（早于 stdio close），剩余的环境固定开销由启动基线扣除。
  start = process.hrtime.bigint();
  try { fs.closeSync(stdinFd); fs.closeSync(stdoutFd); fs.closeSync(stderrFd); } catch (e) { /* ignore */ }
  proc.on('exit', () => { exitAt = process.hrtime.bigint(); });

  activeProcs.add(proc);
  let killReason = '';
  let killAtMs = 0;
  let maxMemKB = warmMemKB;
  let spawnError = '';

  const kill = (reason) => {
    if (!killReason) {
      killReason = reason;
      killAtMs = Number(process.hrtime.bigint() - start) / 1e6;
      killTree(proc);
    }
  };
// 采样本身异步，但 Windows 上每次采样都要启动 tasklist，而 uv_spawn 的
  // CreateProcess 是同步调用，会阻塞主线程约 40 ms，紧贴启动采样就会把子进程的
  // exit 事件推迟，虚增被测程序的耗时（实测 A+B 程序 14 ms 被记成 50~60 ms）。
  // 因此 Windows 把首次采样推迟到 120 ms：短程序不必采样（tasklist 也来不及返回，
  // 内存仍取预热值；输出体积改由同步 stat 检查兜底），长程序的采样则不再干扰计时。
  let sampling = false;
  const checkOutputSize = () => {
    try {
      const st = fs.statSync(outFile);
      if (st.size > MAX_OUTPUT_BYTES) kill('ole');
    } catch (e) { /* ignore */ }
  };
  const sample = () => {
    if (sampling) return;
    sampling = true;
    readMemoryKBAsync(proc.pid)
      .then((mem) => {
        if (mem > maxMemKB) maxMemKB = mem;
        if (memCapKB && mem > memCapKB) kill('mle');
      })
      .catch(() => { /* ignore */ })
      .then(() => { sampling = false; });
    checkOutputSize();
  };
  const hardTimer = setTimeout(() => kill('tle'), hardLimit);
  const pollMs = IS_WIN ? 100 : 50;
  const firstSampleDelayMs = IS_WIN ? 120 : 0;
  let firstSampleTimer = null;
  let poll = null;
  checkOutputSize(); // 立即查一次输出体积（纯 stat，不阻塞计时）
  if (firstSampleDelayMs > 0) {
    firstSampleTimer = setTimeout(() => {
      sample();
      poll = setInterval(sample, pollMs);
    }, firstSampleDelayMs);
  } else {
    sample();
    poll = setInterval(sample, pollMs);
  }

  const exitInfo = await new Promise((resolve) => {
    let done = false;
    proc.on('error', (e) => {
      if (done) return;
      done = true;
      spawnError = e.message;
      resolve({ code: -1, signal: null });
    });
    proc.on('close', (code, signal) => {
      if (done) return;
      done = true;
      resolve({ code: code, signal });
    });
});
  const end = exitAt || process.hrtime.bigint();
  const elapsedMs = Number(end - start) / 1e6;
  clearTimeout(hardTimer);
  clearTimeout(firstSampleTimer);
  clearInterval(poll);
  activeProcs.delete(proc);

const outBuf = readFileCapped(outFile);
  let actual = decodeBuffer(outBuf);
  // 采样推迟后，极短程序可能在采样前就结束，这里补一次退出后的体积检查，
  // 避免超量输出被截断后误判成答案错误。
  try {
    if (fs.statSync(outFile).size > MAX_OUTPUT_BYTES && !killReason) killReason = 'ole';
  } catch (e) { /* ignore */ }
const errText = decodeBuffer(readFileCapped(errFile, 256 * 1024));
  const memoryKB = maxMemKB || 0;
  const rawMeasuredMs = killAtMs > 0 ? Math.min(elapsedMs, killAtMs) : elapsedMs;
  // 扣除判题环境固定启动开销，只留选手程序自身的运行时间；
  // 完成的运行至少记 1 ms，避免极短程序四舍五入成 0（前端会把 0 显示成「—」）。
  const netMeasuredMs = startupOverheadMs > 0 ? Math.max(0, rawMeasuredMs - startupOverheadMs) : rawMeasuredMs;
  const baseResult = {
    idx: index,
    timeMs: Math.max(1, Math.round(netMeasuredMs)),
    memoryKB
  };

if (spawnError) {
    // 启动失败没有任何运行，时间留 0（未知），不要被「至少 1 ms」的兜底记成 1 ms
    return { ...baseResult, timeMs: 0, status: 'se', msg: '进程启动失败: ' + spawnError };
  }
  if (killReason === 'mle') {
    return { ...baseResult, status: 'mle', msg: '内存超限（限制 ' + memLimitMb + ' MB）' };
  }
  if (killReason === 'ole') {
    return { ...baseResult, status: 'ole', msg: '输出超过 ' + Math.round(MAX_OUTPUT_BYTES / 1024 / 1024) + ' MB，已被强制终止' };
  }
  if (killReason === 'tle' || netMeasuredMs > limitMs + startupAllowance) {
    return { ...baseResult, status: 'tle', msg: '运行超时（限制 ' + limitMs + ' ms）' };
  }

  const oomRe = /OutOfMemoryError|MemoryError|Cannot allocate memory|std::bad_alloc/i;
  if (exitInfo.code !== 0 && exitInfo.code !== null) {
    if (oomRe.test(errText)) {
      return { ...baseResult, status: 'mle', msg: '内存超限（运行期间内存分配失败）' + (errText ? '：' + errText.slice(0, 300).replace(/\s+/g, ' ').trim() : '') };
    }
    return {
      ...baseResult,
      status: 're',
      msg: '运行错误（退出码 ' + exitInfo.code + '）' + (errText ? '：' + errText.slice(0, 500).replace(/\s+/g, ' ').trim() : '')
    };
  }
  if (exitInfo.code === null) {
    if (oomRe.test(errText)) {
      return { ...baseResult, status: 'mle', msg: '内存超限' };
    }
    return { ...baseResult, status: 're', msg: '进程被信号终止' + (errText ? '：' + errText.slice(0, 300) : '') };
  }

  if (custom || raw) {
    // 自测运行，或特殊评判需要拿到原始输出后再统一判定
    return {
      ...baseResult,
      status: 'ok',
      msg: '',
      outputText: actual.slice(0, raw ? 4 * 1024 * 1024 : 64 * 1024),
      stderrText: errText.slice(0, 4 * 1024)
    };
  }

  const cmp = compareOutput(actual, (test && test.output) || '', !!problem.strictOutput);
  return {
    ...baseResult,
    status: cmp.status,
    msg: cmp.status === 'pe' ? '格式错误（内容一致但换行/空白不同）' : (cmp.status === 'wa' ? '答案错误' : ''),
    diff: cmp.diff || null,
    actualText: cmp.status === 'ac' ? '' : actual.slice(0, 16 * 1024),
    stderrText: errText.slice(0, 2 * 1024)
  };
}

/* ---------------- 沙箱（isolate）编译与运行 ---------------- */

const PY_ENV = { PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' };

/** 判断某语言能否在 isolate 中执行（编译器/解释器必须位于沙箱挂载的目录内）。 */
function isolateLangProblem(langKey) {
  const comp = ENV && ENV.compilers ? ENV.compilers : {};
  let tool = '';
  if (isCxx(langKey)) tool = comp[langKey] && comp[langKey].path;
  else if (langKey === 'python') tool = comp.python && comp.python.path;
  else if (langKey === 'java') tool = comp.java && comp.java.javacPath;
  else if (langKey === 'go') tool = comp.go && comp.go.path;
  if (!tool) return '未检测到 ' + (LANGS[langKey] ? LANGS[langKey].name : langKey) + ' 编译器';
  if (IS_WIN) return 'Windows 平台不启用 isolate';
  if (!isolate.boxVisible(tool)) return '编译器不在沙箱可见路径内（' + tool + '）';
  return '';
}

/** 在编译 box 内编译提交，产物留在 /box 中。 */
async function compileInIsolate(session, sub) {
  const langKey = sub.lang;
  const comp = ENV.compilers;
  const limits = {
    timeMs: COMPILE_TIMEOUT,
    wallMs: COMPILE_TIMEOUT + 15000,
    cgMemKB: 2 * 1024 * 1024,
    memKB: 3 * 1024 * 1024,
    processes: 256
  };

  if (isCxx(langKey)) {
    const headerErr = clangHeaderError(langKey, sub.code);
    if (headerErr) return { ok: false, error: headerErr };
    const ext = LANGS[langKey].ext;
    session.writeBoxFile('compile', 'Main.' + ext, sub.code);
    const argv = [comp[langKey].path, '-std=' + sub.std];
    if (isClang(langKey)) argv.push('-pedantic-errors');
    if (sub.o2 !== false) argv.push('-O2');
    argv.push('-pipe', '-finput-charset=UTF-8');
    argv.push('/box/Main.' + ext, '-o', '/box/main');
    if (isC(langKey)) argv.push('-lm');
    const r = await session.execCompile({ argv, stderr: '/box/ce.err', ...limits });
    if (r.status === 'ok') {
      session.copyCompileToRun(['main']);
      return { ok: true, exe: '/box/main', src: '/box/Main.' + ext };
    }
    if (r.status === 'tle') return { ok: false, error: '编译超时（超过 ' + (COMPILE_TIMEOUT / 1000) + ' 秒）' };
    const errOut = decodeBuffer(session.readBoxFile('compile', 'ce.err', 8000));
    if (r.status === 'se') return { ok: false, error: '编译沙箱错误：' + r.msg };
    return { ok: false, error: (errOut || r.msg || '编译失败').slice(0, 8000) };
  }

  if (langKey === 'python') {
    session.writeBoxFile('compile', 'Main.py', sub.code);
    const argv = [comp.python.path, '-X', 'utf8', '-c',
      'import py_compile; py_compile.compile("/box/Main.py", doraise=True)'];
    const r = await session.execCompile({
      argv, env: PY_ENV, stderr: '/box/ce.err',
      timeMs: 20000, wallMs: 30000, cgMemKB: 512 * 1024, processes: 64
    });
    if (r.status === 'ok') {
      session.copyCompileToRun(['Main.py']);
      return { ok: true, src: '/box/Main.py' };
    }
    if (r.status === 'tle') return { ok: false, error: '语法检查超时' };
    const errOut = decodeBuffer(session.readBoxFile('compile', 'ce.err', 8000));
    return { ok: false, error: (errOut || r.msg || '编译失败').slice(0, 8000) };
  }

  if (langKey === 'go') {
    session.writeBoxFile('compile', 'Main.go', sub.code);
    const argv = [comp.go.path, 'build', '-o', '/box/main', '/box/Main.go'];
    const r = await session.execCompile({
      argv,
      // isolate 的 /box、/tmp 都是 tmpfs，Go 结束后 trim build cache 会因
      // ENOTSUP 返回退出码 1；二进制仍会生成，下面按产出文件容忍这次清理失败。
      env: { GOCACHE: '/tmp/gocache', GOPATH: '/tmp/gopath', HOME: '/tmp', GO111MODULE: 'off', GOTOOLCHAIN: 'local', CGO_ENABLED: '0' },
      stderr: '/box/ce.err', ...limits
    });
    if (r.status === 'ok') {
      session.copyCompileToRun(['main']);
      return { ok: true, exe: '/box/main', src: '/box/Main.go' };
    }
    const errOut = decodeBuffer(session.readBoxFile('compile', 'ce.err', 8000));
    // Go 在 tmpfs 上结束时会尝试 trim build cache，flock 返回 ENOTSUP 导致退出码 1；
    // 二进制已经生成时不应把这次清理失败误判成编译失败。
    if (/failed to trim cache/.test(errOut) && session.listCompileFiles(/^main$/).length) {
      session.copyCompileToRun(['main']);
      return { ok: true, exe: '/box/main', src: '/box/Main.go' };
    }
    if (r.status === 'tle') return { ok: false, error: '编译超时（超过 ' + (COMPILE_TIMEOUT / 1000) + ' 秒）' };
    if (r.status === 'se') return { ok: false, error: '编译沙箱错误：' + r.msg };
    return { ok: false, error: (errOut || r.msg || '编译失败').slice(0, 8000) };
  }

  if (langKey === 'java') {
    session.writeBoxFile('compile', 'Main.java', sub.code);
    const argv = [comp.java.javacPath, '--release', String(sub.std), '-encoding', 'UTF-8', '-d', '/box', '/box/Main.java'];
    const r = await session.execCompile({
      argv, stderr: '/box/ce.err',
      timeMs: COMPILE_TIMEOUT, wallMs: COMPILE_TIMEOUT + 15000,
      cgMemKB: 2 * 1024 * 1024, processes: 256
    });
    if (r.status === 'ok') {
      const classes = session.listCompileFiles(/\.class$/);
      if (!classes.length) return { ok: false, error: '编译未产生 class 文件' };
      session.copyCompileToRun(classes);
      return { ok: true, src: '/box/Main.java' };
    }
    if (r.status === 'tle') return { ok: false, error: '编译超时（超过 ' + (COMPILE_TIMEOUT / 1000) + ' 秒）' };
    let errOut = decodeBuffer(session.readBoxFile('compile', 'ce.err', 8000));
    const m = /public\s+(?:final\s+)?class\s+(\w+)/.exec(sub.code);
    if (m && m[1] !== 'Main') errOut += '\n\n提示：Java 提交必须使用 public class Main。';
    return { ok: false, error: (errOut || r.msg || '编译失败').slice(0, 8000) };
  }

  return { ok: false, error: '不支持的语言: ' + langKey };
}

/** 沙箱内跑一个测试点：全程不落宿主机子进程，输入输出都在 box 目录内。 */
async function runOneTestSandbox(opts) {
  const { problem, sub, session, test, index, custom, raw } = opts;
  const langKey = sub.lang;
  const lang = LANGS[langKey];
  const tlBase = Math.max(100, Number(problem.timeLimit) || 1000);
  const limitMs = Math.max(100, Math.round(tlBase * lang.timeMult));
  const memLimitMb = Math.max(16, Number(problem.memoryLimit) || 256);
  const stackLimitKB = Math.max(0, Number(problem.stackLimitKB) || 0);

  let argv;
  let env = {};
  let cgMemKB;
  let memKB = 0;
  let processes = 32;

  if (isCxx(langKey) || langKey === 'go') {
    argv = ['/box/main'];
    cgMemKB = memLimitMb * 1024;
    memKB = (memLimitMb + (langKey === 'go' ? 128 : 64)) * 1024;
  } else if (langKey === 'python') {
    argv = [ENV.compilers.python.path, '-X', 'utf8', '-u', '/box/Main.py'];
    env = { ...PY_ENV };
    cgMemKB = (memLimitMb + 16) * 1024;
    memKB = (memLimitMb + 256) * 1024;
    processes = 64;
  } else {
    argv = [ENV.compilers.java.javaPath, '-Xmx' + memLimitMb + 'm',
      '-Xss' + (stackLimitKB > 0 ? Math.round(stackLimitKB) + 'k' : '64m'),
      '-XX:+UseSerialGC', '-Dfile.encoding=UTF-8', '-cp', '/box', 'Main'];
    cgMemKB = (memLimitMb + 512) * 1024;
    processes = 256;
  }

  session.writeBoxFile('run', 'in.txt', (test && test.input) || '');
  try { session.writeBoxFile('run', 'out.txt', ''); } catch (e) { /* ignore */ }
  const r = await session.execRun({
    argv, env,
    stdin: '/box/in.txt',
    stdout: '/box/out.txt',
    stderr: '/box/err.txt',
    timeMs: limitMs,
    wallMs: limitMs + 1000,
    cgMemKB,
    memKB: isolate.info().cgMode ? 0 : memKB,
    stackKB: stackLimitKB,
    processes
  });

  let outSize = 0;
  try { outSize = fs.statSync(path.join(session.filesDir('run'), 'out.txt')).size; } catch (e) { /* ignore */ }
  const outBuf = session.readBoxFile('run', 'out.txt', MAX_OUTPUT_BYTES);
  const actual = decodeBuffer(outBuf);
  const errText = decodeBuffer(session.readBoxFile('run', 'err.txt', 256 * 1024));
  const baseResult = {
    idx: index,
    timeMs: r.timeMs || 0,
    memoryKB: r.memoryKB || 0
  };

  if (outSize > MAX_OUTPUT_BYTES) {
    return { ...baseResult, status: 'ole', msg: '输出超过 ' + Math.round(MAX_OUTPUT_BYTES / 1024 / 1024) + ' MB，已被强制终止' };
  }
  if (r.status === 'tle') {
    return { ...baseResult, status: 'tle', msg: '运行超时（限制 ' + limitMs + ' ms）' };
  }
  if (r.status === 'mle') {
    return { ...baseResult, status: 'mle', msg: '内存超限（限制 ' + memLimitMb + ' MB）' };
  }
  if (r.status === 'se') {
    return { ...baseResult, status: 'se', msg: r.msg };
  }
  if (r.status === 're') {
    return {
      ...baseResult,
      status: 're',
      msg: r.msg + (errText ? '：' + errText.slice(0, 400).replace(/\s+/g, ' ').trim() : '')
    };
  }
  // 沙箱按 cgroup 峰值兜底判 MLE（rlimit 模式下 max-rss 超限）
  if (memLimitMb > 0 && langKey !== 'java' && r.memoryKB > (memLimitMb + (langKey === 'python' ? 16 : 0)) * 1024) {
    return { ...baseResult, status: 'mle', msg: '内存超限（限制 ' + memLimitMb + ' MB）' };
  }

  if (custom || raw) {
    return {
      ...baseResult,
      status: 'ok',
      msg: '',
      outputText: actual.slice(0, raw ? 4 * 1024 * 1024 : 64 * 1024),
      stderrText: errText.slice(0, 4 * 1024)
    };
  }
  const cmp = compareOutput(actual, (test && test.output) || '', !!problem.strictOutput);
  return {
    ...baseResult,
    status: cmp.status,
    msg: cmp.status === 'pe' ? '格式错误（内容一致但换行/空白不同）' : (cmp.status === 'wa' ? '答案错误' : ''),
    diff: cmp.diff || null,
    actualText: cmp.status === 'ac' ? '' : actual.slice(0, 16 * 1024),
    stderrText: errText.slice(0, 2 * 1024)
  };
}

/* ---------------- 特殊评判 ---------------- */



/** 运行自定义校验器：在本机进程内编译并执行校验器程序。 */
async function runCustomChecker(spec, triples, dir) {
  return spjLib.runCustomLocal(spec, triples, path.join(dir, 'checker'), ENV);
}

/** 把原始输出按「特殊评判」转成最终状态；cases[i].outputText 为选手原始输出。 */
async function applySpecialToCases(problem, tests, cases, dir) {
  const spec = problem.specialJudge || {};
  if (spec.mode !== 'code') {
    for (let i = 0; i < cases.length; i++) {
      const c = cases[i];
      if (c.status !== 'ok') continue;
      const out = c.outputText || '';
      const r = spjLib.floatCompare(out, (tests[i] && tests[i].output) || '', spec.eps);
      c.status = r.status;
      c.msg = r.msg || '';
      if (r.status !== 'ac') c.actualText = out.slice(0, 16 * 1024);
      delete c.outputText;
    }
    return;
  }
  const triples = tests.map((t, i) => ({
    input: (t && t.input) || '',
    answer: (t && t.output) || '',
    output: (cases[i] && cases[i].outputText) || ''
  }));
  const r = await runCustomChecker(spec, triples, dir);
  if (!r.ok) {
    for (const c of cases) {
      if (c.status === 'ok') {
        c.status = 'se';
        c.msg = '校验器错误：' + r.error;
        delete c.outputText;
      }
    }
    return;
  }
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    if (c.status !== 'ok') continue;
    const sc = (r.cases || []).find((x) => x.idx === i + 1) || { status: 'se', msg: '校验器未返回结果' };
    c.status = sc.status;
    c.msg = sc.msg || '';
    if (sc.status !== 'ac') c.actualText = (c.outputText || '').slice(0, 16 * 1024);
    delete c.outputText;
  }
}

/** 普通比对（宽松 / 严格），把结果写回 case。 */
function applyNormalToCases(problem, tests, cases) {
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    if (c.status !== 'ok') continue;
    const out = c.outputText || '';
    const cmp = compareOutput(out, (tests[i] && tests[i].output) || '', !!problem.strictOutput);
    c.status = cmp.status;
    c.msg = cmp.status === 'pe' ? '格式错误（内容一致但换行/空白不同）'
      : (cmp.status === 'wa' ? '答案错误' : '');
    if (cmp.diff) c.diff = cmp.diff;
    if (cmp.status !== 'ac') c.actualText = out.slice(0, 16 * 1024);
    delete c.outputText;
  }
}

/** 汇总并落盘（沙箱与本地两条路径共用）。 */
function finalizeSubmission(sub, cases, pointsList) {
  sub.cases = cases.map((c) => {
    const o = { ...c };
    delete o.outputText;
    return o;
  });
  sub.totalCount = cases.length;
  sub.passCount = cases.filter((x) => x.status === 'ac').length;
  sub.maxScore = pointsList.reduce((a, b) => a + b, 0);
  sub.score = cases.reduce((a, x) => a + (x.status === 'ac' ? (pointsList[x.idx - 1] || 0) : 0), 0);
  const fail = cases.find((x) => x.status !== 'ac');
  sub.status = fail ? fail.status : 'ac';
  sub.timeMs = cases.reduce((m, x) => Math.max(m, x.timeMs || 0), 0);
  sub.memoryKB = cases.reduce((m, x) => Math.max(m, x.memoryKB || 0), 0);
  sub.phase = 'done';
  sub.judgedAt = new Date().toISOString();
  saveSubmissions(sub);
  if (sub.user) {
    try {
      const label = String(sub.status || 'se').toUpperCase();
      notify.push(sub.user, {
        type: 'judge',
        title: '判题完成：' + label + ' · ' + sub.problemId,
        body: (sub.passCount || 0) + '/' + (sub.totalCount || 0) + ' 测试点通过' +
          (typeof sub.score === 'number' && sub.score ? ' · 得分 ' + sub.score : ''),
        link: '#/submission/' + sub.sid
      });
    } catch (e) { /* 通知失败不影响判题 */ }
  }
  try {
    ws.broadcast(sub.listId || '', { reason: 'judge', sid: sub.sid });
  } catch (e) { /* 广播失败不影响判题 */ }
}

/** 重判：把已有提交重置并重新入队，复用当前题目配置（测试点、分值、特殊评判、限制）。 */
function rejudge(sub) {
  if (!sub) return false;
  sub.phase = 'queued';
  sub.status = '';
  sub.cases = [];
  sub.score = 0;
  sub.maxScore = 0;
  sub.passCount = 0;
  sub.totalCount = 0;
  sub.timeMs = 0;
  sub.memoryKB = 0;
  sub.compileError = '';
  sub.errorMessage = '';
  sub.judgedAt = '';
  sub.judgedBy = '';
  sub.rejudgeCount = (Number(sub.rejudgeCount) || 0) + 1;
  saveSubmissions(sub);
  enqueueSubmission(sub);
  return true;
}

async function judgeSubmission(sub) {
  const dir = path.join(RUNS_DIR, sub.sid);
  let session = null;
  try {
    const problem = store.getProblem(sub.problemId);
    if (!problem) {
      sub.phase = 'done';
      sub.status = 'se';
      sub.errorMessage = '题目不存在';
      sub.judgedAt = new Date().toISOString();
      saveSubmissions(sub);
      return;
    }
    fs.mkdirSync(dir, { recursive: true });
    sub.phase = 'compiling';
    sub.status = '';
    sub.cases = [];
    sub.judgedBy = 'local';
    saveSubmissions(sub);

    // 固定策略：isolate 可用时始终进沙箱；不可用时才使用本机进程。
    // isolate 可用但语言/沙箱准备失败时不静默回退，直接把原因交给本次提交。
    const backend = activeBackend();
    sub.judgedBy = backend;
    const isolateCapable = ['c', 'cpp', 'c_clang', 'cpp_clang', 'python', 'java', 'go'].includes(sub.lang);
    if (backend === 'isolate' && isolateCapable) {
      const blocked = isolateLangProblem(sub.lang);
      if (blocked) throw new Error('isolate 沙箱不可用：' + blocked);
      try {
        session = isolate.openSession();
      } catch (e) {
        const reason = String((e && e.message) || e);
        sandboxFallback = reason;
        throw new Error('isolate 沙箱不可用：' + reason);
      }
      sandboxFallback = '';
    }
    sub.judgedBy = session ? 'isolate' : 'local';

    const compStart = Date.now();
    const c = session ? await compileInIsolate(session, sub) : await compileSubmission(sub, dir, problem.stackLimitKB);
    if (!c.ok) {
      sub.phase = 'done';
      sub.status = 'ce';
      sub.compileError = c.error;
      sub.timeMs = Date.now() - compStart;
      sub.memoryKB = 0;
      sub.cases = [];
      sub.judgedAt = new Date().toISOString();
      saveSubmissions(sub);
      return;
    }

    sub.phase = 'running';
    saveSubmissions(sub);
    const testsRaw = Array.isArray(problem.tests) && problem.tests.length ? problem.tests : (problem.samples || []);
    const tests = testsRaw.slice(0, 100);
    if (!tests.length) throw new Error('题目没有测试数据');
    const pointsList = distributePoints(tests);
    const special = spjLib.isSpecial(problem);
    const cases = [];
    for (let i = 0; i < tests.length; i++) {
      const res = session
        ? await runOneTestSandbox({ problem, sub, session, test: tests[i], index: i + 1, custom: false, raw: special })
        : await runOneTest({ problem, sub, dir, ctx: c, test: tests[i], index: i + 1, custom: false, raw: special });
      res.points = pointsList[i] || 0;
      cases.push(res);
    }
    if (special) await applySpecialToCases(problem, tests, cases, dir);
    finalizeSubmission(sub, cases, pointsList);
  } catch (e) {
    sub.phase = 'done';
    sub.status = 'se';
    sub.errorMessage = String((e && e.message) || e);
    sub.judgedAt = new Date().toISOString();
    saveSubmissions(sub);
  } finally {
    if (session) isolate.releaseSession(session);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

function saveSubmissions(sub) {
  try { store.save('submissions'); }
  catch (e) { console.error('[judge] 保存提交记录失败:', e.message); }
}

async function executeRun(payload) {
  const { problem, lang, std, code, o2 } = payload;
  const dir = path.join(RUNS_DIR, 'run-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
  fs.mkdirSync(dir, { recursive: true });
  const fakeSub = { lang, std, code, o2 };
  let session = null;
  try {
    const backend = activeBackend();
    const isolateCapable = ['c', 'cpp', 'c_clang', 'cpp_clang', 'python', 'java', 'go'].includes(lang);
    if (backend === 'isolate' && isolateCapable) {
      const blocked = isolateLangProblem(lang);
      if (blocked) throw new Error('isolate 沙箱不可用：' + blocked);
      try {
        session = isolate.openSession();
      } catch (e) {
        const reason = String((e && e.message) || e);
        sandboxFallback = reason;
        throw new Error('isolate 沙箱不可用：' + reason);
      }
      sandboxFallback = '';
    }
    const actualBackend = session ? 'isolate' : 'local';
    const c = session ? await compileInIsolate(session, fakeSub) : await compileSubmission(fakeSub, dir, problem.stackLimitKB);
    if (!c.ok) return { ok: false, compileError: c.error, cases: [] };
    const tests = (problem.runTests || []).slice(0, 20);
    const cases = [];
    for (let i = 0; i < tests.length; i++) {
      const res = session
        ? await runOneTestSandbox({
          problem, sub: fakeSub, session, test: tests[i], index: i + 1,
          custom: !!tests[i].custom
        })
        : await runOneTest({
          problem, sub: fakeSub, dir, ctx: c, test: tests[i], index: i + 1,
          custom: !!tests[i].custom
        });
      cases.push(res);
    }
    const fail = cases.find((x) => x.status !== 'ac' && x.status !== 'ok');
    return {
      ok: true,
      judgedBy: actualBackend,
      cases,
      status: fail ? fail.status : 'ac',
      timeMs: cases.reduce((m, x) => Math.max(m, x.timeMs || 0), 0),
      memoryKB: cases.reduce((m, x) => Math.max(m, x.memoryKB || 0), 0)
    };
  } finally {
    if (session) isolate.releaseSession(session);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

function enqueueSubmission(sub) {
  sub.phase = sub.phase || 'queued';
  queue.push({ kind: 'judge', sub });
  pump();
}

function runOnce(payload) {
  return new Promise((resolve, reject) => {
    queue.push({ kind: 'run', payload, resolve, reject });
    pump();
  });
}

async function pump() {
  if (working) return;
  const item = queue.shift();
  if (!item) return;
  working = true;
  try {
    if (item.kind === 'judge') {
      await judgeSubmission(item.sub);
    } else {
      const result = await executeRun(item.payload);
      item.resolve(result);
    }
  } catch (e) {
    if (item.kind === 'judge') {
      item.sub.phase = 'done';
      item.sub.status = 'se';
      item.sub.errorMessage = String((e && e.message) || e);
      item.sub.judgedAt = new Date().toISOString();
      saveSubmissions(item.sub);
    } else {
      item.reject(e);
    }
  } finally {
    working = false;
    if (queue.length) setImmediate(pump);
  }
}

function queueLength() { return queue.length + (working ? 1 : 0); }

module.exports = {
  LANGS,
  init,
  updateEnv,
  enqueueSubmission,
  rejudge,
  runOnce,
  queueLength,
  sandboxState,
  refreshSandbox,
  activeBackend
};
