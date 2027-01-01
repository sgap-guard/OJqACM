// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const store = require('./store');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36';

const SITE_META = {
  luogu: { name: '洛谷', home: 'https://www.luogu.com.cn/', domains: ['luogu.com.cn'] },
  nowcoder: { name: '牛客', home: 'https://www.nowcoder.com/', domains: ['nowcoder.com'] },
  jisuanke: { name: '计蒜客', home: 'https://www.jisuanke.com/', domains: ['jisuanke.com', 'jisuanke.cn'] },
  vjudge: { name: 'Vjudge', home: 'https://vjudge.net/', domains: ['vjudge.net'] },
  pintia: { name: '拼题A PTA', home: 'https://pintia.cn/', domains: ['pintia.cn'] }
};

function httpGet(url, headers, redirects) {
  redirects = redirects == null ? 5 : redirects;
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('无效的 URL: ' + url)); }
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method: 'GET',
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        ...headers
      },
      timeout: 25000
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url).toString(); }
        catch (e) { return reject(new Error('重定向地址无效')); }
        return httpGet(next, headers, redirects - 1).then(resolve, reject);
      }
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        try {
          const enc = String(res.headers['content-encoding'] || '').toLowerCase();
          if (enc === 'gzip') buf = zlib.gunzipSync(buf);
          else if (enc === 'deflate') buf = zlib.inflateSync(buf);
          else if (enc === 'br') buf = zlib.brotliDecompressSync(buf);
        } catch (e) { /* keep raw */ }
        resolve({ status: res.statusCode, headers: res.headers, body: buf });
      });
    });
    req.on('timeout', () => { req.destroy(new Error('请求超时（25 秒）')); });
    req.on('error', reject);
    req.end();
  });
}

function cookieJarHeader(headers, jar) {
  const base = headers && headers.Cookie ? String(headers.Cookie).replace(/;\s*$/, '') : '';
  const extra = Object.keys(jar || {}).map((k) => k + '=' + jar[k]).join('; ');
  return [base, extra].filter(Boolean).join('; ');
}

function collectSetCookies(jar, setCookie) {
  if (!setCookie) return;
  const list = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const raw of list) {
    const first = String(raw).split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) jar[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
  }
}

/** 跟随重定向并保留 Set-Cookie（洛谷会先下发 C3VK）。 */
async function httpGetJar(url, headers, jar) {
  jar = jar || {};
  let current = url;
  for (let i = 0; i < 8; i++) {
    const merged = { ...headers };
    const cookie = cookieJarHeader(headers, jar);
    if (cookie) merged.Cookie = cookie;
    const res = await httpGet(current, merged, 0);
    collectSetCookies(jar, res.headers && res.headers['set-cookie']);
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
      current = new URL(res.headers.location, current).toString();
      continue;
    }
    return res;
  }
  throw new Error('重定向次数过多');
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)));
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ''));
}

function html2md(html) {
  if (!html) return '';
  let s = String(html);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, '');
  s = s.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (m, c) => '\n```\n' + decodeEntities(c.replace(/<[^>]+>/g, '')) + '\n```\n');
  s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (m, c) => '`' + decodeEntities(c.replace(/<[^>]+>/g, '')) + '`');
  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (m, lv, t) => '\n' + '#'.repeat(Number(lv)) + ' ' + stripTags(t).trim() + '\n');
  s = s.replace(/<li[^>]*>/gi, '\n- ');
  s = s.replace(/<\/(li|ul|ol|p|div|tr|h[1-6])>/gi, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, '$1');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function extractMeta(html, prop) {
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]+content=["\']([\\s\\S]*?)["\']', 'i');
  const m = re.exec(html);
  return m ? decodeEntities(m[1]) : '';
}

function extractTitle(html) {
  return (
    extractMeta(html, 'og:title') ||
    (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] ||
    ''
  ).replace(/\s*[-_|].*$/, '').trim();
}

function parseLuogu(html, id) {
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('未能解析洛谷页面数据（可能触发了风控，请更新 Cookie 后重试）');
  let json;
  try { json = JSON.parse(m[1]); } catch (e) { throw new Error('洛谷页面 JSON 解析失败'); }
  const pp = (json.props && json.props.pageProps) || {};
  const p = pp.problem || (pp.data && pp.data.problem);
  if (!p) throw new Error('洛谷页面中没有找到题目数据（可能需要登录 Cookie）');
  const samples = (p.samples || []).map((s) => {
    if (Array.isArray(s)) return { input: String(s[0] == null ? '' : s[0]), output: String(s[1] == null ? '' : s[1]) };
    return { input: String(s.input || ''), output: String(s.output || '') };
  });
  const descriptionParts = [];
  if (p.background) descriptionParts.push(html2md(p.background));
  if (p.description) descriptionParts.push(html2md(p.description));
  const diffText = p.difficulty === 1 ? '入门' : p.difficulty === 2 ? '普及-' : p.difficulty === 3 ? '普及/提高-' : p.difficulty === 4 ? '普及+/提高' : p.difficulty === 5 ? '提高+/省选-' : p.difficulty === 6 ? '省选/NOI-' : p.difficulty === 7 ? 'NOI/NOI+/CTSC' : '';
  return {
    title: p.title || ('P' + id),
    description: descriptionParts.filter(Boolean).join('\n\n'),
    inputFormat: html2md(p.inputFormat || ''),
    outputFormat: html2md(p.outputFormat || ''),
    hint: html2md(p.hint || ''),
    samples,
    difficulty: diffText,
    source: '洛谷',
    origin: 'luogu',
    externalId: 'P' + id
  };
}

function parseGeneric(html, site) {
  const title = extractTitle(html);
  let content = '';
  const candidates = [
    /<div[^>]*class="[^"]*(?:problem-content|subject-question|question-content|problem-statement|nc-post-content)[^"]*"[^>]*>([\s\S]*?)<\/div>\s*(?:<div|<aside|<\/section)/i,
    /<section[^>]*class="[^"]*(?:problem|subject)[^"]*"[^>]*>([\s\S]*?)<\/section>/i,
    /<article[^>]*>([\s\S]*?)<\/article>/i
  ];
  for (const re of candidates) {
    const m = re.exec(html);
    if (m && stripTags(m[1]).trim().length > 80) { content = m[1]; break; }
  }
  if (!content) {
    const desc = extractMeta(html, 'description') || extractMeta(html, 'og:description');
    if (desc && desc.length > 60) content = '<p>' + desc + '</p>';
  }
  if (!content) {
    throw new Error('未能解析' + SITE_META[site].name + '题目内容（站点反爬、需要登录或页面结构已变化）');
  }
  const samples = [];
  const sampleRe = /<pre[^>]*>([\s\S]*?)<\/pre>/gi;
  let mm;
  while ((mm = sampleRe.exec(content)) && samples.length < 40) {
    const text = decodeEntities(mm[1].replace(/<[^>]+>/g, ''));
    if (text.trim()) samples.push({ input: text.trim(), output: '' });
  }
  return {
    title: title || '站外题目',
    description: html2md(content),
    inputFormat: '',
    outputFormat: '',
    hint: '',
    samples: samples.slice(0, 6),
    source: SITE_META[site].name,
    origin: site,
    externalId: ''
  };
}

function extractPtaContentSamples(content) {
  const inputRe = /```(?:in|input)\s*\n([\s\S]*?)```/gi;
  const outputRe = /```(?:out|output)\s*\n([\s\S]*?)```/gi;
  const inputs = [];
  const outputs = [];
  let m;
  while ((m = inputRe.exec(content))) inputs.push(m[1].replace(/\r\n/g, '\n').replace(/\n$/, ''));
  while ((m = outputRe.exec(content))) outputs.push(m[1].replace(/\r\n/g, '\n').replace(/\n$/, ''));
  const out = [];
  const n = Math.min(inputs.length, outputs.length);
  for (let i = 0; i < n; i++) out.push({ input: inputs[i], output: outputs[i] });
  return out;
}

function cleanPtaDescription(md) {
  let text = String(md || '').replace(/\r\n/g, '\n')
    .replace(/&lt;\/?br\s*\/?&gt;/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/br>/gi, '\n');
  const out = [];
  let skipSample = false;
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (/^#{1,6}\s*(?:输入|输出)?\s*样例(?:\s*\d+)?[：:]?\s*$/i.test(t)) {
      skipSample = true;
      continue;
    }
    if (skipSample) {
      if (/^#{1,6}\s+/.test(t)) skipSample = false;
      else continue;
    }
    out.push(line);
  }
  text = out.join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

function parsePintiaProblem(json, setId, problemId, extra) {
  extra = extra || {};
  const p = json && json.problemSetProblem;
  if (!p) throw new Error('PTA 返回中没有题目数据（可能需要登录 Cookie，或题目已下架）');
  const pc = (p.problemConfig && p.problemConfig.programmingProblemConfig) || {};
  const rawSamples = Array.isArray(pc.exampleTestDatas) ? pc.exampleTestDatas : [];
  // PTA 的 content 有时是出题模板占位，description 才是实际题面；优先取 description。
  const content = String(p.description || p.content || '');
  if (!content.trim()) throw new Error('PTA 题目内容为空（可能需要登录 Cookie，或该题不是编程题）');
  const seen = new Set();
  const samples = [];
  const sampleSource = rawSamples.length ? rawSamples : extractPtaContentSamples(content);
  for (const s of sampleSource) {
    const input = String((s && s.input) == null ? '' : s.input).replace(/\r\n/g, '\n');
    const output = String((s && s.output) == null ? '' : s.output).replace(/\r\n/g, '\n');
    const key = input + '\u0000' + output;
    if (seen.has(key)) continue;
    seen.add(key);
    if (input.trim() || output.trim()) samples.push({ input, output });
  }
  const label = String(extra.label || p.label || '').trim();
  const score = Number(extra.score) || Number(p.score) || 0;
  const tests = score > 0 && samples.length
    ? [{ input: samples[0].input, output: samples[0].output, points: score }]
    : [];
  const memKB = Number(pc.memoryLimit) || 0;
  return {
    title: String(p.title || label || ('PTA ' + problemId)).trim(),
    description: cleanPtaDescription(content) || content,
    inputFormat: '',
    outputFormat: '',
    hint: '',
    samples: samples.slice(0, 40),
    tests: tests,
    difficulty: '',
    source: '拼题A PTA',
    origin: 'pintia',
    externalId: extra.externalId || (label || String(problemId)),
    timeLimit: Math.max(100, Math.min(20000, Math.round(Number(pc.timeLimit) || 1000))),
    memoryLimit: Math.max(16, Math.min(4096, Math.round(memKB ? memKB / 1024 : 256))),
    codeLimitKB: Math.max(1, Math.min(1024, Math.round(Number(pc.codeSizeLimit) || 600))),
    stackLimitKB: Math.max(0, Math.min(65536, Math.round(Number(pc.stackSizeLimit) || 0))),
    ptaSetId: String(setId),
    ptaProblemId: String(problemId),
    ptaScore: score
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 解析 Retry-After，并给 PTA 限流留出比服务端要求略长的等待时间。 */
function retryDelayMs(res, attempt) {
  const raw = res && res.headers && (res.headers['retry-after'] || res.headers['Retry-After']);
  if (raw) {
    const text = String(raw).trim();
    const sec = Number(text);
    if (isFinite(sec) && sec >= 0) return Math.min(20000, Math.max(700, Math.round(sec * 1000) + 300));
    const date = Date.parse(text);
    if (!isNaN(date)) return Math.min(20000, Math.max(700, date - Date.now() + 300));
  }
  // 1s、2s、4s 指数退避，避免连续导入时把 PTA 的短时限流拖成长时间封禁。
  return Math.min(10000, 1000 * Math.pow(2, attempt));
}

async function ptaRequest(url, headers) {
  let res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await httpGet(url, { ...headers, Accept: 'application/json' });
    if (res.status !== 429 && res.status !== 503) break;
    if (attempt >= 3) break;
    await sleep(retryDelayMs(res, attempt));
  }
  // 公开题集不需要 Cookie；保存的旧 Cookie 可能触发 PTA 风控（412）或失效（401/403）。
  if ([401, 403, 412].includes(res.status) && headers.Cookie) {
    const retryHeaders = { ...headers };
    delete retryHeaders.Cookie;
    const retry = await httpGet(url, { ...retryHeaders, Accept: 'application/json' });
    if (retry.status >= 200 && retry.status < 300) res = retry;
  }
  return res;
}

function ptaResponseError(res, what) {
  if (res.status === 401) return new Error('PTA 返回 401：' + what + '需要登录，请在设置中保存有效的 PTA Cookie 后重试');
  if (res.status === 403) return new Error('PTA 返回 403：' + what + '无权限或 Cookie 无效，请更新 PTA Cookie 后重试');
  if (res.status === 412) return new Error('PTA 返回 412：请求被风控拦截；请稍后重试，或在设置中更新 PTA Cookie');
  if (res.status === 429) return new Error('PTA 返回 429：请求过于频繁，已自动重试仍未通过限流；请等待 1~2 分钟后重试，避免连续导入同一题单');
  if (res.status === 503) return new Error('PTA 返回 503：服务暂时不可用，已自动重试；请稍后再试');
  if (res.status === 404 || res.status === 406) return new Error('PTA ' + what + '不存在（HTTP ' + res.status + '）');
  if (res.status < 200 || res.status >= 300) return new Error('PTA 返回 HTTP ' + res.status);
  return null;
}

function parsePtaJson(res, what) {
  let json;
  try { json = JSON.parse(res.body.toString('utf8')); }
  catch (e) { throw new Error('PTA ' + what + '返回内容不是有效 JSON（可能需要登录 Cookie）'); }
  return json;
}

async function fetchPintia(raw, headers) {
  const m = /problem-sets\/(\d+)\/(?:exam-)?problems\/(\d+)/.exec(raw);
  if (!m) {
    if (/problem-sets\/\d+\/exams?\/?/i.test(raw) || /problem-sets\/\d+\/exam\/problems(?:$|[?#])/i.test(raw)) {
      throw new Error('这是 PTA 题单/题目列表页面，请打开具体题目后复制形如 /problem-sets/<题集>/problems/<题目> 的链接');
    }
    throw new Error('请输入完整的 PTA 题目链接，例如 https://pintia.cn/problem-sets/994805046380707840/problems/994805147132084224');
  }
  const setId = m[1];
  const problemId = m[2];
  const api = 'https://pintia.cn/api/problem-sets/' + encodeURIComponent(setId) +
    '/exam-problems/' + encodeURIComponent(problemId);
  const res = await ptaRequest(api, headers);
  const err = ptaResponseError(res, '题目');
  if (err) throw err;
  return parsePintiaProblem(parsePtaJson(res, '题目'), setId, problemId);
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i], i);
    }
  }
  const n = Math.min(Math.max(1, limit), items.length || 1);
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

async function fetchPintiaSet(raw, headers) {
  const m = /problem-sets\/(\d+)/.exec(raw);
  if (!m) throw new Error('请输入完整的 PTA 题单/考试链接，例如 https://pintia.cn/problem-sets/<题集>/exam/overview');
  const setId = m[1];
  const base = 'https://pintia.cn/api/problem-sets/' + encodeURIComponent(setId);
  const examRes = await ptaRequest(base + '/exams', headers);
  const examErr = ptaResponseError(examRes, '题单/考试');
  if (examErr) throw examErr;
  const examJson = parsePtaJson(examRes, '题单/考试');
  const pset = examJson.problemSet;
  if (!pset || !pset.id) throw new Error('PTA 返回中没有题单信息（可能需要登录 Cookie，或题集已下架）');
  const exam = examJson.exam || null;

  await sleep(250);
  const typeRes = await ptaRequest(base + '/exam-problem-types', headers);
  const typeErr = ptaResponseError(typeRes, '题目列表');
  if (typeErr) throw typeErr;
  const typeJson = parsePtaJson(typeRes, '题目列表');
  const labels = (Array.isArray(typeJson.labels) ? typeJson.labels : [])
    .filter((x) => !x.type || x.type === 'PROGRAMMING')
    .slice(0, 200);
  if (!labels.length) throw new Error('PTA 题单没有可导入的编程题（可能需要登录 Cookie，或该题集只有非编程题）');
  const labelMap = typeJson.examLabelByProblemSetProblemId || {};
  // PTA 对短时间大量详情请求会返回 429；题单详情并发降到 2 并留出间隔。
  const problems = await mapLimit(labels, 2, async (label, index) => {
    const pid = String(label.id);
    if (index > 0) await sleep(300);
    const res = await ptaRequest(base + '/exam-problems/' + encodeURIComponent(pid), headers);
    const err = ptaResponseError(res, '题目 ' + (label.title || pid));
    if (err) throw err;
    const detail = parsePtaJson(res, '题目 ' + (label.title || pid));
    return parsePintiaProblem(detail, setId, pid, {
      label: labelMap[pid] || label.label || '',
      score: Number(label.score) || 0,
      externalId: 'PTA:' + setId + ':' + (labelMap[pid] || pid)
    });
  });
  const totalScore = problems.reduce((sum, p) => sum + (Number(p.ptaScore) || 0), 0);
  const isExam = !!(exam && exam.startAt && exam.endAt);
  return {
    site: 'pintia',
    sourceUrl: 'https://pintia.cn/problem-sets/' + setId + '/exam/overview',
    setId: setId,
    title: String(pset.name || ('PTA 题单 ' + setId)).trim(),
    description: String(pset.description || ''),
    mode: isExam ? 'exam' : 'free',
    scoring: isExam && totalScore > 0 ? 'points' : 'acm',
    start: isExam ? exam.startAt : '',
    end: isExam ? exam.endAt : '',
    totalScore: totalScore,
    problemCount: problems.length,
    problems: problems
  };
}

function parseLentillePage(html) {
  const m = /<script id="lentille-context"[^>]*>([\s\S]*?)<\/script>/i.exec(html);
  if (!m) throw new Error('未能解析洛谷页面数据（可能触发风控，请更新 Cookie 后重试）');
  try { return JSON.parse(m[1]); }
  catch (e) { throw new Error('洛谷页面 JSON 解析失败'); }
}

function parseLuoguProblemData(p, extra) {
  extra = extra || {};
  const c = p.contenu || {};
  const parts = [];
  if (c.background) parts.push(html2md(c.background));
  if (c.description) parts.push(html2md(c.description));
  if (!parts.length && p.content) parts.push(String(p.content));
  let description = parts.filter(Boolean).join('\n\n');
  if (c.inputFormat) description += '\n\n### 输入格式\n\n' + html2md(c.inputFormat);
  if (c.outputFormat) description += '\n\n### 输出格式\n\n' + html2md(c.outputFormat);
  const samples = (p.samples || []).map(function (x) {
    return Array.isArray(x) ? { input: String(x[0] == null ? '' : x[0]), output: String(x[1] == null ? '' : x[1]) } : { input: String(x.input || ''), output: String(x.output || '') };
  }).slice(0, 40);
  const score = Number(extra.score) || Number(p.fullScore) || 0;
  const limits = p.limits || {};
  const time = Array.isArray(limits.time) ? limits.time[0] : (Number(limits.time) || 1000);
  const memKB = Array.isArray(limits.memory) ? limits.memory[0] : (Number(limits.memory) || 262144);
  return {
    title: String(p.name || p.pid || extra.title || '洛谷题目').trim(),
    description: description,
    inputFormat: '',
    outputFormat: '',
    hint: '',
    samples: samples,
    tests: score > 0 && samples.length ? [{ input: samples[0].input, output: samples[0].output, points: score }] : [],
    difficulty: '',
    source: '洛谷',
    origin: 'luogu',
    externalId: extra.externalId || String(p.pid || ''),
    officialId: extra.officialId || String(p.pid || ''),
    timeLimit: Math.max(100, Math.min(20000, Math.round(time))),
    memoryLimit: Math.max(16, Math.min(4096, Math.round(memKB / 1024))),
    codeLimitKB: 600,
    stackLimitKB: 0
  };
}

async function fetchLuoguProblem(raw, headers, jar) {
  // 洛谷官方题号不只有 P：还有 B、CF、AT、SP、UVA 等前缀；
  // 既接受完整链接，也接受直接输入官方题号（如 B2001、CF1A）。
  const m = /\/problem\/([A-Za-z0-9_]+)/.exec(raw);
  const bare = String(raw || '').trim();
  const pid = m ? m[1]
    : (/^[A-Za-z][A-Za-z0-9_]*\d[A-Za-z0-9_]*$/.test(bare) ? bare : '');
  if (!pid) throw new Error('请输入洛谷题目链接或官方题号，例如 https://www.luogu.com.cn/problem/Pxxxx 或 Bxxxx');
  const res = await httpGetJar('https://www.luogu.com.cn/problem/' + encodeURIComponent(pid), headers, jar);
  if (res.status === 403) throw new Error('洛谷返回 403：触发风控，请更新洛谷 Cookie 后重试');
  if (res.status === 404) throw new Error('洛谷题目不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('洛谷返回 HTTP ' + res.status);
  const ctx = parseLentillePage(res.body.toString('utf8'));
  const p = ctx.data && ctx.data.problem;
  if (!p) throw new Error('洛谷页面没有题目数据（可能需要登录 Cookie）');
  return parseLuoguProblemData(p, { externalId: pid, officialId: pid });
}

async function fetchLuoguSet(raw, headers) {
  const m = /(training|contest)\/(\d+)/.exec(raw);
  if (!m) throw new Error('请输入洛谷训练题单或比赛链接，例如 https://www.luogu.com.cn/training/xxxxx 或 https://www.luogu.com.cn/contest/xxxxx');
  const kind = m[1];
  const id = m[2];
  const jar = {};
  const pageUrl = 'https://www.luogu.com.cn/' + kind + '/' + id;
  const res = await httpGetJar(pageUrl, headers, jar);
  if (res.status === 403) throw new Error('洛谷返回 403：触发风控，请更新洛谷 Cookie 后重试');
  if (res.status === 404) throw new Error('洛谷题单/比赛不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('洛谷返回 HTTP ' + res.status);
  const ctx = parseLentillePage(res.body.toString('utf8'));
  const data = ctx.data || {};
  let title = '';
  let description = '';
  let items = [];
  let mode = 'free';
  let start = '';
  let end = '';
  if (kind === 'training') {
    const t = data.training || {};
    title = String(t.name || '洛谷题单');
    description = String(t.description || '');
    items = Array.isArray(t.problems) ? t.problems : [];
  } else {
    const c = data.contest || {};
    title = String(c.name || '洛谷比赛');
    description = String(c.description || '');
    mode = 'exam';
    start = c.startTime ? new Date(Number(c.startTime) * 1000).toISOString() : '';
    end = c.endTime ? new Date(Number(c.endTime) * 1000).toISOString() : '';
    items = Array.isArray(c.problems) ? c.problems : [];
    if (!items.length) {
      throw new Error('洛谷比赛页面没有公开题目列表（可能比赛未开始、未登录或主办方未公开题目）；训练题单可直接导入');
    }
  }
  if (!items.length) throw new Error('洛谷题单没有可导入的题目');
  if (items.length > 200) throw new Error('题单超过 200 题，当前版本不支持一次导入');
  const problems = await mapLimit(items.slice(0, 200), 4, async function (item) {
    const pid = String(item.pid || item.problemId || '');
    if (!pid) throw new Error('洛谷题单中有题目缺少题号');
    const pr = await httpGetJar('https://www.luogu.com.cn/problem/' + encodeURIComponent(pid), headers, jar);
    if (pr.status < 200 || pr.status >= 400) throw new Error('洛谷题目 ' + pid + ' 返回 HTTP ' + pr.status);
    const pctx = parseLentillePage(pr.body.toString('utf8'));
    const p = pctx.data && pctx.data.problem;
    if (!p) throw new Error('洛谷题目 ' + pid + ' 缺少题面数据');
    return parseLuoguProblemData(p, {
      score: Number(item.fullScore) || Number(p.fullScore) || 0,
      externalId: 'LUOGU:' + kind + ':' + id + ':' + pid,
      officialId: pid,
      title: item.name
    });
  });
  const totalScore = problems.reduce(function (sum, p) { return sum + (Number(p.tests && p.tests[0] && p.tests[0].points) || 0); }, 0);
  return {
    site: 'luogu',
    sourceUrl: pageUrl,
    setId: id,
    title: title,
    description: description,
    mode: mode,
    scoring: mode === 'exam' && totalScore > 0 ? 'points' : 'acm',
    start: start,
    end: end,
    totalScore: totalScore,
    problemCount: problems.length,
    problems: problems
  };
}

function parseWindowPageInfo(html) {
  const marker = 'window.pageInfo';
  const at = String(html || '').indexOf(marker);
  if (at < 0) return {};
  const begin = html.indexOf('{', at);
  if (begin < 0) return {};
  let depth = 0;
  let inStr = false;
  let quote = '';
  let escaped = false;
  for (let i = begin; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inStr = true; quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(html.slice(begin, i + 1)); } catch (e) { return {}; }
      }
    }
  }
  return {};
}

function parseNowcoderProblem(html, extra) {
  extra = extra || {};
  const q = /<div[^>]*class="[^"]*subject-question[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(html);
  const input = /输入描述:\s*<\/h2>\s*<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(html);
  const output = /输出描述:\s*<\/h2>\s*<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(html);
  let description = q ? html2md(q[1]) : '';
  if (input) description += '\n\n### 输入描述\n\n' + html2md(input[1]);
  if (output) description += '\n\n### 输出描述\n\n' + html2md(output[1]);
  if (!description.trim()) {
    const main = /<div[^>]*style="[^"]*top:-[^"]*"[^>]*>([\s\S]*?)<h5><b>输入描述:/i.exec(html);
    const input2 = /<h5><b>输入描述:<\/b><\/h5>\s*<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(html);
    const output2 = /<h5><b>输出描述:<\/b><\/h5>\s*<pre[^>]*>([\s\S]*?)<\/pre>/i.exec(html);
    if (main && input2) {
      description = html2md(main[1]);
      description += '\n\n### 输入描述\n\n' + html2md(input2[1]);
      if (output2) description += '\n\n### 输出描述\n\n' + html2md(output2[1]);
    }
  }
  if (!description.trim()) throw new Error('未能解析牛客题目内容（可能需要 Cookie 或页面结构变化）');
  const samples = [];
  const inputs = {};
  const outputs = {};
  const re = /<textarea[^>]*data-clipboard-text-id="(input|output)(\d+)"[^>]*>([\s\S]*?)<\/textarea>/gi;
  let m;
  while ((m = re.exec(html))) {
    const text = decodeEntities(m[3].replace(/<[^>]+>/g, ''));
    if (m[1] === 'input') inputs[m[2]] = text;
    else outputs[m[2]] = text;
  }
  Object.keys(inputs).sort(function (a, b) { return Number(a) - Number(b); }).forEach(function (k) {
    if (outputs[k] != null) samples.push({ input: inputs[k], output: outputs[k] });
  });
  if (!samples.length) {
    const ins = [], outs = [];
    const re2 = /<textarea[^>]*data-type="(input|output)"[^>]*>([\s\S]*?)<\/textarea>/gi;
    let m2;
    while ((m2 = re2.exec(html))) {
      const text = decodeEntities(m2[2].replace(/<[^>]+>/g, ''));
      if (m2[1] === 'input') ins.push(text); else outs.push(text);
    }
    for (let i = 0; i < Math.min(ins.length, outs.length); i++) samples.push({ input: ins[i], output: outs[i] });
  }
  const time = /时间限制：C\/C\+\+\/Rust\/Pascal\s*(\d+)\s*秒/i.exec(html);
  const mem = /空间限制：C\/C\+\+\/Rust\/Pascal\s*(\d+)\s*M/i.exec(html);
  const score = Number(extra.score) || 0;
  return {
    title: String(extra.title || extractTitle(html) || '牛客题目').trim(),
    description: description,
    inputFormat: '',
    outputFormat: '',
    hint: '',
    samples: samples.slice(0, 40),
    tests: score > 0 && samples.length ? [{ input: samples[0].input, output: samples[0].output, points: score }] : [],
    difficulty: '',
    source: '牛客',
    origin: 'nowcoder',
    externalId: extra.externalId || '',
    timeLimit: Math.max(100, Math.min(20000, (Number(time && time[1]) || 1) * 1000)),
    memoryLimit: Math.max(16, Math.min(4096, Number(mem && mem[1]) || 256)),
    codeLimitKB: 600,
    stackLimitKB: 0
  };
}

async function fetchNowcoderProblem(problemId, headers) {
  const res = await httpGet('https://ac.nowcoder.com/acm/problem/' + encodeURIComponent(problemId), headers);
  if (res.status === 403) throw new Error('牛客返回 403：Cookie 无效或触发风控');
  if (res.status === 404) throw new Error('牛客题目不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('牛客返回 HTTP ' + res.status);
  return parseNowcoderProblem(res.body.toString('utf8'), { externalId: 'NC' + problemId });
}

async function fetchNowcoderSet(raw, headers) {
  const topic = /(?:[?&]topicId=)(\d+)/i.exec(raw) || /^topicId=(\d+)$/i.exec(raw);
  if (topic) return fetchNowcoderTopicSet(raw, headers);
  const m = /\/acm\/contest\/(\d+)/.exec(raw) || /^contest\/(\d+)$/i.exec(raw);
  if (!m) throw new Error('请输入牛客比赛链接，例如 https://ac.nowcoder.com/acm/contest/xxxxx');
  const contestId = m[1];
  const pageUrl = 'https://ac.nowcoder.com/acm/contest/' + contestId;
  const pageRes = await httpGet(pageUrl, headers);
  if (pageRes.status < 200 || pageRes.status >= 400) throw new Error('牛客比赛返回 HTTP ' + pageRes.status);
  const pageHtml = pageRes.body.toString('utf8');
  const info = parseWindowPageInfo(pageHtml);
  const title = String(info.competitionName_var || info.name || extractTitle(pageHtml) || ('牛客比赛 ' + contestId));
  const start = info.startTime ? new Date(Number(info.startTime)).toISOString() : '';
  const end = info.endTime ? new Date(Number(info.endTime)).toISOString() : '';
  const api = 'https://ac.nowcoder.com/acm/contest/problem-list?id=' + encodeURIComponent(contestId) + '&page=1&pageSize=100';
  const listRes = await httpGet(api, headers);
  if (listRes.status < 200 || listRes.status >= 400) throw new Error('牛客题目列表返回 HTTP ' + listRes.status);
  let listJson;
  try { listJson = JSON.parse(listRes.body.toString('utf8')); }
  catch (e) { throw new Error('牛客题目列表返回非 JSON'); }
  if (listJson.code !== 0) throw new Error('牛客题目列表读取失败：' + (listJson.msg || '未知错误'));
  const items = ((listJson.data && listJson.data.data) || []).slice(0, 200);
  if (!items.length) throw new Error('牛客比赛没有公开题目（可能未报名、未开始或需要登录）');
  const problems = await mapLimit(items, 4, async function (item) {
    const pid = String(item.problemId || '');
    if (!pid) throw new Error('牛客题目列表缺少题目 ID');
    const pr = await httpGet('https://ac.nowcoder.com/acm/problem/' + encodeURIComponent(pid), headers);
    if (pr.status < 200 || pr.status >= 400) throw new Error('牛客题目 ' + pid + ' 返回 HTTP ' + pr.status);
    return parseNowcoderProblem(pr.body.toString('utf8'), {
      title: item.title,
      score: Number(item.score || item.totalScore) || 0,
      externalId: 'NOWCODER:' + contestId + ':' + (item.index || pid)
    });
  });
  const totalScore = problems.reduce(function (sum, p) { return sum + (Number(p.tests && p.tests[0] && p.tests[0].points) || 0); }, 0);
  return {
    site: 'nowcoder',
    sourceUrl: pageUrl,
    setId: contestId,
    title: title,
    description: String(info.description || ''),
    mode: start && end ? 'exam' : 'free',
    scoring: start && end && totalScore > 0 ? 'points' : 'acm',
    start: start,
    end: end,
    totalScore: totalScore,
    problemCount: problems.length,
    problems: problems
  };
}

async function fetchNowcoderTopicSet(raw, headers) {
  const m = /(?:[?&]topicId=)(\d+)/i.exec(raw) || /^topicId=(\d+)$/i.exec(raw);
  if (!m) throw new Error('请输入牛客题库链接，例如 https://www.nowcoder.com/exam/oj?topicId=383');
  const topicId = m[1];
  let title = '牛客基础题库 ' + topicId;
  try {
    const metaRes = await httpGet('https://www.nowcoder.com/api/questiontraining/coding/getQuestionTopic', headers);
    if (metaRes.status >= 200 && metaRes.status < 400) {
      const meta = JSON.parse(metaRes.body.toString('utf8'));
      const menu = (meta.data && meta.data.menu) || [];
      const walk = function (arr) {
        for (const item of (Array.isArray(arr) ? arr : [])) {
          if (item && String(item.topic || '') === topicId && item.name) { title = String(item.name); return true; }
          if (item && Array.isArray(item.list) && walk(item.list)) return true;
        }
        return false;
      };
      walk(menu);
    }
  } catch (e) { /* 标题接口失败不阻断题目导入 */ }
  const items = [];
  for (let page = 1; page <= 10; page++) {
    const url = 'https://www.nowcoder.com/api/questiontraining/coding/getTopicQuestion?topicId=' +
      encodeURIComponent(topicId) + '&page=' + page + '&pageSize=50';
    const res = await httpGet(url, headers);
    if (res.status < 200 || res.status >= 400) throw new Error('牛客题库列表返回 HTTP ' + res.status);
    let json;
    try { json = JSON.parse(res.body.toString('utf8')); }
    catch (e) { throw new Error('牛客题库列表返回非 JSON'); }
    if (json.code !== 0) throw new Error('牛客题库列表读取失败：' + (json.msg || '未知错误'));
    const data = json.data || {};
    const part = data.questions || [];
    for (const item of part) if (item && (item.questionUUid || item.questionNo)) items.push(item);
    if (!data.totalPage || page >= Number(data.totalPage) || items.length >= 200) break;
  }
  if (!items.length) throw new Error('牛客题库没有题目，或需要有效 Cookie');
  const problems = await mapLimit(items.slice(0, 200), 4, async function (item) {
    const uuid = String(item.questionUUid || '');
    let data = null;
    if (uuid) {
      try {
        data = await fetchNowcoderPractice(uuid, headers, { tpId: item.tpId, tqId: item.tqId });
      } catch (e) { /* 单题页失败时保留标题占位 */ }
    }
    if (!data) {
      data = {
        title: item.questionTitle || ('牛客题 ' + (item.questionNo || uuid)), description: '从牛客题库导入；题面解析失败，可能需要 Cookie 或页面结构已变化。',
        inputFormat: '', outputFormat: '', hint: '', samples: [], tests: [],
        timeLimit: 1000, memoryLimit: 256, codeLimitKB: 600, stackLimitKB: 0,
        source: '牛客', origin: 'nowcoder', externalId: '', officialId: ''
      };
    }
    data.title = String(item.questionTitle || data.title || '牛客题').trim();
    data.source = '牛客';
    data.origin = 'nowcoder';
    data.externalId = 'NOWCODER:topic:' + topicId + ':' + String(item.questionNo || uuid);
    data.officialId = String(item.questionNo || uuid);
    data.tags = ['牛客'].concat(Array.isArray(item.tags) ? item.tags : []);
    return data;
  });
  return {
    site: 'nowcoder', sourceUrl: raw, setId: String(topicId), title: title,
    description: '从牛客基础题库导入：' + raw, mode: 'free', scoring: 'acm',
    start: '', end: '', totalScore: 0, problemCount: problems.length, problems: problems
  };
}

async function fetchNowcoderContestProblem(contestId, label, headers) {
  const url = 'https://ac.nowcoder.com/acm/contest/' + encodeURIComponent(contestId) + '/' + encodeURIComponent(label);
  const res = await httpGet(url, headers);
  if (res.status === 403) throw new Error('牛客返回 403：Cookie 无效或触发风控');
  if (res.status === 404) throw new Error('牛客题目不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('牛客返回 HTTP ' + res.status);
  const data = parseNowcoderProblem(res.body.toString('utf8'), {
    externalId: 'NOWCODER:contest:' + contestId + ':' + label,
    officialId: label
  });
  data.source = '牛客';
  data.origin = 'nowcoder';
  return data;
}

/** 牛客每日一题 tracker 链接：/practice/<hash>?channelPut=tracker2 */
async function fetchNowcoderPractice(problemId, headers, params) {
  let url = 'https://www.nowcoder.com/practice/' + encodeURIComponent(problemId);
  if (params) {
    const qs = Object.keys(params).filter(function (k) { return params[k] != null && params[k] !== ''; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k])); }).join('&');
    if (qs) url += '?' + qs;
  }
  const res = await httpGet(url, headers);
  if (res.status === 403) throw new Error('牛客返回 403：Cookie 无效或触发风控');
  if (res.status === 404) throw new Error('牛客题目不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('牛客返回 HTTP ' + res.status);
  const data = parseNowcoderProblem(res.body.toString('utf8'), { externalId: 'NOWCODER:practice:' + problemId });
  data.officialId = problemId;
  return data;
}

/** 计蒜客新旧域名：/problem/Txxxx 与 /t/xxxx。 */
async function fetchJisuankeProblem(raw, headers) {
  const m = /\/problem\/([A-Za-z]\d+)/i.exec(raw) || /\/t\/([A-Za-z]?\d+)/i.exec(raw) || /(?:^|\b)([A-Za-z]\d{3,})\b/i.exec(raw);
  if (!m) throw new Error('请输入计蒜客题目链接，例如 https://www.jisuanke.com/problem/Txxxx');
  const id = String(m[1]).toUpperCase();
  const url = /^[A-Za-z]/.test(id)
    ? 'https://www.jisuanke.com/problem/' + encodeURIComponent(id)
    : 'https://nanti.jisuanke.com/t/' + encodeURIComponent(id);
  const res = await httpGet(url, headers);
  if (res.status === 403) throw new Error('计蒜客返回 403：Cookie 无效或触发风控');
  if (res.status === 404) throw new Error('计蒜客题目不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('计蒜客返回 HTTP ' + res.status);
  const html = res.body.toString('utf8');
  let data;
  try {
    data = parseGeneric(html, 'jisuanke');
  } catch (e) {
    const title = extractTitle(html);
    if (!title) throw e;
    data = { title: title, description: '', inputFormat: '', outputFormat: '', hint: '', samples: [], tests: [], timeLimit: 1000, memoryLimit: 256, codeLimitKB: 600, stackLimitKB: 0, source: '计蒜客', origin: 'jisuanke', externalId: '' };
  }
  data.title = String(data.title || '').trim();
  if (!data.title || /^jisuanke$/i.test(data.title)) data.title = '计蒜客 ' + id;
  data.source = '计蒜客';
  data.origin = 'jisuanke';
  data.externalId = 'JISUANKE:' + id;
  data.officialId = id;
  return data;
}

function isVJudgeLoginPage(html) {
  return /id=["']contest-problems["']/i.test(html) === false && /\/\?login=1|id=["']login|登录/i.test(html);
}

function parseVJudgeContest(html, contestId) {
  const table = /<table[^>]*id=["']contest-problems["'][\s\S]*?<\/table>/i.exec(html);
  if (!table) {
    if (isVJudgeLoginPage(html)) throw new Error('VJudge 比赛需要登录：请先在设置中保存 VJudge Cookie 后重试');
    throw new Error('VJudge 比赛页没有找到题目列表（可能未登录、页面结构变化或比赛不存在）');
  }
  const title = (extractTitle(html) || '').replace(/^Virtual Judge\s*[-|_ ]*/i, '').trim() || ('VJudge 比赛 ' + contestId);
  const rows = [];
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let row;
  while ((row = rowRe.exec(table[0]))) {
    const cells = [];
    const cellRe = /<td[^>]*>([\s\S]*?)<\/td>/gi;
    let cell;
    while ((cell = cellRe.exec(row[1]))) cells.push(stripTags(cell[1]).trim());
    if (cells.length < 2) continue;
    const href = /\/contest\/[^"']+\/problem\/([A-Za-z0-9]+)/.exec(row[1]);
    const label = href ? href[1] : String(cells[0] || '').replace(/^[^A-Za-z]*/, '').slice(0, 8);
    let name = '';
    for (let i = cells.length - 1; i >= 0; i--) {
      if (cells[i] && cells[i].length > 1) { name = cells[i]; break; }
    }
    if (!name) continue;
    if (/^(?:题目|problem|title)$/i.test(name)) continue;
    rows.push({ label: label || String.fromCharCode(65 + rows.length), title: name });
  }
  if (!rows.length) throw new Error('VJudge 比赛没有可导入的题目');
  return { title: title, rows: rows };
}

async function fetchVJudgeProblem(contestId, label, headers) {
  const url = 'https://vjudge.net/contest/' + encodeURIComponent(contestId) + '/problem/' + encodeURIComponent(label);
  const res = await httpGet(url, headers);
  if (res.status < 200 || res.status >= 400) return null;
  let data;
  try { data = parseGeneric(res.body.toString('utf8'), 'vjudge'); }
  catch (e) { return null; }
  data.source = 'VJudge';
  data.origin = 'vjudge';
  data.externalId = 'VJUDGE:' + contestId + ':' + label;
  data.officialId = label;
  return data;
}

async function fetchVJudgeSet(raw, headers) {
  const m = /\/contest\/(\d+)/.exec(raw) || /^contest\/(\d+)$/i.exec(raw);
  if (!m) throw new Error('请输入 VJudge 比赛链接，例如 https://vjudge.net/contest/xxxxxx');
  const contestId = m[1];
  const pageUrl = 'https://vjudge.net/contest/' + contestId;
  const res = await httpGet(pageUrl, headers);
  if (res.status < 200 || res.status >= 400) throw new Error('VJudge 比赛返回 HTTP ' + res.status);
  const parsed = parseVJudgeContest(res.body.toString('utf8'), contestId);
  const problems = await mapLimit(parsed.rows.slice(0, 200), 2, async function (item) {
    let data = null;
    try { data = await fetchVJudgeProblem(contestId, item.label, headers); } catch (e) { /* 允许仅导入标题 */ }
    if (!data) {
      data = {
        title: item.title || ('VJudge ' + item.label), description: '从 VJudge 比赛导入；原题面需要登录或站点结构更新后手动补充。',
        inputFormat: '', outputFormat: '', hint: '', samples: [], tests: [],
        timeLimit: 1000, memoryLimit: 256, codeLimitKB: 600, stackLimitKB: 0,
        source: 'VJudge', origin: 'vjudge', externalId: 'VJUDGE:' + contestId + ':' + item.label, officialId: item.label
      };
    } else if (item.title) data.title = item.title;
    return data;
  });
  return {
    site: 'vjudge', sourceUrl: pageUrl, setId: contestId, title: parsed.title,
    description: '从 VJudge 比赛导入：' + pageUrl, mode: 'free', scoring: 'acm',
    start: '', end: '', totalScore: 0, problemCount: problems.length, problems: problems
  };
}

async function fetchProblemSet(site, raw, headers) {
  if (site === 'pintia') return fetchPintiaSet(raw, headers);
  if (site === 'luogu') return fetchLuoguSet(raw, headers);
  if (site === 'nowcoder') return fetchNowcoderSet(raw, headers);
  if (site === 'vjudge') return fetchVJudgeSet(raw, headers);
  throw new Error('外部题单导入目前支持 PTA、牛客、洛谷和 VJudge');
}

function previewProblemSet(set) {
  return {
    site: set.site,
    sourceUrl: set.sourceUrl,
    setId: set.setId,
    title: set.title,
    description: set.description,
    mode: set.mode,
    scoring: set.scoring,
    start: set.start,
    end: set.end,
    totalScore: set.totalScore,
    problemCount: set.problemCount,
    items: set.problems.map(function (p, i) {
      return {
        index: i + 1,
        title: p.title,
        externalId: p.externalId,
        score: Number(p.ptaScore) || (p.tests && p.tests[0] ? p.tests[0].points : 0),
        samples: p.samples ? p.samples.length : 0
      };
    })
  };
}

function parseNowcoderCollection(html, collectionId) {
  const titleHtml = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '';
  let title = stripTags(titleHtml).trim().replace(/\s*[-_|].*$/, '').trim() || ('牛客题单 ' + collectionId);
  const items = [];
  const seen = new Set();
  const rowRe = /<tr[^>]*data-problemId=["'](\d+)["'][^>]*>([\s\S]*?)<\/tr>/gi;
  let row;
  while ((row = rowRe.exec(html))) {
    const id = row[1];
    if (seen.has(id)) continue;
    const block = row[2];
    const nameMatch = /<a[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/a>/i.exec(block);
    const labelMatch = />\s*(NC\d+)\s*</i.exec(block);
    const tags = [];
    const tagRe = /<a[^>]*class=["'][^"']*tag-label[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
    let tm;
    while ((tm = tagRe.exec(block))) {
      const t = stripTags(tm[1]).trim();
      if (t && tags.indexOf(t) < 0) tags.push(t);
    }
    const name = nameMatch ? stripTags(nameMatch[1]).trim() : '';
    if (!name) continue;
    seen.add(id);
    items.push({ id: id, label: labelMatch ? labelMatch[1] : ('NC' + id), title: name, tags: tags.slice(0, 8) });
  }
  if (!items.length) {
    throw new Error('未能从牛客题单页解析出题目（可能需要 Cookie，或页面结构已变化）');
  }
  return {
    collection: {
      id: String(collectionId),
      title: title,
      source: '牛客',
      origin: 'nowcoder',
      url: 'https://ac.nowcoder.com/acm/problem/collection/' + collectionId,
      items: items
    }
  };
}

async function fetchNowcoderCollection(collectionId, headers) {
  const url = 'https://ac.nowcoder.com/acm/problem/collection/' + encodeURIComponent(collectionId);
  const res = await httpGet(url, headers);
  if (res.status === 403) throw new Error('牛客题单返回 403：Cookie 无效或触发风控，请重新获取 Cookie');
  if (res.status === 404) throw new Error('牛客题单不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('牛客题单返回 HTTP ' + res.status);
  return parseNowcoderCollection(res.body.toString('utf8'), collectionId);
}

async function fetchProblem(site, query, cookie) {
  if (!SITE_META[site]) throw new Error('不支持该站点: ' + site);
  const raw = String(query || '').trim();
  if (!raw) throw new Error('请输入题目编号或链接');
  const headers = cookie ? { Cookie: cookie, Referer: SITE_META[site].home } : { Referer: SITE_META[site].home };
  let url = '';
  let id = '';
  if (site === 'luogu') {
    return fetchLuoguProblem(raw, headers, {});
  } else if (site === 'nowcoder') {
    const collectionMatch = /\/acm\/problem\/collection\/(\d+)/.exec(raw) || /^collection\/(\d+)$/i.exec(raw);
    if (collectionMatch) return fetchNowcoderCollection(collectionMatch[1], headers);
    const contestMatch = /\/acm\/contest\/(\d+)\/([A-Za-z0-9]+)/.exec(raw);
    if (contestMatch) return fetchNowcoderContestProblem(contestMatch[1], contestMatch[2], headers);
    const pm = /\/practice\/([A-Za-z0-9]+)/.exec(raw);
    if (pm) return fetchNowcoderPractice(pm[1], headers);
    id = (/(?:problem\/)(\d+)(?:[/?#]|$)/.exec(raw) || [])[1] || (/\b(NC)?(\d{3,})\b/i.exec(raw) || [])[2] || raw;
    return fetchNowcoderProblem(id, headers);
  } else if (site === 'jisuanke') {
    return fetchJisuankeProblem(raw, headers);
  } else if (site === 'vjudge') {
    id = (/(?:problem\/)([\w.-]+)/.exec(raw) || [])[1] || raw;
    url = 'https://vjudge.net/problem/' + encodeURIComponent(id);
  } else if (site === 'pintia') {
    return fetchPintia(raw, headers);
  }

  const res = await httpGet(url, headers);
  if (res.status === 403) throw new Error('目标站点返回 403：Cookie 无效或触发风控，请重新获取 Cookie');
  if (res.status === 404) throw new Error('题目不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('目标站点返回 HTTP ' + res.status);
  const html = res.body.toString('utf8');

  let data;
  if (site === 'luogu') data = parseLuogu(html, id);
  else data = parseGeneric(html, site);
  data.fetchedAt = new Date().toISOString();
  data.experimental = true;
  return data;
}

/* ---------------- 浏览器 Cookie 自动读取（Windows） ---------------- */

function dpapiUnprotect(b64) {
  const script = 'Add-Type -AssemblyName System.Security;\n' +
    '$b=[Convert]::FromBase64String($env:OJQ_B64);\n' +
    '$p=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,"CurrentUser");\n' +
    '[Convert]::ToBase64String($p)';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, OJQ_B64: b64 },
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true
  });
  if (r.status !== 0 || !(r.stdout || '').trim()) {
    throw new Error('DPAPI 解密失败（PowerShell 不可用或被安全软件拦截）');
  }
  return r.stdout.trim();
}

function getBrowserKey(root) {
  const lsPath = path.join(root, 'Local State');
  const ls = JSON.parse(fs.readFileSync(lsPath, 'utf8'));
  if (!ls.os_crypt || !ls.os_crypt.encrypted_key) throw new Error('浏览器 Local State 中没有加密密钥');
  const enc = Buffer.from(ls.os_crypt.encrypted_key, 'base64');
  const stripped = enc.subarray(5);
  const keyB64 = dpapiUnprotect(stripped.toString('base64'));
  return Buffer.from(keyB64, 'base64');
}

function browserRoots() {
  const local = process.env.LOCALAPPDATA || '';
  const roots = [];
  if (local) {
    roots.push({ name: 'Edge', root: path.join(local, 'Microsoft', 'Edge', 'User Data') });
    roots.push({ name: 'Chrome', root: path.join(local, 'Google', 'Chrome', 'User Data') });
  }
  return roots.filter((r) => {
    try { return fs.statSync(r.root).isDirectory(); } catch (e) { return false; }
  });
}

function listProfiles(root) {
  const out = [];
  try {
    for (const name of fs.readdirSync(root)) {
      if (name !== 'Default' && !/^Profile \d+$/.test(name)) continue;
      const base = path.join(root, name);
      const candidates = [path.join(base, 'Network', 'Cookies'), path.join(base, 'Cookies')];
      const cookies = candidates.find((p) => {
        try { return fs.statSync(p).isFile(); } catch (e) { return false; }
      });
      if (cookies) out.push({ profile: name, cookies });
    }
  } catch (e) { /* ignore */ }
  return out;
}

function decryptCookieValue(value, encrypted, key) {
  if (value) return value;
  if (!encrypted || !encrypted.length) return '';
  const buf = Buffer.from(encrypted);
  if (buf.length < 3) return '';
  const prefix = buf.subarray(0, 3).toString('latin1');
  if (prefix === 'v20') {
    const err = new Error('v20');
    err.v20 = true;
    throw err;
  }
  if (prefix === 'v10' || prefix === 'v11') {
    const iv = buf.subarray(3, 15);
    const tag = buf.subarray(buf.length - 16);
    const data = buf.subarray(15, buf.length - 16);
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]).toString('utf8');
    } catch (e) {
      return '';
    }
  }
  try { return buf.toString('utf8'); } catch (e) { return ''; }
}

function matchDomain(host, site) {
  const domains = (SITE_META[site] && SITE_META[site].domains) || [];
  const h = String(host || '').replace(/^\./, '');
  return domains.some((d) => h === d || h.endsWith('.' + d));
}

async function autoCookies(site) {
  if (process.platform !== 'win32') {
    throw new Error('自动读取 Cookie 目前仅支持 Windows（Chrome / Edge）。请手动粘贴 Cookie。');
  }
  if (!SITE_META[site]) throw new Error('不支持的站点: ' + site);
  let DatabaseSync;
  try { ({ DatabaseSync } = require('node:sqlite')); }
  catch (e) { throw new Error('当前 Node 版本不支持 node:sqlite，无法自动读取浏览器 Cookie，请手动粘贴。'); }

  const roots = browserRoots();
  if (!roots.length) throw new Error('未找到 Chrome / Edge 的浏览器数据目录');
  let best = null;
  let v20Hit = false;
  const failures = [];

  for (const br of roots) {
    let key;
    try { key = getBrowserKey(br.root); }
    catch (e) { failures.push(br.name + ': ' + e.message); continue; }
    for (const prof of listProfiles(br.root)) {
      let tmpDir = '';
      let db = null;
      try {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ojq-ck-'));
        const dst = path.join(tmpDir, 'Cookies');
        fs.copyFileSync(prof.cookies, dst);
        for (const suffix of ['-wal', '-shm']) {
          const src = prof.cookies + suffix;
          try { if (fs.existsSync(src)) fs.copyFileSync(src, dst + suffix); } catch (e) { /* ignore */ }
        }
        db = new DatabaseSync(dst);
        const rows = db.prepare('SELECT host_key, name, value, encrypted_value, expires_utc FROM cookies').all();
        const picked = new Map();
        let count = 0;
        for (const row of rows) {
          if (!matchDomain(row.host_key, site)) continue;
          if (row.name === undefined) continue;
          if (row.expires_utc && Number(row.expires_utc) > 0) {
            const expMs = Number(row.expires_utc) / 1000 - 11644473600000;
            if (expMs < Date.now()) continue;
          }
          try {
            const val = decryptCookieValue(row.value, row.encrypted_value, key);
            if (val || val === '') {
              if (!val) continue;
              picked.set(row.name, val);
              count++;
            }
          } catch (e) {
            if (e && e.v20) v20Hit = true;
          }
        }
        if (count > 0 && (!best || count > best.count)) {
          best = {
            count,
            browser: br.name,
            profile: prof.profile,
            cookie: Array.from(picked.entries()).map(([k, v]) => k + '=' + v).join('; ')
          };
        }
      } catch (e) {
        failures.push(br.name + '/' + prof.profile + ': ' + e.message);
      } finally {
        try { if (db) db.close(); } catch (e) { /* ignore */ }
        if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* ignore */ } }
      }
    }
  }

  if (!best) {
    if (v20Hit) throw new Error('浏览器使用了 App-Bound 加密（v20 Cookie），无法自动解密。请手动粘贴 Cookie。');
    throw new Error('未能从浏览器读取到该站点的 Cookie。' + (failures.length ? '（' + failures[0] + '）' : '请确认已在浏览器中登录该站点。'));
  }
  if (best.cookie.length > 20000) best.cookie = best.cookie.slice(0, 20000);

  store.state.cookies[site] = {
    cookie: best.cookie,
    savedAt: new Date().toISOString(),
    source: 'auto:' + best.browser + '/' + best.profile
  };
  store.save('cookies');
  return { site, count: best.count, browser: best.browser, profile: best.profile, cookieLength: best.cookie.length, savedAt: store.state.cookies[site].savedAt };
}

function cookieFor(site) {
  const item = store.state.cookies[site];
  return item && item.cookie ? item.cookie : '';
}

function cleanLegacyPtaProblems() {
  let changed = false;
  for (const p of store.state.problems) {
    if (!p || (p.origin !== 'pintia' && p.source !== '拼题A PTA')) continue;
    const next = cleanPtaDescription(p.description || '');
    if (next && next !== p.description) {
      p.description = next;
      p.updatedAt = new Date().toISOString();
      changed = true;
    }
  }
  if (changed) store.save('problems');
  return changed;
}

module.exports = {
  SITE_META,
  fetchProblem,
  fetchPintiaSet,
  fetchProblemSet,
  previewProblemSet,
  autoCookies,
  cookieFor,
  cleanPtaDescription,
  cleanLegacyPtaProblems,
  html2md
};
