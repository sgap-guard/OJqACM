// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 特殊评判（Special Judge，简称 SPJ）。
 *
 * 普通判题的比对是「答案文本 vs 选手输出」，一字不差（宽松模式只容错行末空白）。
 * 但有些题的正确答案不唯一（多解题、构造题），或输出是实数（允许误差），
 * 这时需要一个「校验器」去读入题目输入、标准答案、选手输出，自行判断是否正确。
 * 本模块提供两种校验方式：
 *   - float：内置浮点比较（按 token 比，实数按绝对/相对误差）；
 *   - code ：自定义校验器（C / C++ / Python），退出码 0 表示通过。
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const CHECKER_COMPILE_TIMEOUT = 30000;
const CHECKER_RUN_TIMEOUT = 10000;

function tokensOf(s) {
  return String(s == null ? '' : s).replace(/\r\n?/g, '\n').split(/\s+/).filter(Boolean);
}

function clampEps(v) {
  const n = Number(v);
  if (!isFinite(n) || n < 0) return 1e-6;
  return Math.min(1, Math.max(1e-12, n));
}

/**
 * 浮点比较：逐 token 比较；两边都能解析成有限实数时按 |a-b| <= eps + eps*|b| 判定，
 * 否则按字符串精确比较。返回与普通比对相同的 {status, msg} 结构。
 */
function floatCompare(actual, expected, epsRaw) {
  const eps = clampEps(epsRaw);
  const A = tokensOf(actual);
  const E = tokensOf(expected);
  if (A.length !== E.length) {
    return {
      status: 'wa',
      msg: '输出项数不一致：期望 ' + E.length + ' 项，实际 ' + A.length + ' 项'
    };
  }
  for (let i = 0; i < E.length; i++) {
    const a = A[i];
    const e = E[i];
    if (a === e) continue;
    const na = Number(a);
    const ne = Number(e);
    const bothNumeric = a !== '' && e !== '' && isFinite(na) && isFinite(ne)
      && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(a)
      && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(e);
    if (bothNumeric) {
      const tol = eps + eps * Math.abs(ne);
      if (Math.abs(na - ne) <= tol) continue;
      return {
        status: 'wa',
        msg: '第 ' + (i + 1) + ' 项超出误差：期望 ' + e + '，实际 ' + a +
          '（允许误差 ' + tol.toExponential(2) + '）'
      };
    }
    return {
      status: 'wa',
      msg: '第 ' + (i + 1) + ' 项不一致：期望 "' + clip(e) + '"，实际 "' + clip(a) + '"'
    };
  }
  return { status: 'ac', msg: '' };
}

function clip(s) {
  const t = String(s == null ? '' : s);
  return t.length > 80 ? t.slice(0, 80) + '…' : t;
}

function execCapture(cmd, args, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    let child;
    const out = [];
    const err = [];
    let settled = false;
    try {
      child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env || process.env, windowsHide: true });
    } catch (e) {
      return resolve({ code: -1, stdout: '', stderr: e.message, spawnError: true });
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch (e) { /* ignore */ }
    }, opts.timeout || CHECKER_RUN_TIMEOUT);
    child.stdout.on('data', (d) => { if (out.length < 400) out.push(d); });
    child.stderr.on('data', (d) => { if (err.length < 400) err.push(d); });
    child.on('error', (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code: -1, stdout: '', stderr: e.message, spawnError: true });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        code: code === null ? -1 : code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8')
      });
    });
  });
}

function compilerFor(env, lang) {
  if (!env || !env.compilers) return null;
  const comp = env.compilers;
  if (lang === 'cpp') return comp.cpp && comp.cpp.ok ? comp.cpp : null;
  if (lang === 'c') return comp.c && comp.c.ok ? comp.c : null;
  if (lang === 'python') return comp.python && comp.python.ok ? comp.python : null;
  return null;
}

/**
 * 在本机进程内编译并运行自定义校验器。
 * @param {object} spec  { lang, code }
 * @param {Array}  cases [{ input, answer, output }]
 * @param {string} dir   临时目录
 * @param {object} env   编译器环境（lib/env.js 的探测结果）
 */
async function runCustomLocal(spec, cases, dir, env) {
  const lang = (spec && spec.lang) || 'cpp';
  const code = (spec && spec.code) || '';
  const comp = compilerFor(env, lang);
  if (!comp) {
    return { ok: false, error: '未检测到 ' + lang + ' 编译器，无法运行自定义校验器' };
  }
  fs.mkdirSync(dir, { recursive: true });
  let runCmd;
  let runArgs;
  if (lang === 'python') {
    const src = path.join(dir, 'checker.py');
    fs.writeFileSync(src, code, 'utf8');
    runCmd = comp.path;
    runArgs = ['-X', 'utf8', src];
  } else {
    const ext = lang === 'c' ? 'c' : 'cpp';
    const std = lang === 'c' ? 'gnu17' : 'gnu++17';
    const src = path.join(dir, 'checker.' + ext);
    const exe = path.join(dir, process.platform === 'win32' ? 'checker.exe' : 'checker');
    fs.writeFileSync(src, code, 'utf8');
    const args = ['-std=' + std, '-O2', '-pipe', src, '-o', exe];
    if (lang === 'c') args.push('-lm');
    const c = await execCapture(comp.path, args, { cwd: dir, timeout: CHECKER_COMPILE_TIMEOUT });
    if (c.code !== 0) {
      return { ok: false, error: '校验器编译失败：' + ((c.stderr || c.stdout || '').slice(0, 4000) || '未知错误') };
    }
    runCmd = exe;
    runArgs = [];
  }

  const results = [];
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    const caseDir = path.join(dir, 'spj' + (i + 1));
    fs.mkdirSync(caseDir, { recursive: true });
    const inFile = path.join(caseDir, 'input.txt');
    const ansFile = path.join(caseDir, 'answer.txt');
    const outFile = path.join(caseDir, 'output.txt');
    fs.writeFileSync(inFile, c.input || '', 'utf8');
    fs.writeFileSync(ansFile, c.answer || '', 'utf8');
    fs.writeFileSync(outFile, c.output || '', 'utf8');
    const r = await execCapture(runCmd, runArgs.concat([inFile, ansFile, outFile]), {
      cwd: caseDir,
      timeout: CHECKER_RUN_TIMEOUT,
      env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' }
    });
    if (r.spawnError) {
      results.push({ idx: i + 1, status: 'se', msg: '校验器无法启动：' + clip(r.stderr) });
      continue;
    }
    if (r.code === 0) {
      results.push({ idx: i + 1, status: 'ac', msg: (r.stdout || '').trim().slice(0, 300) });
    } else {
      const reason = ((r.stderr || '') || (r.stdout || '') || ('校验器判定不通过（退出码 ' + r.code + '）')).trim();
      results.push({ idx: i + 1, status: 'wa', msg: reason.slice(0, 500) });
    }
  }
  return { ok: true, cases: results };
}

/** 题目是否启用了特殊评判。 */
function isSpecial(problem) {
  return !!problem && problem.judgeType === 'special';
}

/** 规范化题目的评测配置（供 server 端校验存储）。 */
function normalizeSpecial(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const mode = src.mode === 'code' ? 'code' : 'float';
  const lang = ['c', 'cpp', 'python'].indexOf(src.lang) >= 0 ? src.lang : 'cpp';
  return {
    mode,
    eps: clampEps(src.eps),
    lang,
    code: typeof src.code === 'string' ? src.code.slice(0, 200000) : ''
  };
}

module.exports = {
  isSpecial,
  normalizeSpecial,
  floatCompare,
  runCustomLocal,
  tokensOf,
  clampEps
};