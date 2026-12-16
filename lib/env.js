'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const store = require('./store');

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
        const hit = lines.find((l) => /\.exe$/i.test(l) && isFile(l) && !/WindowsApps/i.test(l));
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

function versionOf(exe, args) {
  if (!exe) return '';
  try {
    const r = spawnSync(exe, args || ['--version'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    const text = ((r.stdout || '') + '\n' + (r.stderr || '')).trim();
    return (text.split(/\r?\n/)[0] || '').trim();
  } catch (e) {
    return '';
  }
}

function testCStandard(gcc, flag) {
  try {
    const r = spawnSync(gcc, ['-std=' + flag, '-fsyntax-only', '-x', 'c', '-'], {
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

function testCppStandard(gpp, flag) {
  try {
    const r = spawnSync(gpp, ['-std=' + flag, '-fsyntax-only', '-x', 'c++', '-'], {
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

function detect(force) {
  if (cached && !force) return cached;
  const cfgPaths = (store.state.config && store.state.config.paths) || {};

  let gcc = '', gpp = '', python = '', javac = '', java = '', gdb = '', go = '';

  if (IS_WIN) {
    gcc = firstExisting([cfgPaths.gcc, 'D:\\mingw64\\bin\\gcc.exe', 'C:\\mingw64\\bin\\gcc.exe', which('gcc')]);
    gpp = firstExisting([cfgPaths.gpp, 'D:\\mingw64\\bin\\g++.exe', 'C:\\mingw64\\bin\\g++.exe', which('g++')]);
    python = firstExisting([
      cfgPaths.python,
      'D:\\Program Files\\Python315\\python.exe',
      'D:\\Program Files\\Python315\\python3.exe',
      which('python'), which('python3')
    ]);
    const jdkBin = findJdkInTools();
    javac = firstExisting([
      cfgPaths.javac,
      jdkBin ? path.join(jdkBin, 'javac.exe') : '',
      'C:\\Program Files\\Common Files\\Oracle\\Java\\javapath\\javac.exe',
      'C:\\Program Files\\Java\\latest\\bin\\javac.exe',
      which('javac')
    ]);
    java = firstExisting([
      cfgPaths.java,
      jdkBin ? path.join(jdkBin, 'java.exe') : '',
      javac ? path.join(path.dirname(javac), 'java.exe') : '',
      'C:\\Program Files\\Common Files\\Oracle\\Java\\javapath\\java.exe',
      which('java')
    ]);
    gdb = firstExisting([cfgPaths.gdb, 'D:\\mingw64\\bin\\gdb.exe', which('gdb')]);
    go = firstExisting([cfgPaths.go, 'C:\\Program Files\\Go\\bin\\go.exe', which('go')]);
  } else {
    gcc = firstExisting([cfgPaths.gcc, '/usr/bin/gcc', '/usr/local/bin/gcc', which('gcc')]);
    gpp = firstExisting([cfgPaths.gpp, '/usr/bin/g++', '/usr/local/bin/g++', which('g++')]);
    python = firstExisting([cfgPaths.python, '/usr/bin/python3', '/usr/local/bin/python3', which('python3')]);
    const jdkBin = findJdkInTools();
    javac = firstExisting([cfgPaths.javac, '/usr/bin/javac', jdkBin ? path.join(jdkBin, 'javac') : '', which('javac')]);
    java = firstExisting([cfgPaths.java, '/usr/bin/java', jdkBin ? path.join(jdkBin, 'java') : '', which('java')]);
    gdb = firstExisting([cfgPaths.gdb, '/usr/bin/gdb', which('gdb')]);
    go = firstExisting([cfgPaths.go, '/usr/local/go/bin/go', '/usr/bin/go', which('go')]);
  }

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

  const pyVersionRaw = versionOf(python, ['--version']);
  const pyMatch = /(\d+\.\d+(?:\.\d+)?)/.exec(pyVersionRaw);
  const pyLabel = pyMatch ? pyMatch[1] : '3.15';
  const pythonStandards = [
    { id: pyLabel, label: 'Python ' + pyLabel, ok: !!python }
  ];

  const javaStandards = [
    { id: '17', label: 'Java 17', ok: javac ? testJavaRelease(javac, '17') : false },
    { id: '21', label: 'Java 21', ok: javac ? testJavaRelease(javac, '21') : false },
    { id: '27', label: 'Java 27', ok: javac ? testJavaRelease(javac, '27') : false }
  ];

  const goVersionRaw = versionOf(go, ['version']);
  const goMatch = /go(\d+\.\d+(?:\.\d+)?)/.exec(goVersionRaw);
  const goLabel = goMatch ? goMatch[1] : '1.26.8';
  const goStandards = [
    { id: goLabel, label: 'Go ' + goLabel, ok: !!go }
  ];

  cached = {
    platform: process.platform,
    arch: process.arch,
    checkedAt: new Date().toISOString(),
    pathsConfigured: { ...cfgPaths },
    compilers: {
      c: {
        ok: !!gcc, path: gcc,
        version: versionOf(gcc, ['--version']),
        standards: cStandards
      },
      cpp: {
        ok: !!gpp, path: gpp,
        version: versionOf(gpp, ['--version']),
        standards: cppStandards
      },
      python: {
        ok: !!python, path: python,
        version: pyVersionRaw || (python ? 'Python' : ''),
        standards: pythonStandards
      },
      java: {
        ok: !!(javac && java),
        path: javac,
        javaPath: java,
        version: versionOf(javac, ['-version']),
        standards: javaStandards
      },
      go: {
        ok: !!go,
        path: go,
        version: goVersionRaw || (go ? 'Go' : ''),
        standards: goStandards
      },
      gdb: {
        ok: !!gdb, path: gdb,
        version: versionOf(gdb, ['--version'])
      }
    }
  };
  return cached;
}

module.exports = { detect, IS_WIN };
