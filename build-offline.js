// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

const fs = require('fs');
const path = require('path');
const seed = require('./lib/seed');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DIST = path.join(ROOT, 'dist');

const FILES = ['latex.js', 'editor.js', 'app.js', 'views-problems.js', 'views-problem.js', 'views-exam.js', 'views-misc.js'];

function read(name) {
  return fs.readFileSync(path.join(PUBLIC, name), 'utf8');
}

function inlineSafe(text) {
  return text.replace(/<\/script/gi, '<\\/script');
}

let html = read('index.html');
const css = read('style.css');
const favicon = fs.readFileSync(path.join(PUBLIC, 'favicon.ico')).toString('base64');

html = html.replace(/<link rel="stylesheet" href="style\.css">/, '<style>\n' + css + '\n</style>');
html = html.replace(
  /<link rel="icon" type="image\/x-icon" href="favicon\.ico">/,
  '<link rel="icon" type="image/x-icon" href="data:image/x-icon;base64,' + favicon + '">'
);

for (const f of FILES) {
  const re = new RegExp('\\s*<script src="' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"></script>');
  html = html.replace(re, '');
}

// 离线版是公开发行物：只允许内置基础题 A0001–A0022 与算法题 B0001–B0040，
// 以及 S0001/S0002 两个默认题单。外部导入题单属于个人数据，绝不内联。
const publicProblems = seed.SEED_PROBLEMS.filter(function (p) {
  return /^A\d{4}$/.test(p.id) || /^B\d{4}$/.test(p.id);
});
const baseCount = publicProblems.filter(function (p) { return /^A\d{4}$/.test(p.id); }).length;
const algoCount = publicProblems.filter(function (p) { return /^B\d{4}$/.test(p.id); }).length;
if (baseCount !== 22 || algoCount !== 40) {
  throw new Error('公开题库数量异常：基础题 ' + baseCount + ' 道（应为 22），算法题 ' + algoCount + ' 道（应为 40）');
}
const publicLists = seed.SEED_LISTS.filter(function (l) { return l.id === 'S0001' || l.id === 'S0002'; });
if (publicLists.length !== 2) throw new Error('默认公开题单数量异常：应为 S0001、S0002');

const seedScript = '<script>\n' +
  'window.OJ_OFFLINE_BUILD = true;\n' +
  'window.OJ_SEED_PROBLEMS = ' + inlineSafe(JSON.stringify(publicProblems, null, 2)) + ';\n' +
  'window.OJ_SEED_LISTS = ' + inlineSafe(JSON.stringify(publicLists, null, 2)) + ';\n' +
  'window.OJ_SEED_TEMPLATES = ' + inlineSafe(JSON.stringify(seed.DEFAULT_TEMPLATES, null, 2)) + ';\n' +
  '</script>';

const scripts = FILES.map(function (f) {
  return '<script>\n' + inlineSafe(read(f)) + '\n</script>';
}).join('\n');

html = html.replace('</body>', function () { return seedScript + '\n' + scripts + '\n</body>'; });
html = html.replace('<title>OJqACM · 本地 Online Judge</title>', '<title>OJqACM 离线版 · 单文件 Online Judge</title>');

fs.mkdirSync(DIST, { recursive: true });
const out = path.join(DIST, 'OJqACM-offline.html');
fs.writeFileSync(out, html, 'utf8');
const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log('已生成离线单文件：' + out);
console.log('文件大小：' + kb + ' KB');
