// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const store = require('./store');
const { LANGUAGES, LANG_ORDER } = require('./languages');

const IS_WIN = process.platform === 'win32';
let cached = null;

function isFile(p) {
  try {
    return !!p && fs.statSync(p).isFile();
  } catch (e) {
    return false;
  }
}

function which(cmd) {
  try {
    if (IS_WIN) {
      const r = spawnSync('where', [cmd], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      if (r.status === 0 && r.stdout) {
        const lines = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        const hit = lines.find((l) => /\.(exe|cmd|bat)$/i.test(l) && isFile(l) && !/WindowsApps/i.test(l));
        if (hit) return hit;
      }
    } else {
      const r = spawnSync('which', [cmd], { encoding: 'utf8', timeout: 5000 });
      if (r.status === 0 && r.stdout) {
        const hit = r.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        if (hit) return hit;
      }
    }
  } catch (e) { /* ignore */ }
  return '';
}

function findJdkInTools() {
  const tools = path.join(__dirname, '..', 'tools');
  try {
    const dirs = fs.readdirSync(tools);
    for (const d of dirs) {
      const base = path.join(tools, d);
      if (!fs.statSync(base).isDirectory()) continue;
      const javac = path.join(base, 'bin', IS_WIN ? 'javac.exe' : 'javac');
      if (isFile(javac)) return path.join(base, 'bin');
    }
  } catch (e) { /* ignore */ }
  return '';
}

function firstExisting(list) {
  for (const p of list) {
    if (p && isFile(p)) return p;
  }
  return '';
}

function outputOf(exe, args) {
  if (!exe) return '';
  try {
    const r = spawnSync(exe, args || ['--version'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    return ((r.stdout || '') + '\n' + (r.stderr || '')).trim();
  } catch (e) {
    return '';
  }
}

function versionOf(exe, args) {
  const text = outputOf(exe, args);
  return (text.split(/\r?\n/)[0] || '').trim();
}

function shortVersion(text, fallback) {
  const m = /(\d+(?:\.\d+){0,3})/.exec(text || '');
  return m ? m[1] : (fallback || '');
}

function testCStandard(gcc, flag, strict) {
  try {
    const args = ['-std=' + flag];
    if (strict) args.push('-pedantic-errors');
    args.push('-fsyntax-only', '-x', 'c', '-');
    const r = spawnSync(gcc, args, {
      input: 'int main(void){return 0;}\n',
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true
    });
    return r.status === 0;
  } catch (e) {
    return false;
  }
}

function testCppStandard(gpp, flag, strict) {
  try {
    const args = ['-std=' + flag];
    if (strict) args.push('-pedantic-errors');
    args.push('-fsyntax-only', '-x', 'c++', '-');
    const r = spawnSync(gpp, args, {
      input: 'int main(){return 0;}\n',
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true
    });
    return r.status === 0;
  } catch (e) {
    return false;
  }
}

function testJavaRelease(javac, release) {
  if (!javac) return false;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ojq-java-'));
  const src = path.join(dir, 'Main.java');
  try {
    fs.writeFileSync(src, 'public class Main { public static void main(String[] a) {} }', 'utf8');
    const r = spawnSync(javac, ['--release', String(release), '-encoding', 'UTF-8', '-d', dir, src], {
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true
    });
    return r.status === 0;
  } catch (e) {
    return false;
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  }
}

function companion(dir, name) {
  if (IS_WIN) return firstExisting([path.join(dir, name + '.exe'), path.join(dir, name + '.bat'), path.join(dir, name + '.cmd')]);
  return firstExisting([path.join(dir, name)]);
}

function detect(force) {
  if (cached && !force) return cached;
  const cfgPaths = (store.state.config && store.state.config.paths) || {};
  const compilers = {};

  const gcc = firstExisting([
    cfgPaths.gcc,
    IS_WIN ? 'D:\\mingw64\\bin\\gcc.exe' : '',
    IS_WIN ? 'C:\\mingw64\\bin\\gcc.exe' : '',
    IS_WIN ? '' : '/usr/bin/gcc',
    IS_WIN ? '' : '/usr/local/bin/gcc',
    which('gcc')
  ]);
  const gpp = firstExisting([
    cfgPaths.gpp,
    IS_WIN ? 'D:\\mingw64\\bin\\g++.exe' : '',
    IS_WIN ? 'C:\\mingw64\\bin\\g++.exe' : '',
    IS_WIN ? '' : '/usr/bin/g++',
    IS_WIN ? '' : '/usr/local/bin/g++',
    which('g++')
  ]);
  const clang = firstExisting([
    cfgPaths.clang,
    IS_WIN ? 'D:\\Program Files\\LLVM\\bin\\clang.exe' : '',
    IS_WIN ? 'C:\\Program Files\\LLVM\\bin\\clang.exe' : '',
    IS_WIN ? 'D:\\mingw64\\bin\\clang.exe' : '',
    IS_WIN ? '' : '/usr/bin/clang',
    IS_WIN ? '' : '/usr/local/bin/clang',
    which('clang')
  ]);
  const clangpp = firstExisting([
    cfgPaths.clangpp,
    IS_WIN ? 'D:\\Program Files\\LLVM\\bin\\clang++.exe' : '',
    IS_WIN ? 'C:\\Program Files\\LLVM\\bin\\clang++.exe' : '',
    IS_WIN ? 'D:\\mingw64\\bin\\clang++.exe' : '',
    IS_WIN ? '' : '/usr/bin/clang++',
    IS_WIN ? '' : '/usr/local/bin/clang++',
    which('clang++')
  ]);
  const python = firstExisting([
    cfgPaths.python,
    IS_WIN ? 'D:\\Program Files\\Python315\\python.exe' : '',
    IS_WIN ? 'D:\\Program Files\\Python315\\python3.exe' : '',
    IS_WIN ? '' : '/usr/bin/python3',
    IS_WIN ? '' : '/usr/local/bin/python3',
    which('python'), which('python3')
  ]);
  const jdkBin = findJdkInTools();
  const javac = firstExisting([
    cfgPaths.javac,
    IS_WIN ? (jdkBin ? path.join(jdkBin, 'javac.exe') : '') : (jdkBin ? path.join(jdkBin, 'javac') : ''),
    IS_WIN ? 'C:\\Program Files\\Common Files\\Oracle\\Java\\javapath\\javac.exe' : '/usr/bin/javac',
    IS_WIN ? 'C:\\Program Files\\Java\\latest\\bin\\javac.exe' : '/usr/local/bin/javac',
    which('javac')
  ]);
  const java = firstExisting([
    cfgPaths.java,
    javac ? path.join(path.dirname(javac), IS_WIN ? 'java.exe' : 'java') : '',
    IS_WIN ? 'C:\\Program Files\\Common Files\\Oracle\\Java\\javapath\\java.exe' : '/usr/bin/java',
    which('java')
  ]);
  const gdb = firstExisting([
    cfgPaths.gdb,
    IS_WIN ? 'D:\\mingw64\\bin\\gdb.exe' : '',
    IS_WIN ? '' : '/usr/bin/gdb',
    which('gdb')
  ]);
  const go = firstExisting([
    cfgPaths.go,
    IS_WIN ? 'C:\\Program Files\\Go\\bin\\go.exe' : '/usr/local/go/bin/go',
    IS_WIN ? '' : '/usr/bin/go',
    which('go')
  ]);

  const cStandards = [
    { id: 'gnu23', label: 'GNU C23' },
    { id: 'gnu17', label: 'GNU C17' },
    { id: 'gnu11', label: 'GNU C11' }
  ].map((s) => ({ ...s, ok: gcc ? testCStandard(gcc, s.id) : false }));
  const cppStandards = [
    { id: 'gnu++26', label: 'GNU C++26' },
    { id: 'gnu++23', label: 'GNU C++23' },
    { id: 'gnu++20', label: 'GNU C++20' },
    { id: 'gnu++17', label: 'GNU C++17' },
    { id: 'gnu++14', label: 'GNU C++14' },
    { id: 'gnu++11', label: 'GNU C++11' }
  ].map((s) => ({ ...s, ok: gpp ? testCppStandard(gpp, s.id) : false }));
  const clangCStandards = [
    { id: 'c23', label: 'ISO C23' },
    { id: 'c17', label: 'ISO C17' },
    { id: 'c11', label: 'ISO C11' }
  ].map((s) => ({ ...s, ok: clang ? testCStandard(clang, s.id, true) : false }));
  const clangCppStandards = [
    { id: 'c++26', label: 'ISO C++26' },
    { id: 'c++23', label: 'ISO C++23' },
    { id: 'c++20', label: 'ISO C++20' },
    { id: 'c++17', label: 'ISO C++17' },
    { id: 'c++14', label: 'ISO C++14' },
    { id: 'c++11', label: 'ISO C++11' }
  ].map((s) => ({ ...s, ok: clangpp ? testCppStandard(clangpp, s.id, true) : false }));

  const pyVersionRaw = versionOf(python, ['--version']);
  const pyLabel = shortVersion(pyVersionRaw, '3.15') || '3.15';
  const javaStandards = [
    { id: '17', label: 'Java 17', ok: javac ? testJavaRelease(javac, '17') : false },
    { id: '21', label: 'Java 21', ok: javac ? testJavaRelease(javac, '21') : false },
    { id: '25', label: 'Java 25', ok: javac ? testJavaRelease(javac, '25') : false },
    { id: '27', label: 'Java 27', ok: javac ? testJavaRelease(javac, '27') : false }
  ];
  const goVersionRaw = versionOf(go, ['version']);
  const goLabel = (/go(\d+\.\d+(?:\.\d+)?)/.exec(goVersionRaw) || [])[1] || shortVersion(goVersionRaw, '1.26') || '1.26';

  function put(id, info) {
    compilers[id] = { ok: false, path: '', version: '', standards: [], required: !!LANGUAGES[id].required, ...info };
  }

  put('c', { ok: !!gcc, path: gcc, version: versionOf(gcc, ['--version']), standards: cStandards, tool: 'gcc' });
  put('cpp', { ok: !!gpp, path: gpp, version: versionOf(gpp, ['--version']), standards: cppStandards, tool: 'g++' });
  put('c_clang', { ok: !!clang, path: clang, version: versionOf(clang, ['--version']), standards: clangCStandards, tool: 'clang' });
  put('cpp_clang', { ok: !!clangpp, path: clangpp, version: versionOf(clangpp, ['--version']), standards: clangCppStandards, tool: 'clang++' });
  put('java', {
    ok: !!(javac && java), path: javac, javaPath: java, javacPath: javac,
    version: versionOf(javac, ['-version']), standards: javaStandards, tool: 'javac'
  });
  put('python', {
    ok: !!python, path: python, version: pyVersionRaw || (python ? 'Python' : ''),
    standards: [{ id: pyLabel, label: 'Python ' + pyLabel, ok: !!python }], tool: 'python'
  });
  put('go', {
    ok: !!go, path: go, version: goVersionRaw || (go ? 'Go' : ''),
    standards: [{ id: goLabel, label: 'Go ' + goLabel, ok: !!go }], tool: 'go'
  });

  for (const id of LANG_ORDER) {
    if (compilers[id]) continue;
    const meta = LANGUAGES[id];
    let hit = '';
    let toolName = '';
    for (const tool of meta.tools) {
      const candidate = firstExisting([cfgPaths[meta.pathKey], which(tool)]);
      if (candidate) { hit = candidate; toolName = tool; break; }
    }
    // C# 固定使用 .NET 10.0 LTS；未检出 10.x SDK 时标记为不可用并给出原因。
    if (id === 'csharp') {
      const dotnet = firstExisting([cfgPaths.dotnet, which('dotnet')]);
      const sdks = outputOf(dotnet, ['--list-sdks']);
      const has10 = /(^|\n)\s*10\.\d+/.test(sdks);
      put(id, {
        ok: !!dotnet && has10,
        path: dotnet,
        version: has10 ? (sdks.split(/\r?\n/).find((l) => /^\s*10\./.test(l)) || '10.0').trim() : '需要 .NET 10.0 LTS',
        standards: [{ id: '10.0', label: '.NET 10.0 LTS', ok: !!dotnet && has10 }],
        tool: 'dotnet',
        error: !dotnet ? '未检测到 dotnet' : (has10 ? '' : '未检测到 10.x SDK')
      });
      continue;
    }
    // 需要配套运行时的语言：缺少配套程序时只检测，不标记可用。
    let extraOk = true;
    let extraPath = '';
    if (id === 'kotlin' || id === 'scala' || id === 'typescript' || id === 'mono' || id === 'asm') {
      const extraName = id === 'kotlin' ? 'java'
        : id === 'scala' ? 'scala'
        : id === 'typescript' ? 'node' : id === 'mono' ? 'mono' : 'ld';
      extraPath = firstExisting([cfgPaths[extraName], which(extraName)]);
      extraOk = !!extraPath;
    }
    const rawVersion = versionOf(hit, meta.versionArgs);
    const ver = id === 'csharp' ? rawVersion : shortVersion(rawVersion, '');
    put(id, {
      ok: !!hit && extraOk,
      path: hit,
      extraPath,
      version: rawVersion || (hit ? meta.name : ''),
      tool: toolName || meta.pathKey,
      standards: [{ id: ver || 'latest', label: meta.name + (ver ? ' ' + ver : ''), ok: !!hit && extraOk }],
      error: !hit ? '未检测到 ' + meta.tools.join('/') : (!extraOk ? '缺少配套运行时' : '')
    });
  }
  // 兼容旧字段：gdb 仍显示在设置页
  compilers.gdb = {
    ok: !!gdb, path: gdb, version: versionOf(gdb, ['--version']), standards: [], required: false
  };

  cached = {
    platform: process.platform,
    arch: process.arch,
    checkedAt: new Date().toISOString(),
    pathsConfigured: { ...cfgPaths },
    compilers
  };
  return cached;
}

module.exports = { detect, IS_WIN };
