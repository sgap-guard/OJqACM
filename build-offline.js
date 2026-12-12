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

html = html.replace(/<link rel="stylesheet" href="style\.css">/, '<style>\n' + css + '\n</style>');

for (const f of FILES) {
  const re = new RegExp('\\s*<script src="' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"></script>');
  html = html.replace(re, '');
}

const seedScript = '<script>\n' +
  'window.OJ_OFFLINE_BUILD = true;\n' +
  'window.OJ_SEED_PROBLEMS = ' + inlineSafe(JSON.stringify(seed.SEED_PROBLEMS, null, 2)) + ';\n' +
  'window.OJ_SEED_LISTS = ' + inlineSafe(JSON.stringify(seed.SEED_LISTS, null, 2)) + ';\n' +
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
