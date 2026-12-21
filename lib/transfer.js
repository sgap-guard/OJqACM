// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 题目包（.zip）导入导出。
 *
 * 包结构（一个 zip 可包含多个题目，因此天然支持批量）：
 *   manifest.json                      { format, version, exportedAt, problems:[{dir,id,title}] }
 *   <dir>/problem.json                 题面字段 + 特殊评判配置 + samples/tests 的文件引用
 *   <dir>/samples/1.in, 1.out          展示样例
 *   <dir>/tests/1.in, 1.out            测试点
 *
 * 单个题目也使用同样结构（manifest 里只有一项），导入时同时兼容：
 *   - 有 manifest.json 的标准包；
 *   - 没有 manifest、但存在若干 `<dir>/problem.json` 的包；
 *   - 直接把 problem.json 放在压缩包根目录的单题包。
 */

const zip = require('./zip');

const PACK_FORMAT = 'ojq-problem-pack';
const PACK_VERSION = 1;
const MAX_PACK_BYTES = 64 * 1024 * 1024;
const MAX_ENTRY_BYTES = 16 * 1024 * 1024;

function safeDirName(raw, fallback) {
  const base = String(raw || '').replace(/[^A-Za-z0-9_.-]/g, '_').replace(/^[._]+/, '');
  return base || fallback;
}

function normalizeKey(name) {
  return String(name || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function isSafeEntry(name) {
  if (!name || name.length > 400) return false;
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) return false;
  if (name.indexOf('..') >= 0) return false;
  return true;
}

/** 把一个题目展开成包内文件（不含 manifest）。 */
function packProblem(problem, dir) {
  const files = [];
  const base = dir ? dir + '/' : '';
  const meta = { ...problem };
  const samples = Array.isArray(meta.samples) ? meta.samples : [];
  const tests = Array.isArray(meta.tests) ? meta.tests : [];
  delete meta.samples;
  delete meta.tests;
  delete meta.createdAt;
  delete meta.updatedAt;

  const sampleRefs = samples.map((s, i) => {
    const n = i + 1;
    const inName = 'samples/' + n + '.in';
    const outName = 'samples/' + n + '.out';
    files.push({ name: base + inName, data: String((s && s.input) || '') });
    files.push({ name: base + outName, data: String((s && s.output) || '') });
    return { inputFile: inName, outputFile: outName };
  });

  const testRefs = tests.map((t, i) => {
    const n = i + 1;
    const inName = 'tests/' + n + '.in';
    const outName = 'tests/' + n + '.out';
    files.push({ name: base + inName, data: String((t && t.input) || '') });
    files.push({ name: base + outName, data: String((t && t.output) || '') });
    const ref = { inputFile: inName, outputFile: outName };
    if (t && typeof t.points === 'number') ref.points = t.points;
    if (t && typeof t.note === 'string' && t.note) ref.note = t.note;
    return ref;
  });

  meta.format = 'ojq-problem';
  meta.formatVersion = 1;
  meta.samples = sampleRefs;
  meta.tests = testRefs;
  files.push({ name: base + 'problem.json', data: JSON.stringify(meta, null, 2) });
  return files;
}

/** 导出若干题目为一个 zip。 */
function exportPack(problems) {
  const list = Array.isArray(problems) ? problems : [];
  const files = [];
  const manifest = [];
  list.forEach((p, idx) => {
    const dir = safeDirName(p && p.id, 'P' + String(idx + 1).padStart(4, '0'));
    for (const f of packProblem(p, dir)) files.push(f);
    manifest.push({ dir, id: (p && p.id) || '', title: (p && p.title) || '' });
  });
  files.push({
    name: 'manifest.json',
    data: JSON.stringify({
      format: PACK_FORMAT,
      version: PACK_VERSION,
      exportedAt: new Date().toISOString(),
      count: manifest.length,
      problems: manifest
    }, null, 2)
  });
  return zip.createZip(files);
}

function caseFromEntry(raw, dirPrefix, map, withPoints) {
  const item = {};
  const readRef = (ref) => {
    if (typeof ref !== 'string' || !ref) return '';
    const key = normalizeKey(dirPrefix + ref);
    const buf = map.get(key);
    return buf ? buf.toString('utf8') : '';
  };
  const c = raw && typeof raw === 'object' ? raw : {};
  if (typeof c.inputFile === 'string' || typeof c.outputFile === 'string') {
    item.input = readRef(c.inputFile);
    item.output = readRef(c.outputFile);
  } else {
    item.input = typeof c.input === 'string' ? c.input : '';
    item.output = typeof c.output === 'string' ? c.output : '';
  }
  if (withPoints && typeof c.points === 'number' && isFinite(c.points)) item.points = c.points;
  if (typeof c.note === 'string' && c.note) item.note = c.note.slice(0, 500);
  return item;
}

/**
 * 解析题目包。
 * @param {Buffer} buffer
 * @returns {{problems: Array<object>, warnings: string[], count: number}}
 */
function parsePack(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new Error('缺少压缩包内容');
  if (buffer.length > MAX_PACK_BYTES) throw new Error('压缩包超过 ' + (MAX_PACK_BYTES / 1024 / 1024) + ' MB 上限');
  const entries = zip.readZip(buffer);
  const map = new Map();
  const warnings = [];
  for (const e of entries) {
    const name = normalizeKey(e.name);
    if (/\/$/.test(name)) continue;
    if (!isSafeEntry(name)) {
      warnings.push('已跳过不安全的路径：' + e.name);
      continue;
    }
    if (e.data.length > MAX_ENTRY_BYTES) throw new Error('包内文件过大：' + e.name);
    map.set(name, e.data);
  }

  const problemKeys = Array.from(map.keys()).filter((n) => /(^|\/)problem\.json$/i.test(n));
  if (!problemKeys.length) throw new Error('压缩包里没有找到 problem.json，可能不是题目包');

  const problems = [];
  for (const key of problemKeys) {
    const dirPrefix = key.replace(/problem\.json$/i, '');
    let meta;
    try {
      meta = JSON.parse(map.get(key).toString('utf8'));
    } catch (e) {
      warnings.push('problem.json 解析失败（' + key + '）：' + e.message);
      continue;
    }
    if (!meta || typeof meta !== 'object') {
      warnings.push('problem.json 内容无效：' + key);
      continue;
    }
    const item = { ...meta };
    delete item.format;
    delete item.formatVersion;
    const samples = Array.isArray(meta.samples) ? meta.samples : [];
    const tests = Array.isArray(meta.tests) ? meta.tests : [];
    item.samples = samples.slice(0, 100).map((s) => caseFromEntry(s, dirPrefix, map, false));
    item.tests = tests.slice(0, 100).map((t) => caseFromEntry(t, dirPrefix, map, true));
    item.__packDir = dirPrefix;
    problems.push(item);
  }

  if (!problems.length) throw new Error('压缩包里没有可导入的题目');
  return { problems, warnings, count: problems.length };
}

module.exports = { exportPack, parsePack, PACK_FORMAT, PACK_VERSION, MAX_PACK_BYTES };