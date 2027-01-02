// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP


'use strict';

// Node.js 最低版本：20（node:sqlite 自动读取 Cookie 另需 22.5+，不影响服务与判题）。
const NODE_MAJOR = parseInt(String(process.versions.node || '0').split('.')[0], 10);
if (!(NODE_MAJOR >= 20)) {
  console.error('错误：OJqACM 需要 Node.js 20 及以上，当前为 v' + process.versions.node + '。');
  process.exit(1);
}

const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./lib/store');
const { detect: detectEnv } = require('./lib/env');
const judge = require('./lib/judge');
const { PATH_KEYS } = require('./lib/languages');
const external = require('./lib/external');
const spjLib = require('./lib/spj');
const transfer = require('./lib/transfer');
const statements = require('./lib/statements');
const notify = require('./lib/notify');
const ws = require('./lib/ws');
const clarify = require('./lib/clarify');
const users = require('./lib/users');
const ai = require('./lib/ai');
const submissionId = require('./lib/submission-id');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT || '28503', 10);
// 只提供本机部署：固定绑定回环地址，忽略 HOST 环境变量，
// 避免判题接口（可编译运行任意代码）暴露到局域网或公网。
const HOST = '127.0.0.1';
// 清空做题记录的确认词：服务端校验，前端只是辅助
const CLEAR_CONFIRM_WORD = '清空做题记录';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const PID_FILE = path.join(ROOT, '.ojq.pid');

let ENV = null;

function writePidFile() {
  try { fs.writeFileSync(PID_FILE, String(process.pid) + '\n', 'utf8'); }
  catch (e) { console.error('[server] 写入 PID 文件失败:', e.message); }
}

function removePidFile() {
  try {
    if (!fs.existsSync(PID_FILE)) return;
    const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8'), 10);
    if (pid === process.pid) fs.unlinkSync(PID_FILE);
  } catch (e) { /* ignore */ }
}

process.on('exit', removePidFile);
process.on('SIGINT', function () { removePidFile(); process.exit(0); });
process.on('SIGTERM', function () { removePidFile(); process.exit(0); });

function json(res, obj, status, headers) {
  const body = JSON.stringify(obj);
  const head = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  };
  if (headers) Object.assign(head, headers);
  res.writeHead(status || 200, head);
  res.end(body);
}

function fail(res, status, message) {
  json(res, { error: String(message || '请求失败') }, status);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function bad(status, msg) { throw new HttpError(status, msg); }

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (d) => {
      size += d.length;
      if (size > (limit || 8 * 1024 * 1024)) {
        reject(new HttpError(413, '请求体过大'));
        req.destroy();
      } else {
        chunks.push(d);
      }
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJSON(req, limit) {
  const raw = await readBody(req, limit || 8 * 1024 * 1024);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch (e) {
    bad(400, 'JSON 格式错误');
  }
}

function safeString(v, max) {
  return typeof v === 'string' ? v.slice(0, max == null ? 1e6 : max) : '';
}
function safeTags(v) {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim().slice(0, 40)).filter(Boolean).slice(0, 30);
}
function clampInt(v, min, max, def) {
  const n = Number(v);
  if (!isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeCases(arr, withPoints) {
  if (!Array.isArray(arr)) return [];
  return arr.slice(0, 100).map((c) => {
    const item = {
      input: typeof c.input === 'string' ? c.input.slice(0, 2000000) : '',
      output: typeof c.output === 'string' ? c.output.slice(0, 2000000) : ''
    };
    if (typeof c.note === 'string' && c.note) item.note = c.note.slice(0, 500);
    if (withPoints) {
      if (typeof c.points === 'number' && isFinite(c.points)) item.points = Math.max(0, Math.min(10000, c.points));
    }
    return item;
  });
}

function normalizeProblem(body) {
  return {
    title: safeString(body.title, 200).trim(),
    source: safeString(body.source, 100).trim() || '本地题库',
    difficulty: safeString(body.difficulty, 20).trim(),
    difficultyStars: clampInt(body.difficultyStars, 0, 5, 0),
    tags: safeTags(body.tags),
    knowledge: safeTags(body.knowledge),
    description: safeString(body.description, 500000),
    inputFormat: safeString(body.inputFormat, 200000),
    outputFormat: safeString(body.outputFormat, 200000),
    hint: safeString(body.hint, 200000),
    samples: normalizeCases(body.samples, false),
    tests: normalizeCases(body.tests, true),
    timeLimit: clampInt(body.timeLimit, 100, 20000, 1000),
    memoryLimit: clampInt(body.memoryLimit, 16, 4096, 256),
    codeLimitKB: clampInt(body.codeLimitKB, 1, 1024, 600),
    stackLimitKB: clampInt(body.stackLimitKB, 0, 65536, 0),
    strictOutput: !!body.strictOutput,
    balloonColor: safeString(body.balloonColor, 20).trim(),
    judgeType: body.judgeType === 'special' ? 'special' : 'normal',
    specialJudge: normalizeSpecialJudge(body.judgeType, body.specialJudge),
    origin: safeString(body.origin, 20) || 'local',
    externalId: safeString(body.externalId, 100),
    officialId: safeString(body.officialId, 20)
  };
}

/**
 * 新导入题目的编号：洛谷、计蒜客优先用官方题号；冲突时才加 -2/-3 兜底。
 * 只影响新导入，既有题目 ID 不会被改写。
 */
function chooseProblemId(data, site) {
  const origin = site || data.origin || 'local';
  const official = String(data.officialId || '').trim();
  if ((origin === 'luogu' || origin === 'jisuanke') && /^[A-Za-z0-9_-]{1,20}$/.test(official)) {
    if (!store.getProblem(official)) return official;
    for (let i = 2; i < 1000; i++) {
      const candidate = official + '-' + i;
      if (!store.getProblem(candidate)) return candidate;
    }
  }
  if (origin === 'nowcoder' && /^[A-Za-z0-9_-]{1,40}$/.test(official)) {
    const base = 'N' + official;
    if (!store.getProblem(base)) return base;
    for (let i = 2; i < 1000; i++) {
      const candidate = base + '-' + i;
      if (!store.getProblem(candidate)) return candidate;
    }
  }
  return store.nextProblemId(problemIdPrefix(origin));
}

/** 将 PTA 题单预览导入本地题库与题单；重复导入按 externalId 复用已有题目。 */
function importExternalSet(set, userName) {
  const now = new Date().toISOString();
  if (!set || !Array.isArray(set.problems) || !set.problems.length) throw new Error('题单没有可导入的题目');
  if (set.problems.length > 200) throw new Error('题单超过 200 题，当前版本不支持一次导入');
  const existing = new Map();
  for (const p of store.state.problems) {
    if (!p || !p.externalId) continue;
    // 只复用公开题或当前用户自己的题，避免复用他人的私有导入。
    if (p.visibility === 'private' && p.owner !== userName) continue;
    existing.set(p.origin + '\u0000' + p.externalId, p);
  }
  const ids = [];
  const created = [];
  const reused = [];
  const siteName = set.site === 'nowcoder' ? '牛客' : set.site === 'luogu' ? '洛谷' :
    set.site === 'vjudge' ? 'VJudge' : set.site === 'jisuanke' ? '计蒜客' : 'PTA';
  const siteTag = siteName === 'PTA' ? '拼题A' : siteName;
  for (const raw of set.problems) {
    const data = normalizeProblem(raw);
    if (!data.title) continue;
    const key = data.origin + '\u0000' + data.externalId;
    const old = existing.get(key);
    if (old) {
      ids.push(old.id);
      reused.push({ id: old.id, title: old.title });
      continue;
    }
    const id = chooseProblemId(data, set.site);
    const problemTags = safeTags(data.tags);
    if (problemTags.indexOf(siteTag) < 0) problemTags.push(siteTag);
    const problem = { id, ...data, tags: problemTags, visibility: 'private', owner: userName, createdAt: now, updatedAt: now };
    store.state.problems.push(problem);
    existing.set(key, problem);
    ids.push(id);
    created.push({ id, title: problem.title });
  }
  if (!ids.length) throw new Error('题单没有可导入的有效题目');
  const listId = store.nextListId();
  const list = {
    id: listId,
    name: set.title || (siteName + ' 题单 ' + listId),
    description: (set.description || '') + (set.description ? '\n\n' : '') + '从 ' + siteName + ' 导入：' + set.sourceUrl,
    mode: set.mode === 'exam' ? 'exam' : 'free',
    scoring: set.scoring === 'points' ? 'points' : 'acm',
    problemIds: ids,
    start: set.start || '',
    end: set.end || '',
    freezeMinutes: 0,
    tags: [siteTag],
    visibility: 'private',
    owner: userName,
    createdAt: now,
    updatedAt: now
  };
  store.state.lists.push(list);
  store.save('problems');
  store.save('lists');
  notify.push(userName, {
    type: 'import',
    title: siteName + ' 题单导入完成',
    body: '《' + list.name + '》新增 ' + created.length + ' 题，复用 ' + reused.length + ' 题',
    link: '#/list/' + list.id
  });
  return { list, created, reused };
}

function problemIdPrefix(origin) {
  if (origin === 'luogu') return 'L';
  if (origin === 'nowcoder') return 'N';
  if (origin === 'pintia') return 'P';
  if (origin === 'jisuanke') return 'T';
  if (origin === 'vjudge') return 'V';
  return 'A';
}

function normalizeSpecialJudge(judgeType, raw) {
  const spec = spjLib.normalizeSpecial(raw);
  if (judgeType !== 'special') {
    // 普通题目不保存校验器源码，避免题库体积无谓膨胀
    return { mode: 'float', eps: 1e-6, lang: 'cpp', code: '' };
  }
  return spec;
}

function normalizeList(body, existing) {
  const mode = body.mode === 'exam' ? 'exam' : 'free';
  const scoring = body.scoring === 'points' ? 'points' : 'acm';
  const list = {
    name: safeString(body.name, 100).trim() || '未命名题单',
    description: safeString(body.description, 20000),
    mode,
    scoring,
    problemIds: Array.isArray(body.problemIds)
      ? body.problemIds.map((x) => String(x)).filter((id) => store.getProblem(id)).slice(0, 200)
      : (existing ? existing.problemIds : []),
    start: safeString(body.start, 40),
    end: safeString(body.end, 40),
    freezeMinutes: clampInt(body.freezeMinutes, 0, 100000, 0),
    tags: Array.isArray(body.tags)
      ? safeTags(body.tags)
      : (existing && Array.isArray(existing.tags) ? safeTags(existing.tags) : []),
    updatedAt: new Date().toISOString()
  };
  return list;
}

/** 生成提交号：CSPRNG 生成 14 位 Base62，不再使用可推测的雪花/摘要编号。 */
function generateSid() {
  for (let i = 0; i < 20; i++) {
    const sid = submissionId.submissionCode();
    if (!store.state.submissions.some((s) => s.sid === sid)) return { sid };
  }
  throw new Error('无法生成唯一提交代号，请稍后重试');
}

function codeLimitKB(problem) {
  return Math.max(1, Number(problem && problem.codeLimitKB) || 600);
}

/** 个人数据导出：帐号公开信息、做题提交、个人题单、私有题目、草稿与题单进度。 */
function buildProfileExport(me) {
  const userName = me.name;
  const now = new Date().toISOString();
  const mySubs = store.state.submissions.filter((s) => s && s.user === userName);
  const myProblems = store.state.problems.filter((p) =>
    p && p.owner === userName && p.visibility === 'private');
  const myLists = store.state.lists.filter((l) => {
    if (!l) return false;
    if (l.owner === userName) return true;
    // 兼容早期自建题单（没有 owner 字段）；内置 S0001/S0002 不重复导出。
    return !l.owner && l.visibility !== 'private' && l.id !== 'S0001' && l.id !== 'S0002';
  });
  const draftKeys = Object.keys(store.state.drafts || {}).filter((key) => key.indexOf(userName + '|') === 0);
  const drafts = {};
  for (const key of draftKeys) {
    const item = store.state.drafts[key];
    if (item) drafts[key] = { code: String(item.code || ''), updatedAt: item.updatedAt || '' };
  }
  const solved = new Set();
  for (const s of mySubs) if (s.status === 'ac' && s.phase === 'done') solved.add(s.problemId);
  const listProgress = myLists.map((l) => {
    const ids = Array.isArray(l.problemIds) ? l.problemIds : [];
    const listSubs = mySubs.filter((s) => s.listId === l.id);
    const listSolved = new Set();
    for (const s of listSubs) if (s.status === 'ac' && s.phase === 'done') listSolved.add(s.problemId);
    return {
      id: l.id,
      name: l.name,
      problemCount: ids.length,
      submissionCount: listSubs.length,
      solvedCount: listSolved.size
    };
  });
  return {
    format: 'ojqacm-profile',
    version: 1,
    exportedAt: now,
    account: { name: me.name, role: me.role || 'user', aiAllowed: !!me.aiAllowed, createdAt: me.createdAt || null },
    summary: {
      submissions: mySubs.length,
      accepted: mySubs.filter((s) => s.status === 'ac' && s.phase === 'done').length,
      solvedProblems: solved.size,
      lists: myLists.length,
      privateProblems: myProblems.length,
      drafts: draftKeys.length
    },
    problems: myProblems.map((p) => JSON.parse(JSON.stringify(p))),
    lists: myLists.map((l) => JSON.parse(JSON.stringify(l))),
    listProgress: listProgress,
    submissions: mySubs.map((s) => JSON.parse(JSON.stringify(s))),
    drafts: drafts
  };
}

/** 导入个人数据：题目缺失时先恢复私有题，再恢复题单、提交与草稿；不导入密码和 AI Key。 */
function importProfile(me, payload) {
  const userName = me.name;
  if (!payload || payload.format !== 'ojqacm-profile') throw new HttpError(400, '不是有效的 OJqACM 个人信息文件（缺少 format=ojqacm-profile）');
  if (Number(payload.version) > 1) throw new HttpError(400, '个人信息文件版本过新，请升级后再导入');
  const now = new Date().toISOString();
  const summary = { problemsCreated: 0, problemsReused: 0, listsCreated: 0, listsReused: 0, submissionsImported: 0, submissionsSkipped: 0, draftsImported: 0 };
  const problemMap = new Map();
  const usedProblemIds = new Set(store.state.problems.map((p) => p.id));

  // 1) 私有题目：同 ID 的公开题/自己的题直接复用；他人的私有题或 ID 冲突时新建 ID。
  for (const raw of Array.isArray(payload.problems) ? payload.problems.slice(0, 5000) : []) {
    const oldId = safeString(raw && raw.id, 20);
    const existing = oldId ? store.getProblem(oldId) : null;
    if (existing) {
      if (!existing.owner || existing.owner === userName || existing.visibility !== 'private') {
        if (oldId) problemMap.set(oldId, existing.id);
        summary.problemsReused++;
        continue;
      }
    }
    const data = normalizeProblem(raw || {});
    if (!data.title) continue;
    let id = oldId && !usedProblemIds.has(oldId) ? oldId : '';
    if (!id) id = store.nextProblemId(problemIdPrefix(data.origin));
    while (usedProblemIds.has(id)) id = store.nextProblemId(problemIdPrefix(data.origin));
    const problem = {
      id,
      ...data,
      visibility: 'private',
      owner: userName,
      createdAt: raw && raw.createdAt ? String(raw.createdAt).slice(0, 40) : now,
      updatedAt: now
    };
    store.state.problems.push(problem);
    usedProblemIds.add(id);
    if (oldId) problemMap.set(oldId, id);
    summary.problemsCreated++;
  }
  if (summary.problemsCreated) store.save('problems');

  // 2) 题单：按题目 ID 映射重建私有题单；同名且题目集合相同视为已存在。
  const listMap = new Map();
  for (const raw of Array.isArray(payload.lists) ? payload.lists.slice(0, 5000) : []) {
    const oldId = safeString(raw && raw.id, 20);
    const sourceIds = Array.isArray(raw && raw.problemIds) ? raw.problemIds : [];
    const ids = [];
    for (const pid of sourceIds) {
      const mapped = problemMap.get(String(pid)) || String(pid);
      if (store.getProblem(mapped) && ids.indexOf(mapped) < 0) ids.push(mapped);
    }
    if (!ids.length) continue;
    const name = safeString(raw && raw.name, 100).trim() || '导入的题单';
    const same = store.state.lists.find((l) => l && l.owner === userName && l.name === name &&
      Array.isArray(l.problemIds) && l.problemIds.length === ids.length &&
      ids.every((id) => l.problemIds.indexOf(id) >= 0));
    if (same) {
      if (oldId) listMap.set(oldId, same.id);
      summary.listsReused++;
      continue;
    }
    const list = {
      id: store.nextListId(),
      name: name,
      description: safeString(raw && raw.description, 20000),
      mode: raw && raw.mode === 'exam' ? 'exam' : 'free',
      scoring: raw && raw.scoring === 'points' ? 'points' : 'acm',
      problemIds: ids,
      start: safeString(raw && raw.start, 40),
      end: safeString(raw && raw.end, 40),
      freezeMinutes: clampInt(raw && raw.freezeMinutes, 0, 100000, 0),
      tags: safeTags(raw && raw.tags),
      visibility: 'private',
      owner: userName,
      createdAt: raw && raw.createdAt ? String(raw.createdAt).slice(0, 40) : now,
      updatedAt: now
    };
    store.state.lists.push(list);
    if (oldId) listMap.set(oldId, list.id);
    summary.listsCreated++;
  }
  if (summary.listsCreated) store.save('lists');

  // 3) 提交记录：只恢复目标库中已有（或本次恢复）的题目，保留代码与测试点明细。
  const usedSids = new Set(store.state.submissions.map((s) => s && s.sid));
  for (const raw of Array.isArray(payload.submissions) ? payload.submissions.slice(0, 50000) : []) {
    if (!raw || typeof raw !== 'object') continue;
    const problemId = problemMap.get(String(raw.problemId || '')) || String(raw.problemId || '');
    if (!store.getProblem(problemId)) { summary.submissionsSkipped++; continue; }
    const lang = String(raw.lang || '');
    if (!judge.LANGS[lang]) { summary.submissionsSkipped++; continue; }
    const oldSid = submissionId.isSubmissionCode(raw.sid) ? raw.sid : '';
    if (oldSid && store.state.submissions.some((s) => s.sid === oldSid)) {
      const old = store.state.submissions.find((s) => s.sid === oldSid);
      if (old && old.user === userName && old.problemId === problemId && String(old.createdAt) === String(raw.createdAt || '')) {
        summary.submissionsSkipped++;
        continue;
      }
    }
    let sid = oldSid && !usedSids.has(oldSid) ? oldSid : generateSid().sid;
    while (usedSids.has(sid)) sid = generateSid().sid;
    const listId = listMap.get(String(raw.listId || '')) || (store.state.lists.some((l) => l.id === raw.listId && visibleList(l, me)) ? raw.listId : '');
    const sub = {
      sid,
      problemId,
      user: userName,
      lang,
      std: safeString(raw.std, 20),
      o2: !!raw.o2,
      code: safeString(raw.code, 2 * 1024 * 1024),
      listId,
      phase: safeString(raw.phase, 20) || 'done',
      status: safeString(raw.status, 10),
      timeMs: clampInt(raw.timeMs, 0, 3600000, 0),
      memoryKB: clampInt(raw.memoryKB, 0, 1024 * 1024, 0),
      score: clampInt(raw.score, 0, 1000000, 0),
      maxScore: clampInt(raw.maxScore, 0, 1000000, 0),
      passCount: clampInt(raw.passCount, 0, 100000, 0),
      totalCount: clampInt(raw.totalCount, 0, 100000, 0),
      cases: Array.isArray(raw.cases) ? raw.cases.slice(0, 100).map((c) => ({
        status: safeString(c && c.status, 10),
        timeMs: clampInt(c && c.timeMs, 0, 3600000, 0),
        memoryKB: clampInt(c && c.memoryKB, 0, 1024 * 1024, 0),
        score: clampInt(c && c.score, 0, 1000000, 0),
        message: safeString(c && c.message, 1000)
      })) : [],
      createdAt: raw.createdAt ? String(raw.createdAt).slice(0, 40) : now
    };
    store.state.submissions.push(sub);
    usedSids.add(sid);
    summary.submissionsImported++;
  }
  if (summary.submissionsImported) store.save('submissions');

  // 4) 草稿：按新题目 ID 与当前账号重写 key，较新的草稿优先。
  if (payload.drafts && typeof payload.drafts === 'object') {
    const drafts = store.state.drafts || (store.state.drafts = {});
    for (const [oldKey, item] of Object.entries(payload.drafts)) {
      const parts = String(oldKey).split('|');
      if (parts.length !== 3) continue;
      const problemId = problemMap.get(parts[1]) || parts[1];
      const lang = parts[2];
      if (!store.getProblem(problemId) || !judge.LANGS[lang] || !item || typeof item.code !== 'string') continue;
      const key = userName + '|' + problemId + '|' + lang;
      const nextAt = String(item.updatedAt || '');
      const nextCode = String(item.code).slice(0, 2 * 1024 * 1024);
      if (drafts[key] && String(drafts[key].updatedAt || '') > nextAt) continue;
      if (drafts[key] && String(drafts[key].code || '') === nextCode && String(drafts[key].updatedAt || '') === nextAt) continue;
      drafts[key] = { code: nextCode, updatedAt: nextAt || now };
      summary.draftsImported++;
    }
    if (summary.draftsImported) store.save('drafts');
  }
  return summary;
}


/** 按 UTF-8 字节数检查代码长度；超过题目上限时返回可直接展示的中文错误。 */
function checkCodeLimit(problem, code) {
  const limitKB = codeLimitKB(problem);
  const bytes = Buffer.byteLength(String(code || ''), 'utf8');
  if (bytes > limitKB * 1024) {
    return '代码长度超过限制：题目限制 ' + limitKB + ' KB，当前 ' + Math.ceil(bytes / 1024) + ' KB';
  }
  return '';
}

function standardsFor(lang) {
  if (!ENV || !ENV.compilers[lang]) return [];
  return ENV.compilers[lang].standards || [];
}

// C/C++ 按列表从新到旧实测；请求的最高标准不可用时，自动使用下一档可用标准。
// gcc/g++ 与 clang/clang++ 共用该降级逻辑；其他语言保持既有选择逻辑。
function resolveStandard(lang, requested) {
  if (lang !== 'c' && lang !== 'cpp' && lang !== 'c_clang' && lang !== 'cpp_clang') return requested;
  const standards = standardsFor(lang);
  const selected = standards.find((s) => s.id === requested);
  if (!selected || selected.ok !== false) return requested;
  const fallback = standards.find((s) => s.ok !== false);
  return fallback ? fallback.id : requested;
}

function summaryOf(sub) {
  return {
    sid: sub.sid,
    problemId: sub.problemId,
    user: sub.user,
    lang: sub.lang,
    std: sub.std,
    phase: sub.phase,
    status: sub.status,
    timeMs: sub.timeMs || 0,
    memoryKB: sub.memoryKB || 0,
    score: sub.score || 0,
    maxScore: sub.maxScore || 0,
    passCount: sub.passCount || 0,
    totalCount: sub.totalCount || 0,
    listId: sub.listId || '',
    createdAt: sub.createdAt
  };
}

function publicProblem(problem) {
  if (!problem) return problem;
  const copy = { ...problem };
  // 游客只能看题面与样例；测试点和特殊评判代码不能出现在公开响应中。
  delete copy.tests;
  delete copy.specialJudge;
  return copy;
}

function isPrivateItem(item) {
  if (!item) return false;
  if (item.visibility === 'private') return true;
  if (item.visibility === 'public') return false;
  if (item.owner) return true;
  // 兼容旧数据：早期导入没有 visibility 字段，按来源/描述识别为个人题单。
  if (item.origin && item.origin !== 'local' && item.origin !== '内置算法题单 S0002') return true;
  if (/^\s*从\s*(PTA|牛客|洛谷)\s*导入/.test(String(item.description || ''))) return true;
  return false;
}

function canSeePrivate(item, me) {
  if (!isPrivateItem(item)) return true;
  if (!me) return false;
  if (me.role === 'admin') return true;
  return item.owner === me.name;
}

function visibleProblem(p, me) {
  return canSeePrivate(p, me) ? p : null;
}

function visibleList(l, me) {
  return canSeePrivate(l, me) ? l : null;
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  const cookies = users.parseCookies(req);
  const sessionToken = cookies[users.SESSION_COOKIE] || '';
  const me = users.userByToken(sessionToken);
  const isPublic = p === '/api/ping' || p === '/api/auth/login' ||
    p === '/api/auth/logout' || p === '/api/auth/me' || p === '/api/auth/register';
  // 访客只读：题库、题面、题单与代码模板；其余接口仍要求登录。
  const publicRead = req.method === 'GET' && (
    p === '/api/problems' || p === '/api/lists' || p === '/api/templates' ||
    /^\/api\/problems\/[A-Za-z0-9_-]+$/.test(p) ||
    /^\/api\/lists\/[A-Za-z0-9_-]+$/.test(p)
  );
  if (!me && !isPublic && !publicRead) {
    return json(res, { error: '请先登录（账号数据仅对登录用户开放）' }, 401);
  }
  const userName = me ? me.name : '';

  if (p === '/api/auth/me' && req.method === 'GET') {
    return json(res, { user: me, accounts: me ? users.listAccounts() : [] });
  }

  if (p === '/api/auth/login' && req.method === 'POST') {
    const body = await readJSON(req);
    const r = users.login(body.name, body.password);
    if (!r.ok) return json(res, { error: r.error }, 401);
    return json(res, { ok: true, user: r.user, accounts: users.listAccounts() }, 200, {
      'Set-Cookie': users.cookieHeader(r.token, r.expiresAt - Date.now())
    });
  }

  if (p === '/api/auth/register' && req.method === 'POST') {
    const body = await readJSON(req);
    // 基础多用户：首个账号由服务端自动创建（user / user，管理员）；
    // 其余账号可自助注册，角色固定为普通用户。
    const r = users.createUser(body.name, body.password, 'user');
    if (!r.ok) return json(res, { error: r.error }, 409);
    return json(res, { ok: true, user: r.user }, 201);
  }

  if (p === '/api/auth/logout' && req.method === 'POST') {
    users.logout(sessionToken);
    return json(res, { ok: true }, 200, { 'Set-Cookie': users.clearCookieHeader() });
  }

  if (p === '/api/auth/password' && req.method === 'POST') {
    const body = await readJSON(req);
    const r = users.changePassword(userName, body.oldPassword, body.newPassword, sessionToken);
    if (!r.ok) return json(res, { error: r.error }, 400);
    return json(res, { ok: true });
  }

  if (p === '/api/users' && req.method === 'GET') {
    return json(res, { accounts: users.listAccounts(), me: me });
  }

  if (p === '/api/profile/export' && req.method === 'GET') {
    return json(res, buildProfileExport(me));
  }

  if (p === '/api/profile/import' && req.method === 'POST') {
    const body = await readJSON(req, 32 * 1024 * 1024);
    try {
      return json(res, { ok: true, summary: importProfile(me, body) });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      bad(400, '个人信息导入失败：' + e.message);
    }
  }

  if (p === '/api/ai/config' && req.method === 'GET') {
    return json(res, {
      allowed: ai.allowed(userName),
      providers: ai.PROVIDERS,
      directions: ai.DIRECTIONS,
      config: ai.maskConfig(userName)
    });
  }

  if (p === '/api/ai/config' && req.method === 'PUT') {
    const body = await readJSON(req);
    try { return json(res, { ok: true, config: ai.saveConfig(userName, body) }); }
    catch (e) { bad(e.status || 400, e.message); }
  }

  if (p === '/api/ai/test' && req.method === 'POST') {
    const body = await readJSON(req);
    try { return json(res, await ai.testConnection(userName, body)); }
    catch (e) { bad(e.status || 502, e.message); }
  }

  if (p === '/api/ai/generate' && req.method === 'POST') {
    const body = await readJSON(req, 2 * 1024 * 1024);
    try { return json(res, await ai.generateProblem(userName, body)); }
    catch (e) { bad(e.status || 502, e.message); }
  }

  if (p === '/api/ai/tests' && req.method === 'POST') {
    const body = await readJSON(req, 4 * 1024 * 1024);
    try { return json(res, await ai.generateTests(userName, body)); }
    catch (e) { bad(e.status || 502, e.message); }
  }

  if (p === '/api/users/ai' && req.method === 'POST') {
    if (!me || me.role !== 'admin') bad(403, '仅管理员可以调整 AI 编题权限');
    const body = await readJSON(req);
    const r = users.setAiAllowed(String(body.name || ''), !!body.allowed);
    if (!r.ok) bad(400, r.error);
    return json(res, { ok: true, user: r.user });
  }

  if (p === '/api/ping' && req.method === 'GET') {
    return json(res, { ok: true, name: 'OJqACM', version: '1.5.5-alpha1', port: PORT });
  }

  if (p === '/api/env' && req.method === 'GET') {
    return json(res, { ...ENV });
  }

  if (p === '/api/sandbox' && req.method === 'GET') {
    const force = url.searchParams.get('refresh') === '1';
    return json(res, force ? judge.refreshSandbox() : judge.sandboxState());
  }

  if (p === '/api/config' && req.method === 'PUT') {
    const body = await readJSON(req);
    const paths = {};
    for (const k of PATH_KEYS) {
      if (typeof body[k] === 'string' && body[k].trim()) paths[k] = body[k].trim();
    }
    store.state.config = { ...(store.state.config || {}), paths };
    store.save('config');
    ENV = detectEnv(true);
    judge.updateEnv(ENV);
    return json(res, { ...ENV });
  }


  if (p === '/api/problems' && req.method === 'GET') {
    const visible = store.state.problems.filter((x) => visibleProblem(x, me));
    return json(res, me ? visible : visible.map(publicProblem));
  }

  if (p === '/api/problems' && req.method === 'POST') {
    const body = await readJSON(req);
    const data = normalizeProblem(body);
    if (!data.title) bad(400, '题目标题不能为空');
    const now = new Date().toISOString();
    const problem = { id: chooseProblemId(data, data.origin), ...data, createdAt: now, updatedAt: now };
    store.state.problems.push(problem);
    store.save('problems');
    return json(res, { problem }, 201);
  }

  if (p === '/api/problems/export' && req.method === 'POST') {
    const body = await readJSON(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
    const problems = ids.length
      ? ids.map((id) => store.getProblem(id)).filter(Boolean)
      : store.state.problems.slice();
    if (!problems.length) bad(400, '没有可导出的题目');
    const buf = transfer.exportPack(problems);
    const filename = 'ojq-problems-' + problems.length + '-' + Date.now() + '.zip';
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="' + filename + '"',
      'Content-Length': buf.length
    });
    return res.end(buf);
  }

  if (p === '/api/problems/statements' && req.method === 'POST') {
    const body = await readJSON(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
    const problems = ids.length
      ? ids.map((id) => store.getProblem(id)).filter(Boolean)
      : store.state.problems.slice();
    if (!problems.length) bad(400, '没有可导出的题目');
    const buf = statements.exportStatements(problems);
    const filename = 'ojq-statements-' + problems.length + '-' + Date.now() + '.zip';
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="' + filename + '"',
      'Content-Length': buf.length
    });
    return res.end(buf);
  }

  if (p === '/api/problems/import' && req.method === 'POST') {
    const body = await readJSON(req, 120 * 1024 * 1024);
    const raw = typeof body.data === 'string' ? body.data : '';
    if (!raw) bad(400, '缺少压缩包内容');
    let buf;
    try { buf = Buffer.from(raw, 'base64'); } catch (e) { bad(400, '压缩包内容不是有效的 base64'); }
    if (!buf || !buf.length) bad(400, '压缩包内容为空');
    let parsed;
    try { parsed = transfer.parsePack(buf); } catch (e) { bad(400, e.message || '题目包解析失败'); }
    const keepId = !!body.keepId;
    const overwrite = !!body.overwrite;
    const user = userName;
    const created = [];
    const skipped = [];
    const now = new Date().toISOString();
    for (const item of parsed.problems) {
      const data = normalizeProblem(item);
      if (!data.title) { skipped.push({ title: item.title || '(无标题)', reason: '缺少标题' }); continue; }
      if (keepId && item.id && /^[A-Za-z0-9_-]{1,20}$/.test(item.id)) {
        const exist = store.getProblem(item.id);
        if (exist && overwrite) {
          Object.assign(exist, data, { id: item.id, createdAt: exist.createdAt, updatedAt: now });
          created.push({ id: item.id, title: data.title, updated: true });
          continue;
        }
        if (exist) { skipped.push({ title: data.title, reason: '题目 ' + item.id + ' 已存在' }); continue; }
        store.state.problems.push({ id: item.id, ...data, createdAt: now, updatedAt: now });
        created.push({ id: item.id, title: data.title });
        continue;
      }
      const id = store.nextProblemId(problemIdPrefix(data.origin));
      store.state.problems.push({ id, ...data, createdAt: now, updatedAt: now });
      created.push({ id, title: data.title });
    }
    if (created.length) store.save('problems');
    notify.push(user, {
      type: 'import',
      title: '题目包导入完成',
      body: '新增/更新 ' + created.length + ' 题，跳过 ' + skipped.length + ' 题' +
        (parsed.warnings && parsed.warnings.length ? '，警告 ' + parsed.warnings.length + ' 条' : ''),
      link: '#/problems'
    });
    return json(res, { created, skipped, warnings: parsed.warnings || [] });
  }

  let m = /^\/api\/problems\/([A-Za-z0-9_-]+)(\/export)?$/.exec(p);
  if (m) {
    const id = m[1];
    const problem = store.getProblem(id);
    if (m[2] === '/export') {
      if (req.method !== 'GET') bad(405, '方法不允许');
      if (!problem || !visibleProblem(problem, me)) bad(404, '题目不存在');
      const buf = transfer.exportPack([problem]);
      const filename = 'ojq-problem-' + problem.id + '.zip';
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="' + filename + '"',
        'Content-Length': buf.length
      });
      return res.end(buf);
    }
    if (req.method === 'GET') {
      if (!problem || !visibleProblem(problem, me)) bad(404, '题目不存在');
      return json(res, me ? problem : publicProblem(problem));
    }
    if (req.method === 'PUT') {
      if (!problem) bad(404, '题目不存在');
      const body = await readJSON(req);
      const data = normalizeProblem(body);
      if (!data.title) bad(400, '题目标题不能为空');
      Object.assign(problem, data, { id, createdAt: problem.createdAt, updatedAt: new Date().toISOString() });
      store.save('problems');
      return json(res, { problem });
    }
    if (req.method === 'DELETE') {
      if (!problem) bad(404, '题目不存在');
      store.state.problems = store.state.problems.filter((x) => x.id !== id);
      store.save('problems');
      return json(res, { ok: true });
    }
  }

  if (p === '/api/submit' && req.method === 'POST') {
    const body = await readJSON(req);
    const problem = store.getProblem(String(body.problemId || ''));
    if (!problem) bad(400, '题目不存在');
    const lang = String(body.lang || '');
    if (!judge.LANGS[lang]) bad(400, '不支持的语言');
    const requestedStd = String(body.std || '');
    const standards = standardsFor(lang);
    if (!standards.some((s) => s.id === requestedStd)) bad(400, '不支持的编译标准: ' + requestedStd);
    const std = resolveStandard(lang, requestedStd);
    const code = safeString(body.code, 2 * 1024 * 1024);
    if (!code.trim()) bad(400, '代码不能为空');
    const overLimit = checkCodeLimit(problem, code);
    if (overLimit) bad(400, overLimit);
    const o2 = body.o2 !== false && (lang === 'c' || lang === 'cpp' || lang === 'c_clang' || lang === 'cpp_clang');
    const user = userName;
    if (judge.queueLength() > 60) bad(429, '判题队列已满，请稍后再提交');
    let listId = safeString(body.listId, 20);
    if (listId) {
      const list = store.state.lists.find((l) => l.id === listId);
      if (!list) listId = '';
    }
    const generated = generateSid();
    const sid = generated.sid;
    const sub = {
      sid,
      problemId: problem.id,
      user,
      lang,
      std,
      o2,
      code,
      listId,
      phase: 'queued',
      status: '',
      timeMs: 0,
      memoryKB: 0,
      score: 0,
      maxScore: 0,
      passCount: 0,
      totalCount: 0,
      cases: [],
      createdAt: new Date().toISOString()
    };
    store.state.submissions.push(sub);
    store.save('submissions');
    judge.enqueueSubmission(sub);
    return json(res, { sid }, 201);
  }

  if (p === '/api/run' && req.method === 'POST') {
    const body = await readJSON(req);
    const lang = String(body.lang || '');
    if (!judge.LANGS[lang]) bad(400, '不支持的语言');
    const requestedStd = String(body.std || '');
    const standards = standardsFor(lang);
    if (!standards.some((s) => s.id === requestedStd)) bad(400, '不支持的编译标准: ' + requestedStd);
    const std = resolveStandard(lang, requestedStd);
    const code = safeString(body.code, 2 * 1024 * 1024);
    if (!code.trim()) bad(400, '代码不能为空');
    let problem = null;
    if (body.problemId) {
      problem = store.getProblem(String(body.problemId));
      if (!problem) bad(400, '题目不存在');
    }
    const overLimit = checkCodeLimit(problem || { codeLimitKB: 600 }, code);
    if (overLimit) bad(400, overLimit);
    const customInput = typeof body.input === 'string' ? body.input : null;
    let runTests;
    if (customInput !== null && customInput !== undefined) {
      runTests = [{ input: customInput, custom: true, output: '' }];
    } else {
      const samples = problem ? (problem.samples || []) : [];
      runTests = samples.slice(0, 20).map((s) => ({ input: s.input, output: s.output }));
    }
    if (!runTests.length) bad(400, '没有可运行的样例，请输入自定义输入');
    const base = problem || { timeLimit: 2000, memoryLimit: 256, strictOutput: false };
    if (judge.queueLength() > 60) bad(429, '判题队列已满，请稍后再试');
    const o2 = body.o2 !== false && (lang === 'c' || lang === 'cpp' || lang === 'c_clang' || lang === 'cpp_clang');
    const result = await judge.runOnce({
      problem: { ...base, runTests },
      lang, std, o2, code
    });
    return json(res, result);
  }

  if (p === '/api/submissions' && req.method === 'GET') {
    const limit = Math.min(10000, Math.max(1, parseInt(url.searchParams.get('limit') || '2000', 10) || 2000));
    const problemId = url.searchParams.get('problemId') || '';
    const listId = url.searchParams.get('listId') || '';
    const user = url.searchParams.get('user') || '';
    let list = store.state.submissions.slice();
    if (problemId) list = list.filter((s) => s.problemId === problemId);
    if (listId) list = list.filter((s) => s.listId === listId);
    if (user) list = list.filter((s) => s.user === user);
    list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    return json(res, list.slice(0, limit).map(summaryOf));
  }

  if (p === '/api/submissions/clear' && req.method === 'POST') {
    const body = await readJSON(req);
    const confirm = safeString(body.confirm, 40).trim();
    if (confirm !== CLEAR_CONFIRM_WORD) bad(400, '确认词不正确，未执行清空');
    if (judge.queueLength() > 0) bad(409, '还有提交在判题队列中，请等判题结束后再清空');
    const scope = body.scope === 'user' ? 'user' : 'all';
    if (scope === 'all' && me.role !== 'admin') bad(403, '仅管理员可以清空全部用户的做题记录');
    const targetUser = userName;
    const before = store.state.submissions.length;
    if (scope === 'all') store.state.submissions = [];
    else store.state.submissions = store.state.submissions.filter((s) => s.user !== targetUser);
    const removed = before - store.state.submissions.length;
    store.save('submissions');
    try { ws.broadcast('', { reason: 'clear', removed: removed }); } catch (e) { /* 广播失败不影响结果 */ }
    return json(res, {
      ok: true,
      removed: removed,
      scope: scope,
      remaining: store.state.submissions.length,
      problems: store.state.problems.length
    });
  }

  m = /^\/api\/submissions\/([0-9A-Za-z]{14})$/.exec(p);
  if (m && req.method === 'GET') {
    const sub = store.state.submissions.find((s) => s.sid === m[1]);
    if (!sub) bad(404, '提交记录不存在');
    return json(res, sub);
  }

  m = /^\/api\/submissions\/([0-9A-Za-z]{14})\/rejudge$/.exec(p);
  if (m && req.method === 'POST') {
    const sub = store.state.submissions.find((s) => s.sid === m[1]);
    if (!sub) bad(404, '提交记录不存在');
    if (!store.getProblem(sub.problemId)) bad(400, '题目已不存在，无法重判');
    if (judge.queueLength() > 60) bad(429, '判题队列已满，请稍后再重判');
    judge.rejudge(sub);
    return json(res, { ok: true, sid: sub.sid });
  }

  if (p === '/api/rejudge' && req.method === 'POST') {
    const body = await readJSON(req);
    const problemId = safeString(body.problemId, 20);
    const status = safeString(body.status, 10);
    const limit = Math.min(500, Math.max(1, parseInt(body.limit, 10) || 200));
    const sids = Array.isArray(body.sids) ? body.sids.map(String) : [];
    let targets = store.state.submissions.slice();
    if (sids.length) targets = targets.filter((s) => sids.indexOf(s.sid) >= 0);
    if (problemId) targets = targets.filter((s) => s.problemId === problemId);
    if (status) targets = targets.filter((s) => s.status === status);
    targets = targets.filter((s) => s.phase === 'done' || s.phase === 'queued' || s.phase === 'se');
    targets.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    targets = targets.slice(-limit);
    const done = [];
    const missed = [];
    for (const s of targets) {
      if (!store.getProblem(s.problemId)) { missed.push(s.sid); continue; }
      judge.rejudge(s);
      done.push(s.sid);
    }
    const user = userName;
    if (done.length) {
      notify.push(user, {
        type: 'rejudge',
        title: '批量重判已开始',
        body: '共 ' + done.length + ' 条提交进入重判队列' + (missed.length ? '，' + missed.length + ' 条因题目缺失被跳过' : ''),
        link: '#/submissions'
      });
    }
    return json(res, { count: done.length, sids: done, skipped: missed });
  }

  if (p === '/api/lists' && req.method === 'GET') {
    return json(res, store.state.lists.filter((x) => visibleList(x, me)));
  }

  if (p === '/api/lists' && req.method === 'POST') {
    const body = await readJSON(req);
    const data = normalizeList(body, null);
    const now = new Date().toISOString();
    const list = { id: store.nextListId(), ...data, createdAt: now };
    store.state.lists.push(list);
    store.save('lists');
    return json(res, { list }, 201);
  }

  m = /^\/api\/lists\/([A-Za-z0-9_-]+)(\/export)?$/.exec(p);
  if (m) {
    const list = store.state.lists.find((l) => l.id === m[1]);
    if (!list || !visibleList(list, me)) bad(404, '题单不存在');
    if (req.method === 'GET' && !m[2]) {
      return json(res, list);
    }
    if (m[2] === '/export' && req.method === 'GET') {
      const subs = store.state.submissions
        .filter((s) => s.listId === list.id)
        .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
      const users = {};
      for (const s of subs) {
        if (!users[s.user]) users[s.user] = { submissions: [], problems: {} };
        users[s.user].submissions.push({
          sid: s.sid, problemId: s.problemId, lang: s.lang, std: s.std,
          status: s.status, phase: s.phase, timeMs: s.timeMs, memoryKB: s.memoryKB,
          score: s.score, maxScore: s.maxScore, passCount: s.passCount, totalCount: s.totalCount,
          createdAt: s.createdAt, code: s.code, compileError: s.compileError || '',
          cases: s.cases || []
        });
        const pr = users[s.user].problems[s.problemId] || (users[s.user].problems[s.problemId] = { submissions: 0, bestScore: 0, ac: false });
        pr.submissions++;
        if (s.phase === 'done') {
          pr.bestScore = Math.max(pr.bestScore, s.score || 0);
          if (s.status === 'ac') pr.ac = true;
        }
      }
      const data = {
        exportedAt: new Date().toISOString(),
        list: {
          id: list.id, name: list.name, mode: list.mode, scoring: list.scoring,
          description: list.description, problemIds: list.problemIds,
          start: list.start, end: list.end, freezeMinutes: list.freezeMinutes
        },
        problems: list.problemIds.map((id) => {
          const pr = store.getProblem(id);
          return pr ? { id: pr.id, title: pr.title, pointsTotal: (pr.tests || []).reduce((a, t) => a + (typeof t.points === 'number' ? t.points : 0), 0) } : { id };
        }),
        users
      };
      const body = JSON.stringify(data, null, 2);
      const filename = 'exam-' + list.id + '-' + Date.now() + '.json';
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="' + filename + '"',
        'Content-Length': Buffer.byteLength(body)
      });
      return res.end(body);
    }
    if (req.method === 'PUT') {
      const body = await readJSON(req);
      Object.assign(list, normalizeList(body, list));
      store.save('lists');
      return json(res, { list });
    }
    if (req.method === 'DELETE') {
      store.state.lists = store.state.lists.filter((l) => l.id !== list.id);
      store.save('lists');
      return json(res, { ok: true });
    }
  }

  if (p === '/api/notifications' && req.method === 'GET') {
    const user = userName;
    const limit = Math.min(200, Math.max(1, parseInt(url.searchParams.get('limit') || '50', 10) || 50));
    return json(res, notify.list(user, limit));
  }
  if (p === '/api/notifications/read' && req.method === 'POST') {
    const body = await readJSON(req);
    const user = userName;
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
    const changed = notify.markRead(user, ids);
    return json(res, { ok: true, changed, ...notify.list(user, 50) });
  }
  if (p === '/api/notifications/announce' && req.method === 'POST') {
    const body = await readJSON(req);
    const title = safeString(body.title, 120).trim();
    if (!title) bad(400, '公告标题不能为空');
    const item = notify.announce({
      title,
      body: safeString(body.body, 600),
      link: safeString(body.link, 300)
    });
    return json(res, { ok: true, id: item.id });
  }

  if (p === '/api/uploads' && req.method === 'POST') {
    const body = await readJSON(req, 12 * 1024 * 1024);
    const name = safeString(body.name, 200).trim();
    const raw = typeof body.data === 'string' ? body.data : '';
    if (!raw) bad(400, '缺少图片数据');
    const dm = /^data:image\/([a-z+]+);base64,/i.exec(raw);
    const b64 = dm ? raw.slice(dm[0].length) : raw;
    const byMime = { png: 'png', jpeg: 'jpg', jpg: 'jpg', gif: 'gif', webp: 'webp' };
    let ext = dm ? (byMime[dm[1].toLowerCase()] || '') : '';
    if (!ext) {
      const e = path.extname(name).toLowerCase().replace('.', '');
      ext = byMime[e === 'jpeg' ? 'jpg' : e] || '';
    }
    if (!ext) bad(400, '仅支持 png / jpg / gif / webp');
    let buf;
    try { buf = Buffer.from(b64, 'base64'); } catch (e) { bad(400, '图片数据无效'); }
    if (!buf || !buf.length) bad(400, '图片数据为空');
    if (buf.length > 4 * 1024 * 1024) bad(400, '图片超过 4 MB');
    const sigOk = (ext === 'png' && buf.slice(1, 4).toString() === 'PNG') ||
      (ext === 'jpg' && buf[0] === 0xFF && buf[1] === 0xD8) ||
      (ext === 'gif' && buf.slice(0, 3).toString() === 'GIF') ||
      (ext === 'webp' && buf.slice(0, 4).toString() === 'RIFF');
    if (!sigOk) bad(400, '图片内容与扩展名不符');
    const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 24);
    const filename = hash + '.' + ext;
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), buf);
    return json(res, { url: '/uploads/' + filename, size: buf.length }, 201);
  }

  m = /^\/api\/lists\/([A-Za-z0-9_-]+)\/clarifications$/.exec(p);
  if (m) {
    if (req.method === 'GET') {
      return json(res, { items: clarify.list(m[1], userName) });
    }
    if (req.method === 'POST') {
      const body = await readJSON(req);
      const item = clarify.ask(m[1], userName, safeString(body.question, 2000));
      ws.broadcast(m[1], { reason: 'clarify' });
      return json(res, { item }, 201);
    }
  }

  if (p === '/api/clarifications/answer' && req.method === 'POST') {
    const body = await readJSON(req);
    const item = clarify.answer(safeString(body.id, 40), safeString(body.answer, 4000),
      userName, !!body.isPublic);
    ws.broadcast(item.listId, { reason: 'clarify' });
    return json(res, { item });
  }

  m = /^\/api\/lists\/([A-Za-z0-9_-]+)\/announce$/.exec(p);
  if (m && req.method === 'POST') {
    const body = await readJSON(req);
    const item = clarify.announce(m[1], safeString(body.title, 200), safeString(body.body, 2000), userName);
    ws.broadcast(m[1], { reason: 'clarify' });
    return json(res, { item }, 201);
  }

  m = /^\/api\/lists\/([A-Za-z0-9_-]+)\/virtual$/.exec(p);
  if (m) {
    const list = store.state.lists.find((x) => x.id === m[1]);
    if (!list) bad(404, '题单不存在');
    if (req.method === 'POST') {
      const body = await readJSON(req);
      const user = userName;
      const minutes = Math.max(0, Math.min(24 * 60, parseInt(body.minutes, 10) || 0));
      if (!minutes) bad(400, '虚拟参赛时长无效');
      const start = Date.now();
      const end = start + minutes * 60000;
      if (!Array.isArray(list.virtuals)) list.virtuals = [];
      list.virtuals = list.virtuals.filter((v) => v.user !== user);
      list.virtuals.push({
        user,
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
        minutes,
        createdAt: new Date().toISOString()
      });
      store.save('lists');
      ws.broadcast(m[1], { reason: 'virtual' });
      return json(res, { virtual: list.virtuals.find((v) => v.user === user) });
    }
    if (req.method === 'DELETE') {
      const user = userName;
      list.virtuals = (list.virtuals || []).filter((v) => v.user !== user);
      store.save('lists');
      ws.broadcast(m[1], { reason: 'virtual' });
      return json(res, { ok: true });
    }
  }

  if (p === '/api/templates' && req.method === 'GET') {
    return json(res, store.state.templates);
  }
  if (p === '/api/templates' && req.method === 'PUT') {
    const body = await readJSON(req);
    const out = {};
    for (const k of Object.keys(judge.LANGS)) {
      if (typeof body[k] === 'string') out[k] = body[k].slice(0, 200000);
    }
    store.state.templates = { ...store.state.templates, ...out };
    store.save('templates');
    return json(res, store.state.templates);
  }

  if (p === '/api/drafts') {
    if (req.method === 'GET') {
      const user = userName;
      const problemId = url.searchParams.get('problemId') || '';
      const lang = url.searchParams.get('lang') || '';
      if (!problemId || !lang) bad(400, '缺少参数');
      const key = user + '|' + problemId + '|' + lang;
      return json(res, store.state.drafts[key] || null);
    }
    if (req.method === 'PUT') {
      const body = await readJSON(req);
      const user = userName;
      const problemId = safeString(body.problemId, 20);
      const lang = safeString(body.lang, 10);
      if (!problemId || !judge.LANGS[lang]) bad(400, '参数错误');
      const key = user + '|' + problemId + '|' + lang;
      store.state.drafts[key] = { code: safeString(body.code, 2 * 1024 * 1024), updatedAt: new Date().toISOString() };
      store.save('drafts');
      return json(res, { ok: true, updatedAt: store.state.drafts[key].updatedAt });
    }
  }

  if (p === '/api/cookies' && req.method === 'GET') {
    const out = {};
    for (const site of Object.keys(external.SITE_META)) {
      const item = store.state.cookies[site];
      out[site] = item ? {
        saved: true,
        savedAt: item.savedAt,
        source: item.source || 'manual',
        preview: (item.cookie || '').slice(0, 32) + ((item.cookie || '').length > 32 ? '…' : ''),
        length: (item.cookie || '').length
      } : { saved: false };
    }
    return json(res, out);
  }
  if (p === '/api/cookies' && req.method === 'PUT') {
    const body = await readJSON(req);
    const site = String(body.site || '');
    if (!external.SITE_META[site]) bad(400, '不支持的站点');
    const cookie = safeString(body.cookie, 30000).trim();
    if (!cookie) bad(400, 'Cookie 不能为空');
    store.state.cookies[site] = { cookie, savedAt: new Date().toISOString(), source: 'manual' };
    store.save('cookies');
    return json(res, { ok: true });
  }
  if (p === '/api/cookies/auto' && req.method === 'POST') {
    const body = await readJSON(req);
    const site = String(body.site || '');
    if (!external.SITE_META[site]) bad(400, '不支持的站点');
    const result = await external.autoCookies(site);
    return json(res, { ok: true, ...result });
  }

  if ((p === '/api/external/list/preview' || p === '/api/external/list/import') && req.method === 'POST') {
    const body = await readJSON(req);
    const site = String(body.site || 'pintia');
    if (!['pintia', 'nowcoder', 'luogu', 'vjudge'].includes(site)) bad(400, '外部题单导入目前支持 PTA、牛客、洛谷和 VJudge');
    const cookie = external.cookieFor(site);
    const headers = cookie ? { Cookie: cookie, Referer: external.SITE_META[site].home } : { Referer: external.SITE_META[site].home };
    try {
      const set = await external.fetchProblemSet(site, String(body.query || body.url || ''), headers);
      if (p.endsWith('/preview')) {
        return json(res, { ok: true, preview: external.previewProblemSet(set), usedCookie: !!cookie });
      }
      const result = importExternalSet(set, userName);
      return json(res, { ok: true, ...result });
    } catch (e) {
      bad(e.status || 502, e.message || (p.endsWith('/preview') ? '题单解析失败' : '题单导入失败'));
    }
  }

  if (p === '/api/external/fetch' && req.method === 'POST') {
    const body = await readJSON(req);
    const site = String(body.site || '');
    if (!external.SITE_META[site]) bad(400, '不支持的站点');
    const cookie = external.cookieFor(site);
    try {
      const data = await external.fetchProblem(site, String(body.query || ''), cookie);
      if (data && data.collection) {
        return json(res, { ok: true, collection: data.collection, usedCookie: !!cookie });
      }
      return json(res, { ok: true, problem: data, usedCookie: !!cookie });
    } catch (e) {
      bad(502, e.message || '拉取失败');
    }
  }

  bad(404, '接口不存在: ' + req.method + ' ' + p);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8'
};

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try { rel = decodeURIComponent(rel); } catch (e) { /* keep */ }
  const filePath = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!(filePath === PUBLIC_DIR || filePath.startsWith(PUBLIC_DIR + path.sep))) {
    return fail(res, 403, '禁止访问');
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return fail(res, 404, '文件不存在');
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'Content-Length': st.size
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

const UPLOAD_DIR = path.join(store.DATA_DIR, 'uploads');

function serveUpload(req, res, pathname) {
  const name = path.basename(pathname);
  if (!/^[A-Za-z0-9_-]+\.(png|jpe?g|gif|webp)$/i.test(name)) {
    return fail(res, 400, '非法的文件名');
  }
  const fp = path.join(UPLOAD_DIR, name);
  fs.stat(fp, (err, st) => {
    if (err || !st.isFile()) return fail(res, 404, '文件不存在');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000',
      'Content-Length': st.size
    });
    fs.createReadStream(fp).pipe(res);
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, url);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status >= 500) console.error('[api]', req.method, url.pathname, e);
      if (!res.headersSent) fail(res, status, e.message || '服务器内部错误');
    }
    return;
  }
  if (url.pathname.startsWith('/uploads/')) {
    serveUpload(req, res, url.pathname);
    return;
  }
  serveStatic(req, res, url.pathname);
}

function sandboxLine() {
  const st = judge.sandboxState();
  if (st.platform === 'win32') return 'Windows 本地进程判题（isolate 仅在 Linux 启用）';
  if (st.backend === 'isolate') {
    const v = st.isolate.version ? ' · isolate ' + st.isolate.version : '';
    return 'isolate 沙箱已启用' + v + (st.isolate.cgMode ? '（cgroup 限额）' : '（rlimit 限额）');
  }
  return '本机进程判题（isolate 不可用：' + (st.isolate.reason || '未知原因') + '）';
}

function main() {
  store.init();
  try {
    if (external.cleanLegacyPtaProblems()) console.log('[store] 已清理旧 PTA 题面中的 <br> 与重复样例段');
  } catch (e) { console.error('[store] 清理旧 PTA 题面失败:', e.message); }
  users.ensureSeed();
  ENV = detectEnv();
  judge.init(ENV);
  ws.startHeartbeat();

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error('[server]', e);
      try { if (!res.headersSent) fail(res, 500, '服务器内部错误'); } catch (e2) { /* ignore */ }
    });
  });

  server.on('upgrade', (req, socket) => ws.onUpgrade(req, socket));

  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.error('端口 ' + PORT + ' 已被占用。请关闭占用该端口的程序，或使用 PORT=其他端口 启动。');
    } else {
      console.error('[server]', e);
    }
    process.exit(1);
  });

  server.listen(PORT, HOST, async () => {
    writePidFile();
    console.log('');
    console.log('  OJqACM 本地 Online Judge 已启动');
    console.log('  ---------------------------------');
    console.log('  监听地址 : ' + HOST + ':' + PORT);
    console.log('  本机访问 : http://localhost:' + PORT);
    console.log('  访问范围 : 仅本机（局域网不可访问）');
    console.log('  平台     : ' + ENV.platform);
    console.log('  C        : ' + (ENV.compilers.c.ok ? ENV.compilers.c.version : '未检测到'));
    console.log('  C++      : ' + (ENV.compilers.cpp.ok ? ENV.compilers.cpp.version : '未检测到'));
    console.log('  Python   : ' + (ENV.compilers.python.ok ? ENV.compilers.python.version : '未检测到'));
    console.log('  Java     : ' + (ENV.compilers.java.ok ? ENV.compilers.java.version : '未检测到'));
    console.log('  Go       : ' + (ENV.compilers.go && ENV.compilers.go.ok ? ENV.compilers.go.version : '未检测到'));
    console.log('  ---------------------------------');
    console.log('  判题隔离 : ' + sandboxLine());
    console.log('  ---------------------------------');
    console.log('  按 Ctrl+C 停止服务');
    console.log('');
  });
}

main();
