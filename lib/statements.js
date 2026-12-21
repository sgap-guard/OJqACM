// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 题面包（.zip）导出：给「分发 / 存档 / 打印」用，而不是给判题系统回导。
 *
 * 与题目包（lib/transfer.js）的区别：
 *   - 题目包面向“导入另一个 OJ”，是结构化 JSON + 数据文件；
 *   - 题面包面向人阅读/分发，是 Markdown 题面 + 独立样例/测试点文件。
 *
 * 包结构：
 *   README.md                         目录索引（题号、标题、限制、样例数）
 *   problems/<题号>-<标题>/problem.md  完整题面（描述、输入输出、样例、提示、限制）
 *   problems/<题号>-<标题>/samples/1.in, 1.out
 *   problems/<题号>-<标题>/tests/1.in, 1.out
 */

const zip = require('./zip');

const MAX_DIR_NAME = 60;

function safeName(raw, fallback) {
  let s = String(raw == null ? '' : raw)
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  if (s.length > MAX_DIR_NAME) s = s.slice(0, MAX_DIR_NAME).trim();
  return s || fallback;
}

function judgeLabel(p) {
  if (p.judgeType === 'special') {
    if (p.specialJudge && p.specialJudge.mode === 'float') {
      return '特殊评判（浮点误差 eps=' + (p.specialJudge.eps == null ? 1e-6 : p.specialJudge.eps) + '）';
    }
    return '特殊评判（自定义校验器）';
  }
  return p.strictOutput ? '严格比对' : '忽略行末空格 / CRLF';
}

function fenced(text) {
  const body = String(text == null ? '' : text).replace(/\r\n/g, '\n');
  return '```\n' + body + '\n```';
}

function statementMarkdown(p) {
  const out = [];
  out.push('# ' + p.id + ' · ' + (p.title || '(无标题)'));
  out.push('');
  out.push('- 时间限制：' + (p.timeLimit || 0) + ' ms');
  out.push('- 内存限制：' + (p.memoryLimit || 0) + ' MB');
  out.push('- 代码长度上限：' + (p.codeLimitKB || 600) + ' KB');
  out.push('- 栈限制：' + (p.stackLimitKB ? p.stackLimitKB + ' KB' : '不限'));
  out.push('- 评测方式：' + judgeLabel(p));
  if (p.source) out.push('- 来源：' + p.source);
  if (p.difficulty) out.push('- 难度：' + p.difficulty);
  if (Array.isArray(p.tags) && p.tags.length) out.push('- 标签：' + p.tags.join('、'));
  if (Array.isArray(p.knowledge) && p.knowledge.length) out.push('- 知识点：' + p.knowledge.join('、'));
  const points = (Array.isArray(p.tests) ? p.tests : []).reduce((a, t) => a + (typeof t.points === 'number' ? t.points : 0), 0);
  out.push('- 测试点：' + (Array.isArray(p.tests) ? p.tests.length : 0) + ' 组' + (points ? '，合计 ' + points + ' 分' : ''));
  out.push('');

  out.push('## 题目描述');
  out.push('');
  out.push(String(p.description || '（无描述）').trim());
  out.push('');

  if (p.inputFormat) {
    out.push('## 输入格式');
    out.push('');
    out.push(String(p.inputFormat).trim());
    out.push('');
  }
  if (p.outputFormat) {
    out.push('## 输出格式');
    out.push('');
    out.push(String(p.outputFormat).trim());
    out.push('');
  }

  const samples = Array.isArray(p.samples) ? p.samples : [];
  if (samples.length) {
    out.push('## 样例');
    out.push('');
    samples.forEach((s, i) => {
      out.push('### 样例 ' + (i + 1) + ' 输入');
      out.push('');
      out.push(fenced(s && s.input !== undefined ? s.input : ''));
      out.push('');
      out.push('### 样例 ' + (i + 1) + ' 输出');
      out.push('');
      out.push(fenced(s && s.output !== undefined ? s.output : ''));
      out.push('');
    });
  }

  if (p.hint) {
    out.push('## 提示');
    out.push('');
    out.push(String(p.hint).trim());
    out.push('');
  }

  const tests = Array.isArray(p.tests) ? p.tests : [];
  if (tests.length) {
    out.push('## 测试点清单');
    out.push('');
    out.push('| 测试点 | 分值 | 说明 | 输入文件 | 输出文件 |');
    out.push('| --- | --- | --- | --- | --- |');
    tests.forEach((t, i) => {
      out.push('| ' + (i + 1) + ' | ' + (typeof t.points === 'number' ? t.points : '—') + ' | ' +
        String(t.note || '').replace(/\|/g, '\\|') + ' | tests/' + (i + 1) + '.in | tests/' + (i + 1) + '.out |');
    });
    out.push('');
    out.push('> 测试点文件随包提供（tests/ 目录），注意不要与展示样例混用。');
    out.push('');
  }
  return out.join('\n');
}

function indexMarkdown(problems, dirs) {
  const out = [];
  out.push('# 题面包');
  out.push('');
  out.push('- 导出时间：' + new Date().toLocaleString('zh-CN'));
  out.push('- 题目数量：' + problems.length);
  out.push('');
  out.push('## 目录结构');
  out.push('');
  out.push('```');
  out.push('README.md');
  out.push('problems/<题号>-<标题>/problem.md   完整题面（Markdown）');
  out.push('problems/<题号>-<标题>/samples/1.in  展示样例输入（.out 为对应输出）');
  out.push('problems/<题号>-<标题>/tests/1.in    判题测试点（.out 为对应输出）');
  out.push('```');
  out.push('');
  out.push('## 题目清单');
  out.push('');
  out.push('| 题号 | 标题 | 时间 | 内存 | 样例 | 测试点 | 目录 |');
  out.push('| --- | --- | --- | --- | --- | --- | --- |');
  problems.forEach((p, i) => {
    out.push('| ' + p.id + ' | ' + String(p.title || '').replace(/\|/g, '\\|') + ' | ' + (p.timeLimit || 0) + ' ms | ' +
      (p.memoryLimit || 0) + ' MB | ' + (Array.isArray(p.samples) ? p.samples.length : 0) + ' | ' +
      (Array.isArray(p.tests) ? p.tests.length : 0) + ' | problems/' + dirs[i] + '/ |');
  });
  out.push('');
  return out.join('\n');
}

/** 导出若干题目的题面包（含样例与测试点）。 */
function exportStatements(problems) {
  const list = (Array.isArray(problems) ? problems : []).filter(Boolean);
  const files = [];
  const dirs = [];
  list.forEach((p) => {
    const dir = safeName(p.id + '-' + (p.title || ''), p.id || 'problem');
    dirs.push(dir);
    const base = 'problems/' + dir + '/';
    files.push({ name: base + 'problem.md', data: statementMarkdown(p) });
    (Array.isArray(p.samples) ? p.samples : []).forEach((s, i) => {
      const n = i + 1;
      files.push({ name: base + 'samples/' + n + '.in', data: String((s && s.input) || '') });
      files.push({ name: base + 'samples/' + n + '.out', data: String((s && s.output) || '') });
    });
    (Array.isArray(p.tests) ? p.tests : []).forEach((t, i) => {
      const n = i + 1;
      files.push({ name: base + 'tests/' + n + '.in', data: String((t && t.input) || '') });
      files.push({ name: base + 'tests/' + n + '.out', data: String((t && t.output) || '') });
    });
  });
  files.push({ name: 'README.md', data: indexMarkdown(list, dirs) });
  return zip.createZip(files);
}

module.exports = { exportStatements, statementMarkdown };