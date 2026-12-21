// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

const fs = require('fs');
const path = require('path');
const {
  DEFAULT_TEMPLATES,
  SEED_PROBLEMS,
  SEED_LISTS,
  LEGACY_SEED_IDS,
  SEED_VERSION
} = require('./seed');
const submissionId = require('./submission-id');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILES = ['problems', 'submissions', 'lists', 'templates', 'drafts', 'cookies', 'counters', 'config', 'notifications', 'clarifications', 'users'];
const LEGACY_ID_SET = new Set(LEGACY_SEED_IDS);

const state = {
  problems: [],
  submissions: [],
  lists: [],
  templates: { ...DEFAULT_TEMPLATES },
  drafts: {},
  cookies: {},
  counters: {},
  config: {},
  notifications: [],
  clarifications: [],
  users: []
};

let initialized = false;
let freshProblems = false;

function cloneProblem(p, now) {
  return { ...JSON.parse(JSON.stringify(p)), createdAt: now, updatedAt: now };
}

function cloneList(l, now) {
  return { ...JSON.parse(JSON.stringify(l)), createdAt: now, updatedAt: now };
}

function seedProblemData(now) {
  return SEED_PROBLEMS.map((p) => cloneProblem(p, now));
}

function seedListData(now) {
  return SEED_LISTS.map((l) => cloneList(l, now));
}

function isLegacyDefault() {
  return state.problems.length === LEGACY_SEED_IDS.length &&
    state.problems.every((p) => LEGACY_ID_SET.has(p.id));
}

function hasLegacyReferences() {
  const submissions = Array.isArray(state.submissions) ? state.submissions : [];
  if (submissions.some((s) => s && LEGACY_ID_SET.has(s.problemId))) return true;
  const lists = Array.isArray(state.lists) ? state.lists : [];
  if (lists.some((l) => (l.problemIds || []).some((id) => LEGACY_ID_SET.has(id)))) return true;
  const drafts = state.drafts && typeof state.drafts === 'object' ? state.drafts : {};
  return Object.keys(drafts).some((key) => LEGACY_SEED_IDS.some((id) => key.indexOf('|' + id + '|') >= 0));
}

const ALGORITHM_SEED_RE = /^B\d{4}$/;

function isSeedAlgorithmProblem(p) {
  return !!p && ALGORITHM_SEED_RE.test(p.id) && p.source === '基本算法与拔高算法';
}

/**
 * 内置算法题单升级时同步已有 B 题与 S0002 的题面/测试点。
 * 只覆盖来源仍是内置算法题单的记录，避免覆盖用户自建的 B 题。
 */
function updateAlgorithmSeedData(now) {
  let changedProblems = false;
  let changedLists = false;
  const index = new Map(state.problems.map((p, i) => [p.id, i]));
  for (const p of SEED_PROBLEMS) {
    if (!isSeedAlgorithmProblem(p)) continue;
    const i = index.get(p.id);
    if (i === undefined) continue;
    if (!isSeedAlgorithmProblem(state.problems[i])) continue;
    state.problems[i] = cloneProblem(p, now);
    changedProblems = true;
  }
  const seedList = SEED_LISTS.find((l) => l.id === 'S0002');
  if (seedList) {
    const i = state.lists.findIndex((l) => l.id === 'S0002');
    if (i >= 0) {
      const old = state.lists[i];
      const next = cloneList(seedList, now);
      next.start = old.start || '';
      next.end = old.end || '';
      next.freezeMinutes = old.freezeMinutes || 0;
      next.createdAt = old.createdAt || next.createdAt;
      state.lists[i] = next;
      changedLists = true;
    }
  }
  return { changedProblems, changedLists };
}

/** 合并新的内置题与题单；已有同 ID 题/题单保留用户修改。 */
function mergeSeededData(now) {
  let changedProblems = false;
  let changedLists = false;
  const problemIds = new Set(state.problems.map((p) => p.id));
  for (const p of SEED_PROBLEMS) {
    if (!problemIds.has(p.id)) {
      state.problems.push(cloneProblem(p, now));
      problemIds.add(p.id);
      changedProblems = true;
    }
  }
  const listIds = new Set(state.lists.map((l) => l.id));
  for (const l of SEED_LISTS) {
    if (!listIds.has(l.id)) {
      state.lists.push(cloneList(l, now));
      listIds.add(l.id);
      changedLists = true;
    }
  }
  return { changedProblems, changedLists };
}

function init() {
  if (initialized) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(path.join(DATA_DIR, 'runs'), { recursive: true });
  freshProblems = !fs.existsSync(path.join(DATA_DIR, 'problems.json'));
  for (const name of FILES) {
    const fp = path.join(DATA_DIR, name + '.json');
    try {
      if (fs.existsSync(fp)) {
        const raw = fs.readFileSync(fp, 'utf8');
        if (raw.trim()) state[name] = JSON.parse(raw);
      }
    } catch (e) {
      console.error('[store] 读取 ' + name + '.json 失败:', e.message);
    }
  }
  if (!state.templates || typeof state.templates !== 'object' || !state.templates.c) {
    state.templates = { ...DEFAULT_TEMPLATES };
  }
  if (!Array.isArray(state.problems)) state.problems = [];
  if (!Array.isArray(state.lists)) state.lists = [];
  if (!Array.isArray(state.submissions)) state.submissions = [];
  if (!Array.isArray(state.notifications)) state.notifications = [];
  if (!state.drafts || typeof state.drafts !== 'object') state.drafts = {};
  if (!state.config || typeof state.config !== 'object' || Array.isArray(state.config)) state.config = {};

  // 旧版 12 位提交号已弃用。加载到旧数据时直接忽略提交与关联通知，
  // 并清空旧计数器；新提交只接受 14 位 Base62。
  let changedSubmissions = false;
  let changedNotifications = false;
  let changedCounters = false;
  const beforeSidCount = state.submissions.length;
  state.submissions = state.submissions.filter((s) => s && submissionId.isSubmissionCode(s.sid));
  if (state.submissions.length !== beforeSidCount) {
    state.notifications = state.notifications.filter((n) => {
      const m = /(?:^|\/)submission\/([A-Za-z0-9_-]+)/.exec(String((n && n.link) || ''));
      return !m || submissionId.isSubmissionCode(m[1]);
    });
    state.counters = {};
    changedSubmissions = true;
    changedNotifications = true;
    changedCounters = true;
  }

  const now = new Date().toISOString();
  let changedProblems = false;
  let changedLists = false;

  if (!state.problems.length) {
    state.problems = seedProblemData(now);
    changedProblems = true;
  }
  if (!state.lists.length) {
    state.lists = seedListData(now);
    changedLists = true;
  }

  // 旧默认题库（恰好只有 L0001–L0005）且没有提交/草稿/题单引用时，
  // 视为可替换的示例数据；否则只合并新题，避免删除用户数据。
  if (isLegacyDefault() && !hasLegacyReferences()) {
    state.problems = seedProblemData(now);
    state.lists = seedListData(now);
    changedProblems = true;
    changedLists = true;
  } else {
    const merged = mergeSeededData(now);
    changedProblems = changedProblems || merged.changedProblems;
    changedLists = changedLists || merged.changedLists;
  }

  let changedConfig = false;
  if (state.config.seedVersion !== SEED_VERSION) {
    // 内置算法题单/题面随种子版本升级；S0002 的时间配置保留。
    const synced = updateAlgorithmSeedData(now);
    changedProblems = changedProblems || synced.changedProblems;
    changedLists = changedLists || synced.changedLists;
    state.config.seedVersion = SEED_VERSION;
    changedConfig = true;
  }

  initialized = true;
  if (changedProblems) save('problems');
  if (changedLists) save('lists');
  if (changedSubmissions) save('submissions');
  if (changedNotifications) save('notifications');
  if (changedCounters) {
    // 旧 counters.json 可能由 root 创建；清理失败不能阻断服务启动。
    try { save('counters'); } catch (e) { console.error('[store] 清空旧 counters.json 失败:', e.message); }
  }
  if (changedConfig) save('config');
  save('templates');
}

function save(name) {
  if (!FILES.includes(name)) throw new Error('unknown store file: ' + name);
  const fp = path.join(DATA_DIR, name + '.json');
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state[name], null, 2), 'utf8');
  fs.renameSync(tmp, fp);
}

function getProblem(id) {
  return state.problems.find((p) => p.id === id) || null;
}

function nextProblemId(prefix) {
  const head = /^[A-Z]$/.test(String(prefix || '')) ? String(prefix) : 'A';
  let max = 0;
  const re = new RegExp('^' + head + '(\\d+)$');
  for (const p of state.problems) {
    const m = re.exec(p.id);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return head + String(max + 1).padStart(4, '0');
}

function nextListId() {
  let max = 0;
  for (const l of state.lists) {
    const m = /^S(\d+)$/.exec(l.id);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return 'S' + String(max + 1).padStart(4, '0');
}

module.exports = {
  DATA_DIR,
  state,
  init,
  save,
  getProblem,
  nextProblemId,
  nextListId,
  isFresh: () => freshProblems
};