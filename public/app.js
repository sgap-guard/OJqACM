// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';
(function () {
  const App = window.App = {};
  const VIEWS = {};

  const CODE_FONTS = App.CODE_FONTS = [
    { id: '', label: '默认等宽', code: 'var(--mono)', global: 'var(--sans)' },
    { id: 'courier-new', label: 'Courier New', code: '"Courier New", "Liberation Mono", "DejaVu Sans Mono", Courier, monospace', global: '"Courier New", "Liberation Mono", "DejaVu Sans Mono", Courier, var(--sans)' },
    { id: 'monaco', label: 'Monaco', code: 'Monaco, Menlo, "SFMono-Regular", "DejaVu Sans Mono", "Liberation Mono", monospace', global: 'Monaco, Menlo, "SFMono-Regular", "DejaVu Sans Mono", "Liberation Mono", var(--sans)' },
    { id: 'consolas', label: 'Consolas', code: 'Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace', global: 'Consolas, "Liberation Mono", "DejaVu Sans Mono", var(--sans)' },
    { id: 'jetbrains-mono', label: 'JetBrains Mono', code: '"JetBrains Mono", "DejaVu Sans Mono", monospace', global: '"JetBrains Mono", "DejaVu Sans Mono", var(--sans)' },
    { id: 'menlo', label: 'Menlo', code: 'Menlo, Monaco, "SFMono-Regular", "DejaVu Sans Mono", monospace', global: 'Menlo, Monaco, "SFMono-Regular", "DejaVu Sans Mono", var(--sans)' },
    { id: 'fira-code', label: 'Fira Code', code: '"Fira Code", "DejaVu Sans Mono", monospace', global: '"Fira Code", "DejaVu Sans Mono", var(--sans)' },
    { id: 'cascadia-code', label: 'Cascadia Code', code: '"Cascadia Code", "Cascadia Mono", "DejaVu Sans Mono", monospace', global: '"Cascadia Code", "Cascadia Mono", "DejaVu Sans Mono", var(--sans)' },
    { id: 'monaspace', label: 'Monaspace', code: '"Monaspace Neon", "DejaVu Sans Mono", monospace', global: '"Monaspace Neon", "DejaVu Sans Mono", var(--sans)' },
    { id: 'noto-sans-mono', label: 'Noto Sans Mono', code: '"Noto Sans Mono", "DejaVu Sans Mono", monospace', global: '"Noto Sans Mono", "DejaVu Sans Mono", var(--sans)' },
    { id: 'noto-sans-mono-cjk', label: 'Noto Sans Mono CJK', code: '"Noto Sans Mono CJK", "Noto Sans Mono", "DejaVu Sans Mono", monospace', global: '"Noto Sans Mono CJK", "Noto Sans Mono", "DejaVu Sans Mono", var(--sans)' },
    { id: 'source-code-pro', label: 'Source Code Pro', code: '"Source Code Pro", "DejaVu Sans Mono", monospace', global: '"Source Code Pro", "DejaVu Sans Mono", var(--sans)' },
    { id: 'cascadia-next', label: 'Cascadia Next', code: '"Cascadia Next", "Cascadia Code", "DejaVu Sans Mono", monospace', global: '"Cascadia Next", "Cascadia Code", "DejaVu Sans Mono", var(--sans)' }
  ];
  const CODE_FONT_ALIASES = {
    '': '',
    '"Fira Code", monospace': 'fira-code',
    '"JetBrains Mono", monospace': 'jetbrains-mono',
    '"Cascadia Code", monospace': 'cascadia-code',
    'Consolas, monospace': 'consolas',
    '"Source Code Pro", monospace': 'source-code-pro',
    'source-code-pro': 'source-code-pro',
    'courier-new': 'courier-new',
    'monaco': 'monaco',
    'consolas': 'consolas',
    'jetbrains-mono': 'jetbrains-mono',
    'menlo': 'menlo',
    'fira-code': 'fira-code',
    'cascadia-code': 'cascadia-code',
    'monaspace': 'monaspace',
    'noto-sans-mono': 'noto-sans-mono',
    'noto-sans-mono-cjk': 'noto-sans-mono-cjk',
    'cascadia-next': 'cascadia-next'
  };
  function normalizeColor(raw) {
    let v = String(raw == null ? '' : raw).trim();
    if (!v) return '';
    if (/^#[0-9a-f]{3}$/i.test(v)) {
      v = '#' + v.slice(1).split('').map(function (c) { return c + c; }).join('');
    }
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
    const m = /^rgba?\s*\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:,\s*[0-9.]+)?\s*\)$/i.exec(v);
    const vals = m ? [Number(m[1]), Number(m[2]), Number(m[3])] :
      (/^\d{1,3}\s*[, ]\s*\d{1,3}\s*[, ]\s*\d{1,3}$/.test(v) ? v.split(/[, ]+/).map(Number) : null);
    if (!vals || vals.some(function (n) { return !Number.isFinite(n) || n < 0 || n > 255; })) return '';
    return '#' + vals.map(function (n) { return n.toString(16).padStart(2, '0'); }).join('');
  }
  App.normalizeColor = normalizeColor;
  function normalizeCodeFont(raw) {
    const v = String(raw == null ? '' : raw);
    if (Object.prototype.hasOwnProperty.call(CODE_FONT_ALIASES, v)) return CODE_FONT_ALIASES[v];
    return CODE_FONTS.some(function (x) { return x.id === v; }) ? v : '';
  }
  App.codeFontOption = function (id) {
    const key = normalizeCodeFont(id);
    return CODE_FONTS.filter(function (x) { return x.id === key; })[0] || CODE_FONTS[0];
  };

  function storageGet(key, def) {
    try { const v = localStorage.getItem(key); return v == null ? def : v; } catch (e) { return def; }
  }
  function storageSet(key, val) {
    try { localStorage.setItem(key, val); } catch (e) { /* ignore */ }
  }

  const CUSTOM_TAGS_KEY = 'ojq.customTags';
  function readCustomTags() {
    try {
      const raw = storageGet(CUSTOM_TAGS_KEY, '[]');
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      const out = [];
      arr.forEach(function (x) {
        const tag = String(x == null ? '' : x).trim().slice(0, 40);
        if (tag && out.indexOf(tag) < 0) out.push(tag);
      });
      return out.slice(0, 100);
    } catch (e) { return []; }
  }
  App.DEFAULT_TAGS = ['洛谷', '牛客', 'VJudge', '拼题A', '基础', '算法', 'NOI', '拔高'];
  App.getCustomTags = readCustomTags;
  App.addCustomTag = function (tag) {
    const clean = String(tag == null ? '' : tag).trim().slice(0, 40);
    if (!clean) return readCustomTags();
    const list = readCustomTags();
    if (list.indexOf(clean) < 0) {
      list.push(clean);
      storageSet(CUSTOM_TAGS_KEY, JSON.stringify(list.slice(0, 100)));
    }
    return readCustomTags();
  };

  const S = App.S = {
    online: false,
    offlineBuild: !!window.OJ_OFFLINE_BUILD,
    loaded: false,
    problems: [],
    submissions: [],
    lists: [],
    templates: {},
    env: null,
    cookies: null,
    user: storageGet('ojq.user', 'player') || 'player',
    auth: { user: null, accounts: [] },
    authGate: false,
    theme: storageGet('ojq.theme', 'system'),
    editorLang: storageGet('ojq.lang', 'cpp'),
    editorFontSize: Math.max(11, Math.min(24, Number(storageGet('ojq.fontSize', '13')) || 13)),
    editorTabSize: Math.max(1, Math.min(8, Number(storageGet('ojq.tabSize', '4')) || 4)),
    editorMode: ['default', 'vim', 'emacs'].indexOf(storageGet('ojq.editorMode', 'default')) >= 0 ? storageGet('ojq.editorMode', 'default') : 'default',
    editorFontFamily: normalizeCodeFont(storageGet('ojq.codeFont', '')),
    editorFormat: storageGet('ojq.format', 'kr'),
    uiMaterial: ['default', 'acrylic', 'glass'].indexOf(storageGet('ojq.uiMaterial', 'default')) >= 0 ? storageGet('ojq.uiMaterial', 'default') : 'default',
    uiOpacity: Math.max(40, Math.min(100, Number(storageGet('ojq.uiOpacity', '92')) || 92)),
    sampleOpacity: (function () {
      const n = Number(storageGet('ojq.sampleOpacity', '73'));
      return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 73;
    })(),
    headingColor: normalizeColor(storageGet('ojq.headingColor', '')),
    descColor: normalizeColor(storageGet('ojq.descColor', '')),
    navColor: normalizeColor(storageGet('ojq.navColor', '')),
    navBorderColor: normalizeColor(storageGet('ojq.navBorderColor', '')),
    wallpaper: storageGet('ojq.wallpaper', ''),
    codeCache: {},
    timers: [],
    fetchedDraft: null,
    activeExamListId: '',
    route: { parts: [], query: {} }
  };

  // 在线版未登录时为游客；离线单文件版保留本地编辑能力。
  App.isGuest = function () { return !!S.online && !S.auth.user; };

  const LANGS = App.LANGS = {
    c: { name: 'C(gcc)', ext: 'c', digit: 1, required: true, pathKey: 'gcc' },
    cpp: { name: 'C++(g++)', ext: 'cpp', digit: 2, required: true, pathKey: 'gpp' },
    c_clang: { name: 'C(clang)', ext: 'c', digit: 35, required: false, pathKey: 'clang' },
    cpp_clang: { name: 'C++(clang++)', ext: 'cpp', digit: 36, required: false, pathKey: 'clangpp' },
    java: { name: 'Java', ext: 'java', digit: 3, required: false, pathKey: 'javac' },
    python: { name: 'Python', ext: 'py', digit: 4, required: true, pathKey: 'python' },
    pypy3: { name: 'PyPy3', ext: 'py', digit: 5, required: false, pathKey: 'pypy3' },
    csharp: { name: 'C#', ext: 'cs', digit: 6, required: false, pathKey: 'dotnet' },
    kotlin: { name: 'Kotlin', ext: 'kt', digit: 7, required: false, pathKey: 'kotlinc' },
    scala: { name: 'Scala', ext: 'scala', digit: 8, required: false, pathKey: 'scalac' },
    go: { name: 'Go', ext: 'go', digit: 9, required: false, pathKey: 'go' },
    rust: { name: 'Rust', ext: 'rs', digit: 10, required: false, pathKey: 'rustc' },
    swift: { name: 'Swift', ext: 'swift', digit: 11, required: false, pathKey: 'swiftc' },
    objc: { name: 'Objective-C', ext: 'm', digit: 12, required: false, pathKey: 'objc' },
    d: { name: 'D', ext: 'd', digit: 13, required: false, pathKey: 'd' },
    pascal: { name: 'Pascal', ext: 'pas', digit: 14, required: false, pathKey: 'fpc' },
    ruby: { name: 'Ruby', ext: 'rb', digit: 15, required: false, pathKey: 'ruby' },
    php: { name: 'PHP', ext: 'php', digit: 16, required: false, pathKey: 'php' },
    javascript: { name: 'JavaScript', ext: 'js', digit: 17, required: false, pathKey: 'node' },
    typescript: { name: 'TypeScript', ext: 'ts', digit: 18, required: false, pathKey: 'tsc' },
    racket: { name: 'Racket', ext: 'rkt', digit: 19, required: false, pathKey: 'racket' },
    commonlisp: { name: 'Common Lisp', ext: 'lisp', digit: 20, required: false, pathKey: 'sbcl' },
    haskell: { name: 'Haskell', ext: 'hs', digit: 21, required: false, pathKey: 'ghc' },
    ocaml: { name: 'OCaml', ext: 'ml', digit: 22, required: false, pathKey: 'ocamlc' },
    lua: { name: 'Lua', ext: 'lua', digit: 23, required: false, pathKey: 'lua' },
    perl: { name: 'Perl', ext: 'pl', digit: 24, required: false, pathKey: 'perl' },
    awk: { name: 'AWK', ext: 'awk', digit: 25, required: false, pathKey: 'awk' },
    octave: { name: 'Octave', ext: 'm', digit: 26, required: false, pathKey: 'octave' },
    r: { name: 'R', ext: 'R', digit: 27, required: false, pathKey: 'Rscript' },
    ada: { name: 'Ada', ext: 'adb', digit: 28, required: false, pathKey: 'gnatmake' },
    nim: { name: 'Nim', ext: 'nim', digit: 29, required: false, pathKey: 'nim' },
    prolog: { name: 'Prolog', ext: 'pl', digit: 30, required: false, pathKey: 'swipl' },
    mono: { name: 'Mono', ext: 'cs', digit: 31, required: false, pathKey: 'mcs' },
    crystal: { name: 'Crystal', ext: 'cr', digit: 32, required: false, pathKey: 'crystal' },
    vala: { name: 'Vala', ext: 'vala', digit: 33, required: false, pathKey: 'valac' },
    asm: { name: '汇编', ext: 'asm', digit: 34, required: false, pathKey: 'nasm' }
  };
  App.LANG_ORDER = ['c', 'cpp', 'c_clang', 'cpp_clang', 'java', 'python', 'pypy3', 'csharp', 'kotlin', 'scala', 'go', 'rust', 'swift', 'objc', 'd', 'pascal', 'ruby', 'php', 'javascript', 'typescript', 'racket', 'commonlisp', 'haskell', 'ocaml', 'lua', 'perl', 'awk', 'octave', 'r', 'ada', 'nim', 'prolog', 'mono', 'crystal', 'vala', 'asm'];

  // 首页默认展示 8 门最常用语言；设置页可改，最多 8 门。
  const DEFAULT_HOME_LANGS = ['c', 'cpp', 'java', 'python', 'go', 'rust', 'csharp', 'javascript'];
  App.DEFAULT_HOME_LANGS = DEFAULT_HOME_LANGS.slice();
  function sanitizeHomeLangs(list) {
    if (!Array.isArray(list)) return DEFAULT_HOME_LANGS.slice();
    const seen = {};
    const out = [];
    list.forEach(function (id) {
      if (out.length >= 8 || seen[id] || App.LANG_ORDER.indexOf(id) < 0) return;
      seen[id] = true;
      out.push(id);
    });
    return out;
  }
  function initialHomeLangs() {
    const raw = storageGet('ojq.homeLangs', '');
    if (!raw) return DEFAULT_HOME_LANGS.slice();
    try {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) return sanitizeHomeLangs(list);
    } catch (e) { /* ignore */ }
    return DEFAULT_HOME_LANGS.slice();
  }
  App.homeLangs = function () { return (S.homeLangs || DEFAULT_HOME_LANGS).slice(0, 8); };
  App.setHomeLangs = function (list) {
    const clean = sanitizeHomeLangs(list);
    S.homeLangs = clean;
    storageSet('ojq.homeLangs', JSON.stringify(clean));
    return clean;
  };
  S.homeLangs = initialHomeLangs();

  const STATUS_INFO = App.STATUS_INFO = {
    ac: { label: 'AC', desc: '通过' },
    wa: { label: 'WA', desc: '答案错误' },
    pe: { label: 'PE', desc: '格式错误' },
    ce: { label: 'CE', desc: '编译错误' },
    re: { label: 'RE', desc: '运行错误' },
    tle: { label: 'TLE', desc: '运行超时' },
    mle: { label: 'MLE', desc: '内存超限' },
    ole: { label: 'OLE', desc: '输出超限' },
    se: { label: 'SE', desc: '系统错误' }
  };
  const STD_FALLBACK = App.STD_FALLBACK = {
    c: ['gnu23', 'gnu17', 'gnu11'],
    cpp: ['gnu++26', 'gnu++23', 'gnu++20', 'gnu++17', 'gnu++14', 'gnu++11'],
    c_clang: ['c23', 'c17', 'c11'],
    cpp_clang: ['c++26', 'c++23', 'c++20', 'c++17', 'c++14', 'c++11'],
    java: ['17', '21', '25', '27'],
    python: ['3.15'],
    pypy3: ['7.3'],
    csharp: ['10.0'],
    kotlin: ['latest'],
    scala: ['latest'],
    go: ['1.26.8'],
    rust: ['latest'],
    swift: ['latest'],
    objc: ['latest'],
    d: ['latest'],
    pascal: ['latest'],
    ruby: ['latest'],
    php: ['latest'],
    javascript: ['latest'],
    typescript: ['latest'],
    racket: ['latest'],
    commonlisp: ['latest'],
    haskell: ['latest'],
    ocaml: ['latest'],
    lua: ['latest'],
    perl: ['latest'],
    awk: ['latest'],
    octave: ['latest'],
    r: ['latest'],
    ada: ['latest'],
    nim: ['latest'],
    prolog: ['latest'],
    mono: ['latest'],
    crystal: ['latest'],
    vala: ['latest'],
    asm: ['latest']
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  App.esc = esc;
  function stars(n) {
    n = Math.max(0, Math.min(5, Math.round(Number(n) || 0)));
    return n ? '★'.repeat(n) : '';
  }
  App.stars = stars;
  App.$ = function (sel, root) { return (root || document).querySelector(sel); };
  App.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function debounce(fn, ms) {
    let t = null;
    return function () {
      const args = arguments, ctx = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, ms || 200);
    };
  }
  App.debounce = debounce;

  function pad2(n) { return String(n).padStart(2, '0'); }
function fmtTime(ms) {
    // 只有真的没有数据才显示「—」：极短程序的耗时可能不足 1 ms，
    // 不能因为值很小就被当成未知而留空。
    if (ms == null || !isFinite(ms) || ms < 0) return '—';
    if (ms < 1) return '<1 ms';
    return ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(2) + ' s';
  }
  function fmtMem(kb) {
    if (kb == null || !isFinite(kb) || kb <= 0) return '—';
    return kb >= 1024 ? (kb / 1024).toFixed(1) + ' MB' : Math.round(kb) + ' KB';
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDateShort(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtClock(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return (h > 0 ? pad2(h) + ':' : '') + pad2(m) + ':' + pad2(s);
  }
  function dayKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  App.fmtTime = fmtTime; App.fmtMem = fmtMem; App.fmtDate = fmtDate; App.fmtDateShort = fmtDateShort;
  App.fmtClock = fmtClock; App.dayKey = dayKey;
  App.langName = function (lang) { return (LANGS[lang] || {}).name || lang || ''; };
  App.supportsO2 = function (lang) { return lang === 'c' || lang === 'cpp' || lang === 'c_clang' || lang === 'cpp_clang'; };
  App.compileCommand = function (lang, std, o2, stackKB) {
    const opt = o2 !== false;
    if (lang === 'c' || lang === 'cpp' || lang === 'c_clang' || lang === 'cpp_clang') {
      const clang = lang === 'c_clang' || lang === 'cpp_clang';
      const isC = lang === 'c' || lang === 'c_clang';
      const cc = isC ? (clang ? 'clang' : 'gcc') : (clang ? 'clang++' : 'g++');
      const ext = isC ? 'c' : 'cpp';
      return cc + ' -std=' + std + (clang ? ' -pedantic-errors' : '') + (opt ? ' -O2' : '') +
        ' -pipe -finput-charset=UTF-8' + (stackKB > 0 ? ' -Wl,--stack,' + (Number(stackKB) * 1024) : '') +
        ' Main.' + ext + ' -o main' + (isC ? ' -lm' : '');
    }
    if (lang === 'python') return 'python3 -X utf8 -m py_compile Main.py';
    if (lang === 'pypy3') return 'pypy3 Main.py';
    if (lang === 'java') return 'javac --release ' + std + ' -encoding UTF-8 -d . Main.java';
    if (lang === 'go') return 'go build -o main Main.go';
    if (lang === 'csharp') return 'dotnet build -c Release -o out Main.csproj && dotnet out/Main.dll';
    if (lang === 'kotlin') return 'kotlinc Main.kt -include-runtime -d main.jar && java -jar main.jar';
    if (lang === 'scala') return 'scalac Main.scala -d . && scala -classpath . Main';
    if (lang === 'rust') return 'rustc -O Main.rs -o main';
    if (lang === 'swift') return 'swiftc -O Main.swift -o main';
    if (lang === 'objc') return 'gcc -x objective-c Main.m -o main -lobjc -lm';
    if (lang === 'd') return 'dmd -O Main.d -of=main';
    if (lang === 'pascal') return 'fpc -O2 -o./main Main.pas';
    if (lang === 'mono') return 'mcs -out:main.exe Main.cs && mono main.exe';
    if (lang === 'ruby') return 'ruby Main.rb';
    if (lang === 'php') return 'php Main.php';
    if (lang === 'javascript') return 'node Main.js';
    if (lang === 'typescript') return 'tsc Main.ts --outFile main.js --target ES2020 --module none && node main.js';
    if (lang === 'racket') return 'racket Main.rkt';
    if (lang === 'commonlisp') return 'sbcl --script Main.lisp';
    if (lang === 'haskell') return 'ghc -O2 -o main Main.hs';
    if (lang === 'ocaml') return 'ocamlc -o main Main.ml';
    if (lang === 'lua') return 'lua Main.lua';
    if (lang === 'perl') return 'perl Main.pl';
    if (lang === 'awk') return 'awk -f Main.awk';
    if (lang === 'octave') return 'octave --no-gui --quiet Main.m';
    if (lang === 'r') return 'Rscript --vanilla Main.R';
    if (lang === 'ada') return 'gnatmake -O2 -o main Main.adb';
    if (lang === 'nim') return 'nim c -d:release --out:main Main.nim';
    if (lang === 'prolog') return 'swipl -q -f Main.pl -g main -t halt';
    if (lang === 'crystal') return 'crystal build --release -o main Main.cr';
    if (lang === 'vala') return 'valac Main.vala -o main';
    if (lang === 'asm') return 'nasm -f elf64 Main.asm -o main.o && ld -o main main.o';
    return '';
  };
  App.stLabel = function (s) { return (STATUS_INFO[s] || {}).label || (s ? String(s).toUpperCase() : '—'); };

  /** TLE / MLE / OLE 完成后弹窗提示，并列出判题器给出的错误信息。 */
  App.showLimitWarning = function (sub) {
    if (!sub || !['tle', 'mle', 'ole'].includes(sub.status)) return;
    const p = (S.problems || []).find(function (x) { return x && x.id === sub.problemId; }) || {};
    const detail = [];
    if (sub.msg) detail.push(String(sub.msg));
    (sub.cases || []).forEach(function (c) {
      if (c && c.status === sub.status && c.msg) detail.push('测试点 #' + (c.idx || '?') + '：' + c.msg);
    });
    let title = '代码运行超出限制';
    let advice = '请优化你的代码后重新提交。';
    if (sub.status === 'tle') {
      title = '代码超过最大时间限制';
      advice = '你的代码超过最大时间限制（' + (p.timeLimit || '?') + ' ms），请优化算法或减少循环/递归。';
    } else if (sub.status === 'mle') {
      title = '代码超过最大内存限制';
      advice = '你的代码超过最大内存限制（' + (p.memoryLimit || '?') + ' MB），请减少数组/容器占用或及时释放内存。';
    } else if (sub.status === 'ole') {
      title = '代码输出超限';
      advice = '你的代码输出超过系统允许的最大大小，请检查是否死循环输出、调试输出过多或输出格式异常。';
    }
    const body = '<div class="notice-box">' + esc(advice) + '</div>' +
      '<div class="result-meta"><span>提交号 <b class="mono">' + esc(sub.sid || '') + '</b></span>' +
      '<span>状态 ' + esc(App.stLabel(sub.status)) + '</span>' +
      '<span>用时 ' + fmtTime(sub.timeMs) + ' · 内存 ' + fmtMem(sub.memoryKB) + '</span></div>' +
      (detail.length ? '<div class="muted small" style="margin-top:8px;">判题信息</div><pre class="output-pre">' + esc(detail.slice(0, 8).join('\n')) + '</pre>' : '');
    App.modal({
      title: title,
      body: body,
      footer: [{ text: '知道了', cls: 'primary', onClick: function (close) { close(); } }]
    });
  };
  App.phaseText = function (ph) { return ({ queued: '排队中', compiling: '编译中', running: '运行中' })[ph] || ''; };

  App.addTimer = function (cancelFn) { S.timers.push(cancelFn); };
  function clearTimers() {
    for (const fn of S.timers) { try { fn(); } catch (e) { /* ignore */ } }
    S.timers = [];
  }
  App.clearTimers = clearTimers;

  function downloadText(text, filename, mime) {
    const blob = new Blob([text], { type: mime || 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  App.downloadJSON = function (obj, filename) { downloadText(JSON.stringify(obj, null, 2), filename); };

  function toast(msg, type) {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () { el.classList.add('out'); }, 2400);
    setTimeout(function () { el.remove(); }, 2850);
  }
  App.toast = toast;

  function openModal(opts) {
    const root = document.getElementById('modal-root');
    root.innerHTML = '<div class="modal-mask"><div class="modal' + (opts.wide ? ' wide' : '') + '">' +
      '<div class="modal-head"><h3>' + esc(opts.title || '') + '</h3><button class="modal-close" title="关闭">×</button></div>' +
      '<div class="modal-body"></div>' + (opts.footer ? '<div class="modal-foot"></div>' : '') + '</div></div>';
    const mask = root.firstElementChild;
    const body = mask.querySelector('.modal-body');
    if (typeof opts.body === 'string') body.innerHTML = opts.body;
    else if (opts.body) body.appendChild(opts.body);
    let closed = false;
    function close() {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', escHandler);
      mask.remove();
    }
    function escHandler(e) { if (e.key === 'Escape') close(); }
    mask.querySelector('.modal-close').addEventListener('click', close);
    mask.addEventListener('mousedown', function (e) { if (e.target === mask) close(); });
    document.addEventListener('keydown', escHandler);
    if (opts.footer) {
      const foot = mask.querySelector('.modal-foot');
      for (const b of opts.footer) {
        const btn = document.createElement('button');
        btn.className = 'btn ' + (b.cls || '');
        btn.textContent = b.text;
        btn.addEventListener('click', function () { b.onClick(close); });
        foot.appendChild(btn);
      }
    }
    if (opts.onMount) opts.onMount(body, close);
    return { close: close, body: body, mask: mask };
  }
  App.modal = openModal;

  function renderMath(tex, display) {
    if (window.OJLatex && window.OJLatex.convert) {
      try { return window.OJLatex.convert(tex, display); } catch (e) { /* fallthrough */ }
    }
    return '<code class="latex-error">' + esc(tex) + '</code>';
  }
  App.renderMath = renderMath;

  const MD_HTML_TAGS = {
    a: 1, img: 1, b: 1, strong: 1, i: 1, em: 1, u: 1, s: 1, del: 1,
    code: 1, pre: 1, blockquote: 1, ul: 1, ol: 1, li: 1, p: 1, div: 1,
    span: 1, br: 1, hr: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
    table: 1, thead: 1, tbody: 1, tr: 1, th: 1, td: 1, sup: 1, sub: 1
  };
  const MD_HTML_BLOCK_TAGS = {
    table: 1, thead: 1, tbody: 1, tfoot: 1, tr: 1, td: 1, th: 1,
    div: 1, p: 1, blockquote: 1, pre: 1, ul: 1, ol: 1, li: 1,
    h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1, hr: 1
  };

  function safeMdUrl(v) {
    const s = String(v == null ? '' : v).trim();
    return /^(https?:\/\/|\/|#)/i.test(s) ? s : '';
  }

  function mdAttr(raw, name) {
    const re = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i');
    const m = re.exec(raw);
    return m ? (m[1] != null ? m[1] : (m[2] != null ? m[2] : m[3] || '')) : '';
  }

  function safeMdStyle(v) {
    let s = String(v == null ? '' : v).trim();
    if (!s) return '';
    s = s.replace(/url\s*\([^)]*\)/gi, '').replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/javascript:/gi, '').replace(/@import/gi, '').replace(/behavior\s*:/gi, '');
    return s.slice(0, 600);
  }

  function protectMdHtml(s, store) {
    return String(s == null ? '' : s).replace(/<\/?([a-z][a-z0-9]*)(?:\s[^>]*)?\/?>/gi, function (raw, name) {
      const tag = String(name || '').toLowerCase();
      if (!MD_HTML_TAGS[tag]) return raw;
      let out = '';
      if (raw.charAt(1) === '/') out = '</' + tag + '>';
      else if (tag === 'br' || tag === 'hr') out = '<' + tag + '>';
      else if (tag === 'img') {
        const src = safeMdUrl(mdAttr(raw, 'src'));
        if (!src) return '';
        const alt = mdAttr(raw, 'alt');
        out = '<img class="md-img" alt="' + esc(alt) + '" src="' + esc(src) + '" loading="lazy">';
      } else {
        const attrs = [];
        if (tag === 'a') {
          const href = safeMdUrl(mdAttr(raw, 'href'));
          attrs.push('href="' + esc(href) + '" target="_blank" rel="noopener"');
        }
        if (tag === 'td' || tag === 'th') {
          ['colspan', 'rowspan'].forEach(function (k) {
            const n = mdAttr(raw, k);
            if (/^\d{1,3}$/.test(n)) attrs.push(k + '="' + n + '"');
          });
        }
        const style = safeMdStyle(mdAttr(raw, 'style'));
        if (style) attrs.push('style="' + esc(style) + '"');
        out = '<' + tag + (attrs.length ? ' ' + attrs.join(' ') : '') + '>';
      }
      store.push(out);
      return '\u0003' + (store.length - 1) + '\u0003';
    });
  }

  function inlineMd(s) {
    const codes = [];
    const maths = [];
    const htmlTags = [];
    let t = String(s == null ? '' : s);
    // 行内代码先整体保护，避免代码里的 HTML 标签被当成原始 HTML 渲染
    t = t.replace(/`([^`]+)`/g, function (m, c) {
      codes.push('<code>' + esc(c) + '</code>');
      return '\u0001' + (codes.length - 1) + '\u0001';
    });
    t = protectMdHtml(t, htmlTags);
    // 公式要在转义前提取，否则 \frac 的 {}、& 会被 HTML 转义破坏
    t = t.replace(/\$([^$\n]+?)\$/g, function (m, tex) {
      maths.push(renderMath(tex, false));
      return '\u0002' + (maths.length - 1) + '\u0002';
    });
    t = esc(t);
    t = t.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    t = t.replace(/~~([^~]+?)~~/g, '<del>$1</del>');
    t = t.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+|\/[^)\s]+|\.{0,2}\/[^)\s]+)\)/g, '<img class="md-img" alt="$1" src="$2" loading="lazy">');
    t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    t = t.replace(/\u0001(\d+)\u0001/g, function (m, i) { return codes[+i]; });
    t = t.replace(/\u0002(\d+)\u0002/g, function (m, i) { return maths[+i]; });
    t = t.replace(/\u0003(\d+)\u0003/g, function (m, i) { return htmlTags[+i] || ''; });
    return t;
  }
  function splitRow(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (s) { return s.trim(); });
  }
  function md(src) {
    if (src == null || src === '') return '';
    const raw = String(src).replace(/\r\n?/g, '\n');
    const blocks = [];
    let text = raw.replace(/```([A-Za-z0-9+#-]*)[ \t]*\n?([\s\S]*?)```/g, function (m, lang, code) {
      blocks.push('<pre class="md-pre"><code>' + esc(code.replace(/\n$/, '')) + '</code></pre>');
      return '\n\u0000CB' + (blocks.length - 1) + '\u0000\n';
    });
    // 块级公式 $$...$$（可跨行）
    text = text.replace(/\$\$([\s\S]+?)\$\$/g, function (m, tex) {
      blocks.push('<div class="math-block">' + renderMath(tex, true) + '</div>');
      return '\n\u0000MB' + (blocks.length - 1) + '\u0000\n';
    });
    const lines = text.split('\n');
    const out = [];
    let i = 0;
    let para = [];
    function flush() {
      if (!para.length) return;
      out.push('<p>' + para.map(inlineMd).join('<br>') + '</p>');
      para = [];
    }
    while (i < lines.length) {
      const line = lines[i];
      const hb = /^\s*<([a-z][a-z0-9]*)\b/i.exec(line);
      if (hb && MD_HTML_BLOCK_TAGS[hb[1].toLowerCase()] && line.trim().charAt(1) !== '/') {
        flush();
        const htag = hb[1].toLowerCase();
        if (htag === 'hr') { out.push(inlineMd(line)); i++; continue; }
        const parts = [];
        const openRe = new RegExp('<' + htag + '\\b', 'gi');
        const closeRe = new RegExp('</' + htag + '\\b', 'gi');
        let depth = 0;
        do {
          const hl = lines[i];
          parts.push(inlineMd(hl));
          depth += (hl.match(openRe) || []).length - (hl.match(closeRe) || []).length;
          i++;
        } while (i < lines.length && depth > 0);
        out.push(parts.join('\n'));
        continue;
      }
      const cb = /^\u0000CB(\d+)\u0000$/.exec(line.trim());
      if (cb) { flush(); out.push(blocks[+cb[1]]); i++; continue; }
      const mb = /^\u0000MB(\d+)\u0000$/.exec(line.trim());
      if (mb) { flush(); out.push(blocks[+mb[1]]); i++; continue; }
      if (line.trim() === '') { flush(); i++; continue; }
      let m = /^(#{1,6})\s+(.*)$/.exec(line);
      if (m) { flush(); const lv = m[1].length; out.push('<h' + lv + '>' + inlineMd(m[2].trim()) + '</h' + lv + '>'); i++; continue; }
      if (/^(---+|\*\*\*+|___+)\s*$/.test(line.trim())) { flush(); out.push('<hr>'); i++; continue; }
      if (/^\s*>/.test(line)) {
        flush();
        const q = [];
        while (i < lines.length && /^\s*>/.test(lines[i])) { q.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
        out.push('<blockquote>' + q.map(inlineMd).join('<br>') + '</blockquote>');
        continue;
      }
      if (/^\s*[-*+]\s+/.test(line)) {
        flush();
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*+]\s+/, '')); i++; }
        out.push('<ul>' + items.map(function (t) { return '<li>' + inlineMd(t) + '</li>'; }).join('') + '</ul>');
        continue;
      }
      if (/^\s*\d+[.)]\s+/.test(line)) {
        flush();
        const items = [];
        while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*\d+[.)]\s+/, '')); i++; }
        out.push('<ol>' + items.map(function (t) { return '<li>' + inlineMd(t) + '</li>'; }).join('') + '</ol>');
        continue;
      }
      if (line.indexOf('|') >= 0 && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        flush();
        const header = splitRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].indexOf('|') >= 0 && lines[i].trim() !== '') { rows.push(splitRow(lines[i])); i++; }
        out.push('<table><thead><tr>' + header.map(function (c) { return '<th>' + inlineMd(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inlineMd(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>');
        continue;
      }
      para.push(line);
      i++;
    }
    flush();
    return out.join('\n');
  }
  App.md = md;

  /* ---------------- 题面打印（导出 PDF） ---------------- */
  const PRINT_CSS = [
    '@page { size: A4; margin: 14mm 14mm 16mm; }',
    'body { font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif; font-size: 12pt; line-height: 1.6; color: #111; margin: 0; }',
    'h1 { font-size: 17pt; margin: 0 0 2mm; }',
    '.meta { font-size: 9.5pt; color: #555; border-bottom: 1px solid #ddd; padding-bottom: 3mm; margin-bottom: 4mm; }',
    'h2 { font-size: 13pt; margin: 5mm 0 2mm; }',
    'h3 { font-size: 12pt; margin: 4mm 0 1.5mm; }',
    'p { margin: 0 0 2.5mm; }',
    'pre { background: #f7f7f8; border: 1px solid #e3e3e6; border-radius: 4px; padding: 2.5mm 3mm; font-size: 9.5pt; white-space: pre-wrap; word-break: break-all; }',
    'code { font-family: Consolas, "Courier New", monospace; }',
    '.pair { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; margin: 0 0 3mm; page-break-inside: avoid; }',
    '.pair .cell { border: 1px solid #ddd; border-radius: 4px; }',
    '.pair .cell .t { font-size: 9pt; color: #666; padding: 1mm 2mm; border-bottom: 1px solid #eee; background: #fafafa; }',
    '.pair .cell pre { border: 0; margin: 0; border-radius: 0; background: #fff; }',
    'img { max-width: 100%; }',
    'math { font-size: 12pt; }',
    '.math-block { text-align: center; margin: 3mm 0; overflow-x: auto; }',
    'table { border-collapse: collapse; }',
    'td, th { border: 1px solid #ddd; padding: 1.5mm 2.5mm; }',
    '.foot { margin-top: 6mm; font-size: 9pt; color: #888; border-top: 1px solid #eee; padding-top: 2mm; }',
    '.cover { page-break-after: always; padding-top: 30mm; }',
    '.cover h1 { font-size: 24pt; margin: 0 0 6mm; }',
    '.cover .meta { font-size: 10.5pt; color: #555; border: 0; padding: 0; }',
    '.problem { page-break-after: always; }',
    '.problem:last-child { page-break-after: auto; }'
  ].join('\n');

  /** 单题的 A4 题面片段（题号、限制、描述、样例），供单题与整套打印共用。 */
  function problemStatementHTML(p) {
    const samples = (Array.isArray(p.samples) ? p.samples : []).map(function (s, i) {
      return '<div class="pair"><div class="cell"><div class="t">样例 ' + (i + 1) + ' 输入</div><pre>' + esc(s.input) + '</pre></div>' +
        '<div class="cell"><div class="t">样例 ' + (i + 1) + ' 输出</div><pre>' + esc(s.output) + '</pre></div></div>';
    }).join('');
    return '<h1>' + esc(p.id + ' · ' + p.title) + '</h1>' +
      '<div class="meta">时间限制 ' + p.timeLimit + ' ms · 内存限制 ' + p.memoryLimit + ' MB · 评测 ' +
      (p.judgeType === 'special' ? '特殊评判' : (p.strictOutput ? '严格比对' : '忽略行末空格')) +
      (p.source ? ' · 来源 ' + esc(p.source) : '') +
      (Array.isArray(p.tags) && p.tags.length ? ' · ' + esc(p.tags.join('/')) : '') + '</div>' +
      md(p.description) +
      (p.inputFormat ? '<h3>输入格式</h3>' + md(p.inputFormat) : '') +
      (p.outputFormat ? '<h3>输出格式</h3>' + md(p.outputFormat) : '') +
      (samples ? '<h3>样例</h3>' + samples : '') +
      (p.hint ? '<h3>提示</h3>' + md(p.hint) : '');
  }

  /**
   * 打开 A4 打印视图并自动唤起打印对话框（选择「另存为 PDF」即得到完整 PDF）。
   * opts.title 为封面标题；opts.cover === false 时不加封面（单题导出）。
   */
  function printProblems(problems, opts) {
    opts = opts || {};
    if (!/^https?:/.test(location.href)) { toast('离线单文件版无法打印题面，请用 node server.js 启动后导出', 'err'); return; }
    const list = (Array.isArray(problems) ? problems : []).filter(Boolean);
    if (!list.length) { toast('没有可导出的题目', 'err'); return; }
    const w = window.open('', '_blank', 'width=920,height=1000');
    if (!w) { toast('浏览器拦截了打印窗口，请允许弹窗后重试', 'err'); return; }
    const title = opts.title || (list.length === 1 ? (list[0].id + ' ' + list[0].title) : '题面合集');
    const cover = opts.cover === false ? '' : '<div class="cover"><h1>' + esc(title) + '</h1>' +
      '<div class="meta">共 ' + list.length + ' 题 · 导出时间 ' + new Date().toLocaleString('zh-CN') + '</div></div>';
    const body = cover + list.map(function (p) {
      return '<div class="problem">' + problemStatementHTML(p) + '</div>';
    }).join('') +
      '<div class="foot">由 OJqACM 导出 · ' + new Date().toLocaleString('zh-CN') + ' · 共 ' + list.length + ' 题</div>';
    w.document.write('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
      '<base href="' + location.origin + '/">' +
      '<title>' + esc(title) + '</title><style>' + PRINT_CSS + '</style></head>' +
      '<body>' + body + '</body></html>');
    w.document.close();
    const go = function () {
      try { w.focus(); w.print(); } catch (e) { /* 用户可手动 Ctrl+P */ }
    };
    if (w.document.readyState === 'complete') setTimeout(go, 350);
    else w.addEventListener('load', function () { setTimeout(go, 350); });
  }
  App.printProblems = printProblems;
  App.printProblem = function (p) {
    printProblems([p], { title: p.id + ' ' + p.title, cover: false });
  };

  /* ---------------- 题面图片上传 ---------------- */
  function shrinkImage(file, maxW, maxH, quality) {
    maxW = maxW || 1400;
    maxH = maxH || 1400;
    quality = quality || 0.86;
    return new Promise(function (resolve, reject) {
      const reader = new FileReader();
      reader.onerror = function () { reject(new Error('读取图片失败')); };
      reader.onload = function () {
        const img = new Image();
        img.onerror = function () { reject(new Error('图片解码失败')); };
        img.onload = function () {
          const scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
          if (scale >= 1 && file.size <= 900 * 1024) { resolve(reader.result); return; }
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  App.shrinkImage = shrinkImage;

  async function uploadImage(dataUrl) {
    return api('/api/uploads', { method: 'POST', body: { data: dataUrl } });
  }
  App.uploadImage = uploadImage;

  function samplesHTML(samples) {
    if (!samples || !samples.length) return '';
    return '<div class="samples"><h3>样例</h3>' + samples.map(function (s, i) {
      return '<div class="sample"><div class="sample-head"><span>样例 ' + (i + 1) + ' · 输入</span>' +
        '<button class="btn small" data-copy="' + esc(s.input) + '">复制输入</button></div>' +
        '<pre>' + esc(s.input || '(空)') + '</pre>' +
        '<div class="sample-head"><span>样例 ' + (i + 1) + ' · 输出</span>' +
        '<button class="btn small" data-copy="' + esc(s.output) + '">复制输出</button></div>' +
        '<pre>' + esc(s.output || '(空)') + '</pre></div>';
    }).join('') + '</div>';
  }
  App.samplesHTML = samplesHTML;

  function diffHTML(idx, diff) {
    if (!diff) return '';
    function rows(list) {
      return (list || []).map(function (r) {
        const text = r.missing ? '<span class="dtext missing">(缺少此行)</span>' : '<span class="dtext">' + (r.text === '' ? '&nbsp;' : esc(r.text)) + '</span>';
        return '<div class="diff-row' + (r.no === diff.line ? ' hl' : '') + '"><span class="lineno">' + r.no + '</span>' + text + '</div>';
      }).join('');
    }
    return '<div class="diff"><div class="diff-head">测试点 #' + idx + ' · 首个差异在第 ' + diff.line + ' 行</div>' +
      '<div class="diff-cols"><div class="diff-col"><h4>期望输出</h4><div>' + rows(diff.expectedCtx) + '</div></div>' +
      '<div class="diff-col"><h4>实际输出</h4><div>' + rows(diff.actualCtx) + '</div></div></div></div>';
  }

  function resultHTML(sub) {
    if (!sub) return '';
    if (sub.phase && sub.phase !== 'done') {
      return '<div class="result-card"><div class="verdict"><span class="spin"></span> ' + (App.phaseText(sub.phase) || '判题中') + '…</div>' +
        '<div class="result-meta"><span>提交号 <b class="mono">' + esc(sub.sid) + '</b></span></div></div>';
    }
    const st = sub.status || 'se';
    const info = STATUS_INFO[st] || { label: String(st).toUpperCase(), desc: '未知状态' };
    let html = '<div class="result-card"><div class="verdict ' + st + '">' + info.label + ' <span class="verdict-sub">' + info.desc + '</span>' +
      '<span class="verdict-sub">用时 ' + fmtTime(sub.timeMs) + ' · 内存 ' + fmtMem(sub.memoryKB) +
      (typeof sub.score === 'number' ? ' · 得分 ' + sub.score : '') + '</span></div>';
    html += '<div class="result-meta"><span>提交号 <b class="mono">' + esc(sub.sid) + '</b></span>' +
      '<span>用户 ' + esc(sub.user || '') + '</span>' +
      '<span>' + esc(App.langName(sub.lang)) + (sub.std ? ' · ' + esc(sub.std) : '') + '</span>' +
      '<span>' + fmtDate(sub.createdAt) + '</span></div>';
    if (st === 'ce') {
      html += '<div class="compile-error">' + esc(sub.compileError || sub.msg || '编译失败') + '</div></div>';
      return html;
    }
    const cases = sub.cases || [];
    const passed = cases.filter(function (c) { return c.status === 'ac'; }).length;
    html += '<div class="case-line"><span class="idx">测试点</span><span class="st st-ac">通过 ' + passed + '</span><span class="info">共 ' + cases.length + ' 个</span></div>';
    html += cases.map(function (c) {
      return '<div class="case-line"><span class="idx">#' + c.idx + '</span><span class="st st-' + (c.status || 'se') + '">' + App.stLabel(c.status) + '</span>' +
        '<span class="info">' + fmtTime(c.timeMs) + ' · ' + fmtMem(c.memoryKB) + (typeof c.points === 'number' ? ' · ' + c.points + ' 分' : '') + '</span>' +
        '<span class="msg">' + esc(c.msg || '') + '</span></div>';
    }).join('');
    let shown = 0;
    for (const c of cases) {
      if (c.status !== 'ac' && shown < 3) {
        shown++;
        if (c.diff) html += diffHTML(c.idx, c.diff);
        if (c.actualText != null && c.actualText !== '') {
          html += '<details class="actual-output"><summary>实际输出（测试点 #' + c.idx + '）</summary><pre>' + esc(c.actualText) + '</pre></details>';
        }
      }
    }
    return html + '</div>';
  }
  App.resultHTML = resultHTML;

  function runResultHTML(res, hasCustomInput) {
    if (!res || res.ok === false) {
      return '<div class="result-card"><div class="verdict ce">编译错误 <span class="verdict-sub">自测运行</span></div>' +
        '<div class="compile-error">' + esc((res && (res.compileError || res.msg)) || '编译失败') + '</div></div>';
    }
    const cases = res.cases || [];
    if (hasCustomInput && cases.length === 1) {
      const c = cases[0];
      const st = c.status === 'ok' ? 'ac' : c.status;
      let html = '<div class="result-card"><div class="verdict ' + st + '">' + (c.status === 'ok' ? '运行完成' : App.stLabel(c.status)) +
        ' <span class="verdict-sub">用时 ' + fmtTime(c.timeMs) + ' · 内存 ' + fmtMem(c.memoryKB) + ' · 自测不生成提交记录</span></div>';
      if (c.status !== 'ok' && c.msg) html += '<div class="result-meta"><span>' + esc(c.msg) + '</span></div>';
      if (c.stderrText) html += '<div class="result-meta"><span>标准错误</span></div><pre class="output-pre">' + esc(c.stderrText) + '</pre>';
      html += '<div class="result-meta"><span>标准输出</span></div><pre class="output-pre">' + esc(c.outputText != null ? c.outputText : (c.actualText || '')) + '</pre></div>';
      return html;
    }
    const st = res.status || (cases.length && cases.every(function (c) { return c.status === 'ac'; }) ? 'ac' : ((cases[0] || {}).status || 'se'));
    let html = '<div class="result-card"><div class="verdict ' + st + '">' + App.stLabel(st) +
      ' <span class="verdict-sub">样例自测 · 不生成提交记录</span></div>';
    html += '<div class="case-line"><span class="idx">通过</span><span class="st st-ac">' + cases.filter(function (c) { return c.status === 'ac'; }).length + '</span><span class="info">/ ' + cases.length + '</span></div>';
    html += cases.map(function (c) {
      return '<div class="case-line"><span class="idx">#' + c.idx + '</span><span class="st st-' + (c.status || 'se') + '">' + App.stLabel(c.status) + '</span>' +
        '<span class="info">' + fmtTime(c.timeMs) + ' · ' + fmtMem(c.memoryKB) + '</span><span class="msg">' + esc(c.msg || '') + '</span></div>';
    }).join('');
    let shown = 0;
    for (const c of cases) {
      if (c.status !== 'ac' && shown < 3) {
        shown++;
        if (c.diff) html += diffHTML(c.idx, c.diff);
        if (c.actualText != null && c.actualText !== '') {
          html += '<details class="actual-output"><summary>实际输出（测试点 #' + c.idx + '）</summary><pre>' + esc(c.actualText) + '</pre></details>';
        }
      }
    }
    return html + '</div>';
  }
  App.runResultHTML = runResultHTML;

  function confetti() {
    const canvas = document.getElementById('confetti-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const colors = ['#3fb950', '#3794ff', '#d29922', '#f85149', '#bc8cff', '#4ec9b0', '#ff7b72', '#7ee787'];
    const parts = [];
    for (let i = 0; i < 180; i++) {
      parts.push({
        x: window.innerWidth / 2 + (Math.random() - 0.5) * 460,
        y: window.innerHeight * 0.3 + (Math.random() - 0.5) * 90,
        vx: (Math.random() - 0.5) * 9,
        vy: Math.random() * -9 - 3,
        w: 5 + Math.random() * 7,
        h: 3 + Math.random() * 9,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.25,
        color: colors[i % colors.length],
        life: 90 + Math.random() * 70
      });
    }
    canvas.style.display = 'block';
    let frame = 0;
    function anim() {
      frame++;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      let alive = 0;
      for (const p of parts) {
        p.vy += 0.22; p.vx *= 0.995; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life--;
        if (p.life > 0 && p.y < window.innerHeight + 40) {
          alive++;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillStyle = p.color;
          ctx.globalAlpha = Math.min(1, p.life / 60);
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        }
      }
      if (alive && frame < 260) requestAnimationFrame(anim);
      else { ctx.clearRect(0, 0, window.innerWidth, window.innerHeight); canvas.style.display = 'none'; }
    }
    requestAnimationFrame(anim);
  }
  App.confetti = confetti;

  async function api(path, opts) {
    const o = Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {});
    const r = await fetch(path, o);
    let data = null;
    try { data = await r.json(); } catch (e) { /* non-JSON */ }
    if (!r.ok) {
      const msg = data && data.error ? data.error : 'HTTP ' + r.status;
      const err = new Error(msg);
      err.status = r.status;
      if (r.status === 401 && String(path).indexOf('/api/auth/') !== 0 && App.onAuthLost) {
        App.onAuthLost(msg);
      }
      throw err;
    }
    return data;
  }
  App.api = api;

  const LocalDB = {
    read: function (key, def) {
      try {
        const v = localStorage.getItem('ojq.local.' + key);
        return v == null ? def : JSON.parse(v);
      } catch (e) { return def; }
    },
    write: function (key, val) {
      try { localStorage.setItem('ojq.local.' + key, JSON.stringify(val)); }
      catch (e) { toast('本地存储写入失败：' + e.message, 'err'); }
    }
  };
  App.LocalDB = LocalDB;

  const FALLBACK_TEMPLATES = {
    c: '#include <stdio.h>\n\nint main(void) {\n    \n    return 0;\n}\n',
    cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    \n    return 0;\n}\n',
    c_clang: '#include <stdio.h>\n\nint main(void) {\n    \n    return 0;\n}\n',
    cpp_clang: '#include <iostream>\n\nint main() {\n    std::ios::sync_with_stdio(false);\n    std::cin.tie(nullptr);\n    \n    return 0;\n}\n',
    python: 'import sys\n\ndef main():\n    data = sys.stdin.read().split()\n    \n\nif __name__ == "__main__":\n    main()\n',
    java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        \n    }\n}\n',
    go: 'package main\n\nimport (\n    "bufio"\n    "fmt"\n    "os"\n)\n\nfunc main() {\n    in := bufio.NewReader(os.Stdin)\n    out := bufio.NewWriter(os.Stdout)\n    defer out.Flush()\n    _ = in\n    _ = out\n    fmt.Println()\n}\n'
  };
  App.FALLBACK_TEMPLATES = FALLBACK_TEMPLATES;

  const FALLBACK_PROBLEMS = [{
    id: 'A0001', title: 'A + B', source: '本地题库', difficulty: '入门', difficultyStars: 0,
    tags: ['基础'], knowledge: ['输入输出'],
    description: '输入两个整数，输出它们的和。',
    inputFormat: '一行两个整数 a 和 b。',
    outputFormat: '一个整数，表示 a + b。',
    hint: '',
    samples: [{ input: '1 2\n', output: '3\n' }],
    tests: [{ input: '1 2\n', output: '3\n', points: 100 }],
    timeLimit: 1000, memoryLimit: 256, strictOutput: false,
    origin: 'local', createdAt: '2026-01-01T00:00:00.000Z'
  }];

  function offlineEnv() {
    function mk(standards) {
      return { ok: false, path: '离线单文件版（仅编辑）', version: '需启动 node server.js 判题',
        standards: standards.map(function (id) { return { id: id, label: id, ok: true }; }) };
    }
    const compilers = { gdb: { ok: false, path: '', version: '' } };
    App.LANG_ORDER.forEach(function (lang) {
      compilers[lang] = mk(STD_FALLBACK[lang] || ['latest']);
      compilers[lang].required = !!(App.LANGS[lang] && App.LANGS[lang].required);
    });
    return {
      offline: true, platform: navigator.platform || 'browser', arch: '',
      compilers: compilers
    };
  }
  App.offlineEnv = offlineEnv;

  function defaultTemplates() {
    return window.OJ_SEED_TEMPLATES || FALLBACK_TEMPLATES;
  }

  function loadLocalData() {
    let problems = LocalDB.read('problems', null);
    if (!Array.isArray(problems) || !problems.length) {
      const seed = window.OJ_SEED_PROBLEMS;
      problems = (seed && seed.length) ? JSON.parse(JSON.stringify(seed)) : JSON.parse(JSON.stringify(FALLBACK_PROBLEMS));
      LocalDB.write('problems', problems);
    }
    S.problems = problems;
    let lists = LocalDB.read('lists', null);
    if (!Array.isArray(lists) || !lists.length) {
      const seedLists = window.OJ_SEED_LISTS;
      lists = (seedLists && seedLists.length) ? JSON.parse(JSON.stringify(seedLists)) : [];
      LocalDB.write('lists', lists);
    }
    S.lists = lists;
    S.submissions = LocalDB.read('submissions', []);
    const t = LocalDB.read('templates', null);
    S.templates = t || defaultTemplates();
    if (!t) LocalDB.write('templates', S.templates);
    if (!S.env) S.env = offlineEnv();
  }

  function nextLocalProblemId() {
    let max = 0;
    for (const p of S.problems) {
      const m = /^A(\d+)$/.exec(p.id || '');
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return 'A' + String(max + 1).padStart(4, '0');
  }
  function nextLocalListId() {
    let max = 0;
    for (const l of S.lists) {
      const m = /^S(\d+)$/.exec(l.id || '');
      if (m) max = Math.max(max, parseInt(m[1], 10));
    }
    return 'S' + String(max + 1).padStart(4, '0');
  }

  async function ensureData(force) {
    if (!S.online) { loadLocalData(); return; }
    if (App.isGuest()) {
      const res = await Promise.all([
        api('/api/problems'),
        api('/api/lists')
      ]);
      S.problems = Array.isArray(res[0]) ? res[0] : [];
      S.submissions = [];
      S.lists = Array.isArray(res[1]) ? res[1] : [];
      S.templates = defaultTemplates();
      S.env = null;
      return;
    }
    const res = await Promise.all([
      api('/api/problems'),
      api('/api/submissions?limit=5000'),
      api('/api/lists'),
      api('/api/templates')
    ]);
    S.problems = Array.isArray(res[0]) ? res[0] : [];
    S.submissions = Array.isArray(res[1]) ? res[1] : [];
    S.lists = Array.isArray(res[2]) ? res[2] : [];
    S.templates = res[3] || {};
    try { S.env = await api('/api/env'); } catch (e) { if (!S.env) S.env = offlineEnv(); }
  }
  App.ensureData = ensureData;

  async function refreshSubmissions() {
    if (!S.online) return;
    try { S.submissions = await api('/api/submissions?limit=5000'); } catch (e) { /* ignore */ }
  }
  App.refreshSubmissions = refreshSubmissions;

  /* 清空做题记录：服务端校验确认词，成功后重取全部数据（题库 AC 状态随之刷新） */
  async function clearSubmissions(payload) {
    const r = await api('/api/submissions/clear', { method: 'POST', body: JSON.stringify(payload || {}) });
    await ensureData(true);
    return r;
  }
  App.clearSubmissions = clearSubmissions;

  async function refreshProblems() {
    if (!S.online) return;
    try { S.problems = await api('/api/problems'); } catch (e) { /* ignore */ }
  }
  App.refreshProblems = refreshProblems;

  function mergeProblem(p) {
    const idx = S.problems.findIndex(function (x) { return x.id === p.id; });
    if (idx >= 0) S.problems[idx] = p;
    else S.problems.push(p);
  }

  async function saveProblem(payload, id) {
    if (S.online) {
      const r = id
        ? await api('/api/problems/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(payload) })
        : await api('/api/problems', { method: 'POST', body: JSON.stringify(payload) });
      const p = r.problem || r;
      mergeProblem(p);
      return p;
    }
    let saved;
    if (id) {
      const idx = S.problems.findIndex(function (x) { return x.id === id; });
      const cur = S.problems[idx] || {};
      saved = Object.assign({}, cur, payload, {
        id: id,
        createdAt: cur.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      S.problems[idx] = saved;
    } else {
      saved = Object.assign({}, payload, {
        id: nextLocalProblemId(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      S.problems.push(saved);
    }
    LocalDB.write('problems', S.problems);
    return saved;
  }
  App.saveProblem = saveProblem;

  async function deleteProblem(id) {
    if (S.online) {
      await api('/api/problems/' + encodeURIComponent(id), { method: 'DELETE' });
    }
    S.problems = S.problems.filter(function (p) { return p.id !== id; });
    if (!S.online) LocalDB.write('problems', S.problems);
  }
  App.deleteProblem = deleteProblem;

  async function saveList(payload, id) {
    if (S.online) {
      const r = id
        ? await api('/api/lists/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify(payload) })
        : await api('/api/lists', { method: 'POST', body: JSON.stringify(payload) });
      const l = r.list || r;
      const idx = S.lists.findIndex(function (x) { return x.id === l.id; });
      if (idx >= 0) S.lists[idx] = l; else S.lists.push(l);
      return l;
    }
    let saved;
    if (id) {
      const idx = S.lists.findIndex(function (x) { return x.id === id; });
      const cur = S.lists[idx] || {};
      saved = Object.assign({}, cur, payload, {
        id: id,
        createdAt: cur.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      S.lists[idx] = saved;
    } else {
      saved = Object.assign({}, payload, {
        id: nextLocalListId(),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      S.lists.push(saved);
    }
    LocalDB.write('lists', S.lists);
    return saved;
  }
  App.saveList = saveList;

  async function deleteList(id) {
    if (S.online) await api('/api/lists/' + encodeURIComponent(id), { method: 'DELETE' });
    S.lists = S.lists.filter(function (l) { return l.id !== id; });
    if (!S.online) LocalDB.write('lists', S.lists);
  }
  App.deleteList = deleteList;

  async function submitCode(payload) {
    if (!S.online) throw new Error('离线单文件版无法判题，请运行 node server.js 后访问 http://localhost:28500');
    return api('/api/submit', { method: 'POST', body: JSON.stringify(payload) });
  }
  App.submitCode = submitCode;

  async function runCode(payload) {
    if (!S.online) throw new Error('离线单文件版无法运行代码，请运行 node server.js');
    return api('/api/run', { method: 'POST', body: JSON.stringify(payload) });
  }
  App.runCode = runCode;

  async function getSubmission(sid) {
    if (S.online) return api('/api/submissions/' + encodeURIComponent(sid));
    const s = S.submissions.find(function (x) { return x.sid === sid; });
    if (!s) throw new Error('提交不存在');
    return s;
  }
  App.getSubmission = getSubmission;

  async function loadDraft(problemId, lang) {
    const key = S.user + '|' + problemId + '|' + lang;
    if (S.online) {
      try {
        const d = await api('/api/drafts?user=' + encodeURIComponent(S.user) +
          '&problemId=' + encodeURIComponent(problemId) + '&lang=' + encodeURIComponent(lang));
        return d && d.code != null ? d : null;
      } catch (e) { return null; }
    }
    const all = LocalDB.read('drafts', {});
    return all[key] || null;
  }
  App.loadDraft = loadDraft;

  async function saveDraft(problemId, lang, code) {
    const key = S.user + '|' + problemId + '|' + lang;
    if (S.online) {
      return api('/api/drafts', { method: 'PUT', body: JSON.stringify({ user: S.user, problemId: problemId, lang: lang, code: code }) });
    }
    const all = LocalDB.read('drafts', {});
    all[key] = { code: code, updatedAt: new Date().toISOString() };
    LocalDB.write('drafts', all);
    return { ok: true };
  }
  App.saveDraft = saveDraft;

  async function saveTemplates(t) {
    if (S.online) {
      await api('/api/templates', { method: 'PUT', body: JSON.stringify(t) });
    }
    S.templates = t;
    if (!S.online) LocalDB.write('templates', t);
  }
  App.saveTemplates = saveTemplates;

  async function fetchExternal(site, query) {
    if (!S.online) throw new Error('离线版无法拉取站外题目');
    return api('/api/external/fetch', { method: 'POST', body: JSON.stringify({ site: site, query: query }) });
  }
  App.fetchExternal = fetchExternal;

  async function previewExternalList(site, query) {
    if (!S.online) throw new Error('离线版无法导入外部题单');
    return api('/api/external/list/preview', { method: 'POST', body: JSON.stringify({ site: site, query: query }) });
  }
  App.previewExternalList = previewExternalList;

  async function importExternalList(site, query) {
    if (!S.online) throw new Error('离线版无法导入外部题单');
    return api('/api/external/list/import', { method: 'POST', body: JSON.stringify({ site: site, query: query }) });
  }
  App.importExternalList = importExternalList;

  async function loadCookies() {
    if (!S.online) { S.cookies = {}; return {}; }
    try { S.cookies = await api('/api/cookies'); } catch (e) { S.cookies = {}; }
    return S.cookies;
  }
  App.loadCookies = loadCookies;

  async function saveCookie(site, cookie) {
    await api('/api/cookies', { method: 'PUT', body: JSON.stringify({ site: site, cookie: cookie }) });
    await loadCookies();
  }
  App.saveCookie = saveCookie;

  async function autoCookie(site) {
    const r = await api('/api/cookies/auto', { method: 'POST', body: JSON.stringify({ site: site }) });
    await loadCookies();
    return r;
  }
  App.autoCookie = autoCookie;

  

  

  async function saveConfig(paths) {
    const r = await api('/api/config', { method: 'PUT', body: JSON.stringify(paths) });
    try { S.env = await api('/api/env'); } catch (e) { if (r && r.env) S.env = r.env; }
    return r;
  }
  App.saveConfig = saveConfig;

  async function loadSandbox(force) {
    if (!S.online) { S.sandbox = null; return null; }
    try { S.sandbox = await api('/api/sandbox' + (force ? '?refresh=1' : '')); } catch (e) { S.sandbox = null; }
    return S.sandbox;
  }
  App.loadSandbox = loadSandbox;

  function standardsFor(lang) {
    const c = S.env && S.env.compilers && S.env.compilers[lang];
    let list = c && Array.isArray(c.standards) ? c.standards : null;
    if (!list || !list.length) list = (STD_FALLBACK[lang] || []).map(function (id) { return { id: id, label: id, ok: true }; });
    return list;
  }
  App.standardsFor = standardsFor;

  function computeProblemMeta(subs) {
    const map = {};
    for (const s of subs) {
      if (!s || !s.problemId) continue;
      let p = map[s.problemId];
      if (!p) p = map[s.problemId] = { langs: {}, latest: null };
      const t = Date.parse(s.createdAt || 0) || 0;
      if (!p.latest || t >= (Date.parse(p.latest.createdAt || 0) || 0)) p.latest = s;
      if (!s.lang) continue;
      let l = p.langs[s.lang];
      if (!l) l = p.langs[s.lang] = { last: '', ac: false, sid: '' };
      if (s.phase !== 'done') l.last = '';
      else if (s.status) l.last = s.status;
      if (s.status === 'ac') l.ac = true;
      l.sid = s.sid;
    }
    return map;
  }
  App.computeProblemMeta = computeProblemMeta;

  function problemsTableHTML(problems, meta, opts) {
    if (!problems.length) return '<div class="empty-state">没有符合条件的题目</div>';
    meta = meta || {};
    opts = opts || {};
    const selectable = !!opts.selectable;
    const displayLangs = (Array.isArray(opts.langs) ? opts.langs : App.LANG_ORDER).filter(function (l) { return !!LANGS[l]; }).slice(0, 34);
    const head = '<div class="table-wrap"><table class="tbl compact sticky-problems' + (selectable ? ' has-select' : '') + '"><thead><tr>' +
      (selectable ? '<th class="select-th stick-col stick-select"><input type="checkbox" id="selectAllProblems" title="全选当前筛选"></th>' : '') +
      '<th class="stick-col stick-pid">编号</th><th class="stick-col stick-title">题目</th>' +
      displayLangs.map(function (l) {
        return '<th class="lang-th" title="' + esc(LANGS[l].name) + '">' + esc(LANGS[l].name) + '</th>';
      }).join('') +
      '<th class="right">运行时间</th><th class="right">内存</th><th class="right">最后提交时间</th><th class="right stick-right">提交代码</th></tr></thead><tbody>';
    const rows = problems.map(function (p) {
      const m = meta[p.id] || { langs: {}, latest: null };
      const latest = m.latest;
      const starText = App.stars(p.difficultyStars);
      const langCells = displayLangs.map(function (l) {
        const info = m.langs[l];
        if (!info) return '<td class="lang-cell"><span class="st st-none">·</span></td>';
        const st = info.ac ? 'ac' : (info.last || '');
        const label = info.ac ? 'AC' : (info.last ? App.stLabel(info.last) : '…');
        const tip = info.ac ? '已通过' : (info.last ? App.stLabel(info.last) : '判题中/未完成');
        return '<td class="lang-cell"><span class="st st-' + (st || 'none') + '" title="' + tip + '">' + label + '</span></td>';
      }).join('');
      const tags = (p.tags || []).concat(p.knowledge || []).slice(0, 4).map(function (t) {
        return '<span class="chip">' + esc(t) + '</span>';
      }).join('');
      const latestDone = latest && (!latest.phase || latest.phase === 'done');
      return '<tr data-id="' + esc(p.id) + '">' +
        (selectable ? '<td class="select-cell stick-col stick-select"><input type="checkbox" class="row-select" value="' + esc(p.id) + '" title="选择此题"></td>' : '') +
        '<td class="stick-col stick-pid nowrap"><span class="pid">' + esc(p.id) + '</span></td>' +
        '<td class="stick-col stick-title"><div><a class="ptitle" href="#/problem/' + esc(p.id) + '">' + esc(p.title) + '</a>' +
          (starText ? ' <span class="stars" title="难度指数 ' + esc(p.difficultyStars) + ' / 5">' + starText + '</span>' : '') + '</div>' +
        '<div class="ptags">' + tags + '<span class="src-sm">' + esc(p.source || '') + '</span></div></td>' +
        langCells +
        '<td class="right small">' + (latestDone ? fmtTime(latest.timeMs) : '—') + '</td>' +
        '<td class="right small">' + (latestDone ? fmtMem(latest.memoryKB) : '—') + '</td>' +
        '<td class="right small nowrap">' + (latest ? fmtDate(latest.createdAt) : '—') + '</td>' +
        '<td class="right small mono stick-right">' + (latest ? '<a href="#/submission/' + esc(latest.sid) + '">' + esc(latest.sid) + '</a>' : '—') + '</td>' +
        '</tr>';
    }).join('');
    return head + rows + '</tbody></table></div>';
  }


  /* ---------------- 分页与分类搜索 ---------------- */
  App.PAGE_SIZES = [10, 20, 50, 100, 200];
  App.pageSlice = function (items, page, pageSize) {
    const total = Array.isArray(items) ? items.length : 0;
    let size = Number(pageSize) || 20;
    if (App.PAGE_SIZES.indexOf(size) < 0) size = 20;
    const pages = Math.max(1, Math.ceil(total / size));
    let current = Math.max(1, Math.min(pages, Number(page) || 1));
    const start = (current - 1) * size;
    return {
      rows: (items || []).slice(start, start + size),
      page: current, pages: pages, pageSize: size, total: total,
      start: total ? start + 1 : 0, end: Math.min(total, start + size)
    };
  };

  App.pagerHTML = function (opt) {
    opt = opt || {};
    const total = Math.max(0, Number(opt.total) || 0);
    let size = Number(opt.pageSize) || 20;
    if (App.PAGE_SIZES.indexOf(size) < 0) size = 20;
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.max(1, Math.min(pages, Number(opt.page) || 1));
    const sizes = App.PAGE_SIZES.map(function (n) {
      return '<option value="' + n + '"' + (n === size ? ' selected' : '') + '>' + n + '</option>';
    }).join('');
    return '<div class="pager">' +
      '<div class="pager-info">共 <b>' + total + '</b> 题 · 第 ' + page + ' / ' + pages + ' 页</div>' +
      '<label class="pager-size-label">每页 <select class="select pager-size">' + sizes + '</select> 条</label>' +
      '<div class="pager-actions">' +
      '<button class="btn small ghost" data-pager="first"' + (page <= 1 ? ' disabled' : '') + '>« 首页</button>' +
      '<button class="btn small ghost" data-pager="prev"' + (page <= 1 ? ' disabled' : '') + '>‹ 上一页</button>' +
      '<span class="pager-page">' + page + ' / ' + pages + '</span>' +
      '<button class="btn small ghost" data-pager="next"' + (page >= pages ? ' disabled' : '') + '>下一页 ›</button>' +
      '<button class="btn small ghost" data-pager="last"' + (page >= pages ? ' disabled' : '') + '>末页 »</button>' +
      '</div>' +
      '<label class="pager-jump-label">跳至 <input class="input pager-jump" type="number" min="1" max="' + pages + '" value="' + page + '"> 页</label>' +
      '<button class="btn small" data-pager="go">跳转</button>' +
      '</div>';
  };

  App.bindPager = function (el, opt) {
    if (!el) return;
    opt = opt || {};
    const total = Math.max(0, Number(opt.total) || 0);
    let size = Number(opt.pageSize) || 20;
    if (App.PAGE_SIZES.indexOf(size) < 0) size = 20;
    const pages = Math.max(1, Math.ceil(total / size));
    const page = Math.max(1, Math.min(pages, Number(opt.page) || 1));
    const onChange = typeof opt.onChange === 'function' ? opt.onChange : function () {};
    const sizeEl = el.querySelector('.pager-size');
    if (sizeEl) sizeEl.addEventListener('change', function () {
      onChange({ page: 1, pageSize: Number(this.value) || 20 });
    });
    const jump = el.querySelector('.pager-jump');
    function goto(n) {
      n = Math.max(1, Math.min(pages, Number(n) || 1));
      if (n !== page || Number(sizeEl && sizeEl.value) !== size) onChange({ page: n, pageSize: Number(sizeEl && sizeEl.value) || size });
    }
    if (jump) jump.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); goto(this.value); }
    });
    // pager 容器在每次 render 时复用，先移除旧监听，避免换页后重复触发。
    if (el.__ojqPagerClick) el.removeEventListener('click', el.__ojqPagerClick);
    el.__ojqPagerClick = function (e) {
      const b = e.target.closest('[data-pager]');
      if (!b || b.disabled) return;
      const act = b.getAttribute('data-pager');
      if (act === 'first') goto(1);
      else if (act === 'prev') goto(page - 1);
      else if (act === 'next') goto(page + 1);
      else if (act === 'last') goto(pages);
      else if (act === 'go') goto(jump && jump.value);
    };
    el.addEventListener('click', el.__ojqPagerClick);
  };

  function searchCategories() {
    return [
      { id: 'source', label: '来源' },
      { id: 'tag', label: '标签' },
      { id: 'knowledge', label: '知识点' },
      { id: 'difficulty', label: '难度' }
    ];
  }

  function categoryValues(problems, cat) {
    const set = {};
    (problems || []).forEach(function (p) {
      if (cat === 'source') set[p.source || '未标明来源'] = true;
      else if (cat === 'tag') (p.tags || []).forEach(function (x) { if (x) set[x] = true; });
      else if (cat === 'knowledge') (p.knowledge || []).forEach(function (x) { if (x) set[x] = true; });
      else if (cat === 'difficulty') set[p.difficulty || '未设置难度'] = true;
    });
    return Object.keys(set).sort();
  }

  function matchesCategory(p, cat, value) {
    if (!cat || !value) return true;
    if (cat === 'source') return (p.source || '未标明来源') === value;
    if (cat === 'tag') return (p.tags || []).indexOf(value) >= 0;
    if (cat === 'knowledge') return (p.knowledge || []).indexOf(value) >= 0;
    if (cat === 'difficulty') return (p.difficulty || '未设置难度') === value;
    return true;
  }

  function groupProblems(problems, cat) {
    const groups = [];
    const index = {};
    problems.forEach(function (p) {
      let key;
      if (cat === 'tag') key = (p.tags || [])[0] || '无标签';
      else if (cat === 'knowledge') key = (p.knowledge || [])[0] || '无知识点';
      else if (cat === 'difficulty') key = p.difficulty || '未设置难度';
      else key = p.source || '未标明来源';
      if (!index[key]) { index[key] = { name: key, items: [] }; groups.push(index[key]); }
      index[key].items.push(p);
    });
    return groups;
  }

  App.openProblemSearch = function (opts) {
    opts = opts || {};
    const problems = Array.isArray(opts.problems) ? opts.problems : (S.problems || []);
    const cats = searchCategories();
    const body = '<div class="problem-search-panel">' +
      '<div class="form-grid">' +
      '<div class="field"><label>关键词</label><input id="psKw" class="input" placeholder="题号 / 标题 / 来源 / 标签 / 知识点"></div>' +
      '<div class="field"><label>分类</label><select id="psCat" class="select"><option value="">全部分类</option>' +
      cats.map(function (c) { return '<option value="' + c.id + '">' + c.label + '</option>'; }).join('') +
      '</select></div>' +
      '<div class="field"><label>分类值</label><select id="psVal" class="select" disabled><option value="">全部</option></select></div>' +
      '</div>' +
      '<div class="muted small" id="psCount"></div>' +
      '<div id="psResults" class="search-results"></div></div>';
    const modal = App.modal({
      title: opts.title || '分类搜索题目',
      wide: true,
      body: body,
      onMount: function (root, close) {
        const kw = root.querySelector('#psKw');
        const cat = root.querySelector('#psCat');
        const val = root.querySelector('#psVal');
        const count = root.querySelector('#psCount');
        const results = root.querySelector('#psResults');
        function renderValues() {
          const c = cat.value;
          const values = categoryValues(problems, c);
          val.innerHTML = '<option value="">全部</option>' + values.map(function (x) {
            return '<option value="' + esc(x) + '">' + esc(x) + '</option>';
          }).join('');
          val.disabled = !c || !values.length;
          if (!values.length) val.value = '';
        }
        function render() {
          const q = String(kw.value || '').trim().toLowerCase();
          const c = cat.value;
          const v = val.value;
          const filter = problems.filter(function (p) {
            if (q) {
              const hay = [p.id, p.title, p.source, p.difficulty, (p.tags || []).join(' '), (p.knowledge || []).join(' ')].join(' ').toLowerCase();
              if (hay.indexOf(q) < 0) return false;
            }
            return matchesCategory(p, c, v);
          });
          count.textContent = '找到 ' + filter.length + ' 题' + (filter.length > 300 ? '，仅显示前 300 题，请缩小关键词' : '');
          const shown = filter.slice(0, 300);
          if (!shown.length) {
            results.innerHTML = '<div class="empty-state">没有匹配的题目</div>';
            return;
          }
          const groups = groupProblems(shown, c);
          results.innerHTML = groups.map(function (g) {
            return '<div class="search-group"><div class="search-group-title">' + esc(g.name) +
              ' <span class="muted small">' + g.items.length + ' 题</span></div>' +
              g.items.map(function (p) {
                return '<button type="button" class="search-result" data-problem-id="' + esc(p.id) + '">' +
                  '<span class="search-result-id mono">' + esc(p.id) + '</span>' +
                  '<span class="search-result-title">' + esc(p.title) + '</span>' +
                  '<span class="search-result-meta">' + esc(p.source || '') +
                  ((p.tags || []).length ? ' · ' + esc((p.tags || []).slice(0, 3).join(' / ')) : '') + '</span>' +
                  '</button>';
              }).join('') + '</div>';
          }).join('');
        }
        cat.addEventListener('change', function () { renderValues(); render(); });
        val.addEventListener('change', render);
        kw.addEventListener('input', App.debounce(render, 100));
        results.addEventListener('click', function (e) {
          const b = e.target.closest('[data-problem-id]');
          if (!b) return;
          close();
          const id = b.getAttribute('data-problem-id');
          const suffix = opts.listId ? '?list=' + encodeURIComponent(opts.listId) : '';
          location.hash = '#/problem/' + encodeURIComponent(id) + suffix;
        });
        renderValues();
        render();
        setTimeout(function () { if (kw) kw.focus(); }, 20);
      }
    });
    return modal;
  };

  App.bindProblemSearchLauncher = function (id, opts) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', function () { App.openProblemSearch(opts || {}); });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        App.openProblemSearch(opts || {});
      }
    });
  };

  function currentSearchTarget() {
    const route = (S.route && S.route.parts) || ['problems'];
    if (route[0] === 'problems') return { problems: S.problems || [], title: '分类搜索题目' };
    if (route[0] === 'list') {
      const list = (S.lists || []).find(function (l) { return l.id === route[1]; });
      if (list) {
        const ps = (list.problemIds || []).map(function (id) { return (S.problems || []).find(function (p) { return p.id === id; }); }).filter(Boolean);
        return { problems: ps, listId: list.id, title: '分类搜索：' + list.name };
      }
    }
    return null;
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (document.querySelector('.modal-mask')) return;
    const target = currentSearchTarget();
    if (!target) return;
    e.preventDefault();
    App.openProblemSearch(target);
  });

  App.problemsTableHTML = problemsTableHTML;

  function bindProblemsTable(root, suffix) {
    App.$$('tbody tr[data-id]', root).forEach(function (tr) {
      tr.addEventListener('click', function (e) {
        if (e.target.closest('a,button,input,select')) return;
        location.hash = '#/problem/' + tr.getAttribute('data-id') + (suffix ? '?' + suffix : '');
      });
    });
  }
  App.bindProblemsTable = bindProblemsTable;

  function startCountdown(el, targetMs, prefix) {
    if (!el) return;
    function tick() {
      if (!el.isConnected) return;
      const d = targetMs - Date.now();
      if (d <= 0) { el.textContent = '已结束'; return; }
      el.textContent = (prefix || '剩余 ') + fmtClock(Math.floor(d / 1000));
    }
    tick();
    const t = setInterval(tick, 1000);
    S.timers.push(function () { clearInterval(t); });
  }
  App.startCountdown = startCountdown;

  function applyUiPrefs() {
    const root = document.documentElement;
    const font = App.codeFontOption(S.editorFontFamily);
    root.style.setProperty('--code-font', font.code);
    root.style.setProperty('--global-code-font', font.global);
    root.dataset.uiMaterial = S.uiMaterial;
    root.style.setProperty('--surface-percent', S.uiOpacity + '%');
    root.style.setProperty('--sample-percent', S.sampleOpacity + '%');
    if (S.headingColor) root.style.setProperty('--page-title-color', S.headingColor);
    else root.style.removeProperty('--page-title-color');
    if (S.descColor) root.style.setProperty('--page-desc-color', S.descColor);
    else root.style.removeProperty('--page-desc-color');
    if (S.navColor) root.style.setProperty('--nav-color', S.navColor);
    else root.style.removeProperty('--nav-color');
    if (S.navBorderColor) root.style.setProperty('--nav-border', S.navBorderColor);
    else root.style.removeProperty('--nav-border');
    const hasWallpaper = !!(S.wallpaper && /^data:image\//.test(S.wallpaper));
    if (hasWallpaper) {
      root.style.setProperty('--wallpaper', 'url(' + JSON.stringify(S.wallpaper) + ')');
    } else {
      root.style.removeProperty('--wallpaper');
    }
    root.classList.toggle('has-wallpaper', hasWallpaper);
    if (document.body) document.body.classList.toggle('has-wallpaper', hasWallpaper);
  }
  App.applyUiPrefs = applyUiPrefs;

  function applyTheme() {
    const pref = ['system', 'dark', 'light'].indexOf(S.theme) >= 0 ? S.theme : 'system';
    const systemDark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const t = pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;
    document.documentElement.dataset.theme = t;
    const btn = document.getElementById('themeBtn');
    if (btn) {
      btn.textContent = pref === 'system' ? '跟随系统' : (t === 'dark' ? '深色' : '浅色');
      btn.title = '主题：' + (pref === 'system' ? '跟随系统' : (t === 'dark' ? '深色' : '浅色')) + '（点击切换）';
    }
  }
  App.applyTheme = applyTheme;

  function syncAuthChrome() {
    const guest = App.isGuest();
    App.$$('#nav a[data-route]').forEach(function (a) {
      const route = a.getAttribute('data-route');
      a.hidden = guest && route !== 'problems' && route !== 'lists' && route !== 'about';
    });
    const notify = document.querySelector('.notify-wrap');
    if (notify) notify.hidden = guest;
    updateUserChip();
  }

  function updateUserChip() {
    const chip = document.getElementById('userChip');
    if (chip) chip.textContent = App.isGuest() ? '登录' : S.user;
  }
  App.updateUserChip = updateUserChip;
  App.syncAuthChrome = syncAuthChrome;

  function setApp(html) {
    document.getElementById('app').innerHTML = html;
  }
  App.setApp = setApp;

  function setDocumentTitle(label) {
    document.title = label ? label + ' | OJqACM' : 'OJqACM';
  }
  App.setDocumentTitle = setDocumentTitle;

  function parseHash() {
    const raw = location.hash || '#/problems';
    const qi = raw.indexOf('?');
    const path = qi >= 0 ? raw.slice(0, qi) : raw;
    const qs = qi >= 0 ? raw.slice(qi + 1) : '';
    const parts = path.replace(/^#\/?/, '').split('/').filter(Boolean);
    const query = {};
    qs.split('&').forEach(function (kv) {
      if (!kv) return;
      const eq = kv.indexOf('=');
      const k = eq >= 0 ? kv.slice(0, eq) : kv;
      const v = eq >= 0 ? kv.slice(eq + 1) : '';
      try { query[decodeURIComponent(k)] = decodeURIComponent(v); } catch (e) { /* ignore */ }
    });
    return { parts: parts, query: query };
  }

  function updateNav(parts) {
    const map = {
      problems: 'problems', problem: 'problems', 'new-problem': 'problems',
      submissions: 'submissions', submission: 'submissions',
      lists: 'lists', list: 'lists', stats: 'stats', settings: 'settings', about: 'about'
    };
    const active = map[parts[0] || 'problems'] || 'problems';
    App.$$('#nav a[data-route]').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-route') === active);
    });
  }

  function closeModals() {
    const root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
  }

  async function onRoute() {
    closeModals();
    clearTimers();
    S.activeExamListId = '';
    const r = parseHash();
    S.route = r;
    updateNav(r.parts);
    const name = r.parts[0] || 'problems';
    const routeTitles = {
      problems: '题库', submissions: '提交记录', lists: '题单 / 考试',
      stats: '统计', settings: '设置', about: '关于', 'new-problem': '添加题目',
      problem: '题目', list: '题单 / 考试', submission: '提交详情'
    };
    setDocumentTitle(routeTitles[name] || '题库');
    const guestRead = name === 'problems' || name === 'lists' || name === 'about' ||
      (name === 'problem' && r.parts[2] !== 'edit') ||
      (name === 'list' && r.parts[2] !== 'edit');
    if (App.isGuest() && !guestRead) {
      showLogin('登录后使用该功能');
      return;
    }
    const view = VIEWS[name] || VIEWS.problems;
    try {
      await view(r.parts, r.query);
    } catch (e) {
      console.error(e);
      setApp('<div class="empty-state">页面加载失败：' + esc(e.message) + '</div>');
    }
    window.scrollTo(0, 0);
  }
  App.onRoute = onRoute;

  App.route = function (name, fn) { VIEWS[name] = fn; };
  App.navigate = function (hash) { location.hash = hash; };

  /* ---------------- 账户：登录 / 切换 / 修改密码 ---------------- */
  function setGate(on) {
    S.authGate = !!on;
    const nav = document.getElementById('nav');
    const notify = document.querySelector('.notify-wrap');
    const chip = document.getElementById('userChip');
    if (nav) nav.style.display = on ? 'none' : '';
    if (notify) notify.style.display = on ? 'none' : '';
    if (chip) chip.style.display = on ? 'none' : '';
  }

  function applySession(user, accounts) {
    S.auth = { user: user || null, accounts: accounts || S.auth.accounts || [] };
    if (user) {
      S.user = user.name;
      storageSet('ojq.user', user.name);
    }
    syncAuthChrome();
  }
  App.applySession = applySession;

  function authErrorMessage(e) {
    return (e && e.message) || '操作失败';
  }

  /** 未登录或会话失效时的整页登录界面（离线单文件版不会进入这里）。 */
  function showLogin(notice) {
    setGate(true);
    clearTimers();
    if (notifyState.timer) { clearInterval(notifyState.timer); notifyState.timer = null; }
    notifyState.items = [];
    notifyState.unread = 0;
    const accounts = (S.auth.accounts || []).map(function (a) { return a.name; });
    setApp(
      '<div class="auth-gate"><div class="auth-card">' +
      '<div class="auth-brand">OJ<span>q</span>ACM</div>' +
      '<div class="auth-sub">本地 Online Judge · 请登录后使用</div>' +
      (notice ? '<div class="notice-box">' + esc(notice) + '</div>' : '') +
      '<div class="field"><label>用户名</label><input id="loginName" class="input" maxlength="32" autocomplete="username" ' +
      (accounts.length ? 'list="loginAccounts"' : '') + ' placeholder="user"></div>' +
      (accounts.length ? '<datalist id="loginAccounts">' + accounts.map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('') + '</datalist>' : '') +
      '<div class="field"><label>密码</label><input id="loginPass" class="input" type="password" maxlength="64" autocomplete="current-password" placeholder="密码"></div>' +
      '<div id="loginErr" class="auth-err" hidden></div>' +
      '<div class="actions-row" style="margin-top:14px;"><button class="btn primary" id="loginBtn" style="flex:1 1 auto;">登录</button></div>' +
      '<div class="auth-foot"><span class="muted small">初始账号 <span class="mono">user</span>，密码 <span class="mono">user</span></span>' +
      '<button class="btn small ghost" id="regToggle">注册新账号</button></div>' +
      '<div id="regBox" class="auth-reg" hidden>' +
      '<div class="field"><label>新用户名</label><input id="regName" class="input" maxlength="32" autocomplete="off" placeholder="1~32 位字母、数字、汉字"></div>' +
      '<div class="field"><label>新密码</label><input id="regPass" class="input" type="password" maxlength="64" autocomplete="new-password"></div>' +
      '<div class="actions-row"><button class="btn small primary" id="regBtn">创建并登录</button></div>' +
      '<div class="muted small">自助注册的账号为普通用户；管理员可清空全部做题记录。</div>' +
      '</div></div></div>'
    );
    const nameEl = App.$('#loginName');
    const passEl = App.$('#loginPass');
    const errEl = App.$('#loginErr');
    function showErr(msg) {
      if (!errEl) return;
      errEl.textContent = msg;
      errEl.hidden = false;
    }
    async function submitLogin() {
      const name = (nameEl.value || '').trim();
      const pass = passEl.value || '';
      if (!name || !pass) { showErr('请输入用户名和密码'); return; }
      const btn = App.$('#loginBtn');
      btn.disabled = true;
      try {
        const r = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ name: name, password: pass }) });
        applySession(r.user, r.accounts || []);
        if (await loadServerData()) finishBoot();
      } catch (e) {
        showErr(authErrorMessage(e));
        btn.disabled = false;
      }
    }
    if (nameEl) nameEl.focus();
    App.$('#loginBtn').addEventListener('click', submitLogin);
    [nameEl, passEl].forEach(function (el) {
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submitLogin(); } });
    });
    App.$('#regToggle').addEventListener('click', function () {
      const box = App.$('#regBox');
      box.hidden = !box.hidden;
      this.textContent = box.hidden ? '注册新账号' : '收起注册';
      if (!box.hidden) App.$('#regName').focus();
    });
    App.$('#regBtn').addEventListener('click', async function () {
      const name = (App.$('#regName').value || '').trim();
      const pass = App.$('#regPass').value || '';
      if (!name || !pass) { showErr('请输入新用户名和新密码'); return; }
      this.disabled = true;
      try {
        await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ name: name, password: pass }) });
        const r = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ name: name, password: pass }) });
        applySession(r.user, r.accounts || []);
        if (await loadServerData()) finishBoot();
      } catch (e) {
        showErr(authErrorMessage(e));
        this.disabled = false;
      }
    });
  }
  App.showLogin = showLogin;

  /** 会话在操作途中失效：回到登录页并说明原因（只触发一次）。 */
  App.onAuthLost = function (msg) {
    if (!S.online || S.authGate) return;
    if (App.isGuest()) { showLogin(msg || '请登录后继续'); return; }
    S.auth = { user: null, accounts: S.auth.accounts || [] };
    showLogin(msg || '登录状态已失效，请重新登录');
  };

  function doLogout() {
    api('/api/auth/logout', { method: 'POST', body: '{}' }).catch(function () { /* 即使失败也回到登录页 */ });
    S.auth = { user: null, accounts: [] };
    S.user = 'player';
    S.submissions = [];
    S.templates = {};
    setGate(true);
    showLogin('已退出登录');
  }

  function openChangePasswordModal() {
    openModal({
      title: '修改密码',
      body: '<div class="field"><label>原密码</label><input id="pwOld" class="input" type="password" maxlength="64" autocomplete="current-password"></div>' +
        '<div class="field"><label>新密码</label><input id="pwNew" class="input" type="password" maxlength="64" autocomplete="new-password"></div>' +
        '<div class="field"><label>确认新密码</label><input id="pwNew2" class="input" type="password" maxlength="64" autocomplete="new-password"></div>' +
        '<div class="muted small">修改后其他浏览器/设备上的旧会话会失效，当前会话保持登录。</div>',
      footer: [
        { text: '取消', onClick: function (close) { close(); } },
        {
          text: '保存', cls: 'primary', onClick: async function (close) {
            const oldP = App.$('#pwOld').value;
            const newP = App.$('#pwNew').value;
            const again = App.$('#pwNew2').value;
            if (!oldP) { toast('请输入原密码', 'err'); return; }
            if (!newP) { toast('请输入新密码', 'err'); return; }
            if (newP !== again) { toast('两次输入的新密码不一致', 'err'); return; }
            try {
              await api('/api/auth/password', { method: 'POST', body: JSON.stringify({ oldPassword: oldP, newPassword: newP }) });
              close();
              toast('密码已修改', 'ok');
            } catch (e) {
              toast('修改失败：' + authErrorMessage(e), 'err');
            }
          }
        }
      ],
      onMount: function () { const el = App.$('#pwOld'); if (el) el.focus(); }
    });
  }

  /** 切换账户：用另一个账号的用户名/密码登录，成功后整页重载以清空旧状态。 */
  function openSwitchModal(presetName) {
    const accounts = (S.auth.accounts || []).map(function (a) { return a.name; });
    openModal({
      title: '切换账户',
      body: '<div class="field"><label>用户名</label><input id="swName" class="input" maxlength="32" autocomplete="username" value="' + esc(presetName || '') + '" ' +
        (accounts.length ? 'list="swAccounts"' : '') + '></div>' +
        (accounts.length ? '<datalist id="swAccounts">' + accounts.map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('') + '</datalist>' : '') +
        '<div class="field"><label>密码</label><input id="swPass" class="input" type="password" maxlength="64" autocomplete="current-password"></div>' +
        '<div class="muted small">切换后原账号保持登录状态（Cookie 会被新账号覆盖），需要时可直接再切回。</div>',
      footer: [
        { text: '取消', onClick: function (close) { close(); } },
        {
          text: '登录', cls: 'primary', onClick: async function (close) {
            const name = (App.$('#swName').value || '').trim();
            const pass = App.$('#swPass').value || '';
            if (!name || !pass) { toast('请输入用户名和密码', 'err'); return; }
            try {
              const r = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ name: name, password: pass }) });
              close();
              applySession(r.user, r.accounts || []);
              location.reload();
            } catch (e) {
              toast('切换失败：' + authErrorMessage(e), 'err');
            }
          }
        }
      ],
      onMount: function () {
        const el = App.$('#swName');
        if (el) { el.focus(); el.select(); }
      }
    });
  }

  function openAccountModal() {
    if (!S.online) { toast('离线单文件版没有账号系统，所有编辑都在本机浏览器中进行', 'err'); return; }
    if (!S.auth.user) { showLogin(); return; }
    const u = S.auth.user;
    const accounts = (S.auth.accounts || []).map(function (a) { return a.name; }).filter(function (n) { return n !== u.name; });
    openModal({
      title: '账户',
      body: '<div class="account-line"><b class="mono">' + esc(u.name) + '</b>' +
        (u.role === 'admin' ? '<span class="badge exam">管理员</span>' : '<span class="badge free">普通用户</span>') + '</div>' +
        '<div class="muted small" style="margin-top:4px;">提交、草稿、通知与考试成绩按账号归属（提交记录页可切换查看其他账号）；题库、题单与代码模板全站共享。</div>' +
        (accounts.length ? '<div class="field" style="margin-top:12px;"><label>本机已有账号</label><div class="actions-row">' +
          accounts.map(function (n) { return '<button class="btn small" data-switch="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') + '</div></div>' : '') +
        '<div class="actions-row" style="margin-top:14px;">' +
        '<button class="btn primary" id="switchAccountBtn">切换账户</button>' +
        '<button class="btn" id="changePassBtn">修改密码</button>' +
        '<button class="btn danger" id="logoutBtn">退出登录</button></div>',
      footer: [{ text: '关闭', onClick: function (close) { close(); } }],
      onMount: function (body) {
        App.$('#switchAccountBtn').addEventListener('click', function () { openSwitchModal(); });
        App.$('#changePassBtn').addEventListener('click', function () { openChangePasswordModal(); });
        App.$('#logoutBtn').addEventListener('click', function () { doLogout(); });
        App.$$('[data-switch]', body).forEach(function (btn) {
          btn.addEventListener('click', function () { openSwitchModal(btn.getAttribute('data-switch')); });
        });
      }
    });
  }
  App.openAccountModal = openAccountModal;
  App.openSwitchModal = openSwitchModal;
  App.openChangePasswordModal = openChangePasswordModal;
  App.doLogout = doLogout;

  function bindChrome() {
    const themeBtn = document.getElementById('themeBtn');
    if (themeBtn) {
      themeBtn.addEventListener('click', function () {
        const order = ['system', 'dark', 'light'];
        const cur = order.indexOf(S.theme) >= 0 ? S.theme : 'system';
        S.theme = order[(order.indexOf(cur) + 1) % order.length];
        storageSet('ojq.theme', S.theme);
        applyTheme();
      });
    }
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const onSystemTheme = function () {
        if (S.theme === 'system') applyTheme();
      };
      if (mq.addEventListener) mq.addEventListener('change', onSystemTheme);
      else if (mq.addListener) mq.addListener(onSystemTheme);
    }
    const chip = document.getElementById('userChip');
    if (chip) chip.addEventListener('click', openAccountModal);
    document.addEventListener('click', async function (e) {
      const btn = e.target.closest('[data-copy]');
      if (!btn) return;
      const text = btn.getAttribute('data-copy') || '';
      try {
        await navigator.clipboard.writeText(text);
        toast('已复制到剪贴板', 'ok');
      } catch (err) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); toast('已复制到剪贴板', 'ok'); }
        catch (e2) { toast('复制失败，请手动选择复制', 'err'); }
        ta.remove();
      }
    });
  }

  function bindGlobalKeys() {
    document.addEventListener('keydown', function (e) {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      if (e.key === 'Enter') {
        const b = document.querySelector('[data-submit-btn]');
        if (b && !b.disabled) { e.preventDefault(); b.click(); }
      } else if (e.key === 's' || e.key === 'S') {
        const b = document.querySelector('[data-draft-btn]');
        if (b) { e.preventDefault(); b.click(); }
      }
    });
  }

  /* ---------------- 通知中心 ---------------- */
  const notifyState = { items: [], unread: 0, timer: null, open: false };

  function renderNotifyBadge() {
    const badge = document.getElementById('notifyBadge');
    if (!badge) return;
    const n = notifyState.unread;
    badge.hidden = !n;
    badge.textContent = n > 99 ? '99+' : String(n);
  }

  function renderNotifyPanel() {
    const panel = document.getElementById('notifyPanel');
    if (!panel) return;
    const items = notifyState.items || [];
    panel.innerHTML =
      '<div class="notify-head"><b>通知</b><span class="spacer"></span>' +
      '<button class="btn small ghost" id="notifyReadAll">全部已读</button></div>' +
      (items.length ? items.map(function (it) {
        return '<div class="notify-item' + (it.unread ? ' unread' : '') + '" data-link="' + esc(it.link || '') + '" data-id="' + esc(it.id) + '">' +
          '<div class="t">' + (it.announcement ? '[公告] ' : '') + esc(it.title) + '</div>' +
          (it.body ? '<div class="b">' + esc(it.body) + '</div>' : '') +
          '<div class="d">' + App.fmtDate(it.createdAt) + '</div></div>';
      }).join('') : '<div class="muted small" style="padding:8px;">暂无通知</div>');
    panel.querySelectorAll('.notify-item').forEach(function (el) {
      el.addEventListener('click', function () {
        const id = el.getAttribute('data-id');
        const link = el.getAttribute('data-link');
        markNotifyRead([id]).then(function () {
          if (link) { toggleNotifyPanel(false); location.hash = link; }
        });
      });
    });
    const all = panel.querySelector('#notifyReadAll');
    if (all) all.addEventListener('click', async function () {
      await markNotifyRead([]);
      App.toast('已全部标记为已读', 'ok');
    });
  }

  async function markNotifyRead(ids) {
    if (!S.online) return;
    try {
      const r = await api('/api/notifications/read', { method: 'POST', body: JSON.stringify({ user: S.user, ids: ids }) });
      notifyState.items = r.items || [];
      notifyState.unread = r.unread || 0;
      renderNotifyBadge();
      if (notifyState.open) renderNotifyPanel();
    } catch (e) { /* 通知失败不打断操作 */ }
  }

  async function loadNotifications() {
    if (!S.online) { renderNotifyBadge(); return; }
    try {
      const r = await api('/api/notifications?user=' + encodeURIComponent(S.user) + '&limit=50');
      notifyState.items = r.items || [];
      notifyState.unread = r.unread || 0;
      renderNotifyBadge();
      if (notifyState.open) renderNotifyPanel();
    } catch (e) { /* ignore */ }
  }
  App.loadNotifications = loadNotifications;

  function toggleNotifyPanel(force) {
    const panel = document.getElementById('notifyPanel');
    if (!panel) return;
    const open = typeof force === 'boolean' ? force : panel.hidden;
    panel.hidden = !open;
    notifyState.open = open;
    if (open) { renderNotifyPanel(); loadNotifications(); }
  }

  let notifyBound = false;
  function initNotifications() {
    const btn = document.getElementById('notifyBtn');
    if (btn && !notifyBound) {
      btn.addEventListener('click', function (e) { e.stopPropagation(); toggleNotifyPanel(); });
      document.addEventListener('click', function (e) {
        const wrap = document.querySelector('.notify-wrap');
        if (wrap && !wrap.contains(e.target)) toggleNotifyPanel(false);
      });
      notifyBound = true;
    }
    if (S.online) {
      loadNotifications();
      if (notifyState.timer) clearInterval(notifyState.timer);
      notifyState.timer = setInterval(function () { loadNotifications(); }, 30000);
    } else {
      renderNotifyBadge();
    }
  }

  /* ---------------- 导入导出与重判 ---------------- */
  async function importPack(base64, opts) {
    if (!S.online) throw new Error('离线单文件版不支持导入');
    return api('/api/problems/import', {
      method: 'POST',
      body: JSON.stringify(Object.assign({ data: base64, user: S.user }, opts || {}))
    });
  }
  App.importPack = importPack;

  async function downloadExport(url, body, filename) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    });
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { const j = await r.json(); if (j && j.error) msg = j.error; } catch (e) { /* ignore */ }
      throw new Error(msg);
    }
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || 'ojq-problems.zip';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  App.downloadExport = downloadExport;

  /** 题面包（Markdown 题面 + 样例/测试点文件）导出；ids 为空表示整库。 */
  async function downloadStatements(ids, filename) {
    if (!S.online) throw new Error('离线单文件版不支持导出');
    return downloadExport('/api/problems/statements', { ids: ids || [] }, filename || 'ojq-statements.zip');
  }
  App.downloadStatements = downloadStatements;

  async function rejudgeSubmission(sid) {
    if (!S.online) throw new Error('离线单文件版不支持重判');
    return api('/api/submissions/' + encodeURIComponent(sid) + '/rejudge', { method: 'POST', body: '{}' });
  }
  App.rejudgeSubmission = rejudgeSubmission;

  async function rejudgeBatch(opts) {
    if (!S.online) throw new Error('离线单文件版不支持重判');
    return api('/api/rejudge', { method: 'POST', body: JSON.stringify(Object.assign({ user: S.user }, opts || {})) });
  }
  App.rejudgeBatch = rejudgeBatch;

  /* ---------------- 实时推送（WebSocket） ---------------- */
  let wsClient = null;
  let wsHandlers = [];
  let wsRetry = null;

  function openWS() {
    if (!S.online || !window.WebSocket) return;
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    try {
      wsClient = new WebSocket(proto + location.host);
    } catch (e) {
      wsClient = null;
      return;
    }
    wsClient.onopen = function () {
      wsHandlers.forEach(function (h) {
        try { wsClient.send(JSON.stringify({ type: 'subscribe', listId: h.listId })); } catch (e) { /* ignore */ }
      });
    };
    wsClient.onmessage = function (ev) {
      let msg = null;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || msg.type !== 'update') return;
      wsHandlers.forEach(function (h) {
        if (msg.listId && h.listId && msg.listId !== h.listId) return;
        try { h.handler(msg); } catch (e) { /* ignore */ }
      });
      if (msg.reason === 'judge' && App.refreshSubmissions) {
        try { App.refreshSubmissions(); } catch (e) { /* ignore */ }
      }
    };
    wsClient.onclose = function () {
      wsClient = null;
      if (wsHandlers.length) {
        clearTimeout(wsRetry);
        wsRetry = setTimeout(openWS, 3000);
      }
    };
    wsClient.onerror = function () { try { wsClient.close(); } catch (e) { /* ignore */ } };
  }

  /** 订阅某个题单的实时更新；返回取消订阅函数。 */
  function wsSubscribe(listId, handler) {
    if (!S.online) return function () {};
    if (!wsClient) openWS();
    const item = { listId: listId, handler: handler };
    wsHandlers.push(item);
    if (wsClient && wsClient.readyState === 1) {
      try { wsClient.send(JSON.stringify({ type: 'subscribe', listId: listId })); } catch (e) { /* ignore */ }
    }
    return function () {
      wsHandlers = wsHandlers.filter(function (h) { return h !== item; });
    };
  }
  App.wsSubscribe = wsSubscribe;

  /* ---------------- 澄清 / 虚拟参赛 ---------------- */
  async function getClarifications(listId) {
    if (!S.online) return { items: [] };
    return api('/api/lists/' + encodeURIComponent(listId) + '/clarifications?user=' + encodeURIComponent(S.user));
  }
  async function askClarification(listId, question) {
    return api('/api/lists/' + encodeURIComponent(listId) + '/clarifications', {
      method: 'POST', body: JSON.stringify({ user: S.user, question: question })
    });
  }
  async function answerClarification(id, answer, isPublic) {
    return api('/api/clarifications/answer', {
      method: 'POST', body: JSON.stringify({ id: id, answer: answer, by: S.user, isPublic: !!isPublic })
    });
  }
  async function announceList(listId, title, body) {
    return api('/api/lists/' + encodeURIComponent(listId) + '/announce', {
      method: 'POST', body: JSON.stringify({ title: title, body: body, by: S.user })
    });
  }
  async function startVirtual(listId, minutes) {
    return api('/api/lists/' + encodeURIComponent(listId) + '/virtual', {
      method: 'POST', body: JSON.stringify({ user: S.user, minutes: minutes })
    });
  }
  async function cancelVirtual(listId) {
    return api('/api/lists/' + encodeURIComponent(listId) + '/virtual?user=' + encodeURIComponent(S.user), { method: 'DELETE' });
  }
  App.getClarifications = getClarifications;
  App.askClarification = askClarification;
  App.answerClarification = answerClarification;
  App.announceList = announceList;
  App.startVirtual = startVirtual;
  App.cancelVirtual = cancelVirtual;

  /** 把 File 转成 base64（分块，避免大包卡死）。 */
  function fileToBase64(file) {
    return file.arrayBuffer().then(function (buf) {
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    });
  }
  App.fileToBase64 = fileToBase64;

  let routeBound = false;

  /** 登录成功后拉取服务端数据；会话失效时回到登录页。返回是否成功。 */
  async function loadServerData() {
    try {
      await ensureData(true);
      return true;
    } catch (e) {
      if (e && e.status === 401) { showLogin('登录已过期，请重新登录'); return false; }
      console.error(e);
      toast('加载服务器数据失败：' + e.message, 'err');
      return false;
    }
  }

  /** 数据就绪后绑定路由并进入首屏；重复登录/切换账户时复用。 */
  function finishBoot() {
    setGate(false);
    S.loaded = true;
    syncAuthChrome();
    if (!App.isGuest()) initNotifications();
    if (!routeBound) {
      window.addEventListener('hashchange', onRoute);
      routeBound = true;
    }
    if (!location.hash || location.hash === '#/') location.hash = '#/problems';
    else onRoute();
  }

  async function boot() {
    applyTheme();
    applyUiPrefs();
    updateUserChip();
    bindChrome();
    bindGlobalKeys();

    if (S.offlineBuild) {
      S.online = false;
    } else {
      try {
        const p = await api('/api/ping');
        S.online = !!(p && p.ok);
      } catch (e) {
        S.online = false;
      }
    }
    const badge = document.getElementById('offlineBadge');
    if (!S.online) {
      if (badge) badge.hidden = false;
      loadLocalData();
      S.env = S.env || offlineEnv();
      finishBoot();
      return;
    }
    let me = null;
    try { me = await api('/api/auth/me'); } catch (e) { me = null; }
    if (!me || !me.user) {
      applySession(null, me ? (me.accounts || []) : []);
      if (await loadServerData()) finishBoot();
      else showLogin();
      return;
    }
    applySession(me.user, me.accounts || []);
    if (await loadServerData()) finishBoot();
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
