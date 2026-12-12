'use strict';

const fs = require('fs');
const path = require('path');
const { DEFAULT_TEMPLATES, SEED_PROBLEMS } = require('./seed');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILES = ['problems', 'submissions', 'lists', 'templates', 'drafts', 'cookies', 'counters', 'config', 'notifications', 'clarifications', 'users'];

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
  if (freshProblems) {
    const now = new Date().toISOString();
    state.problems = SEED_PROBLEMS.map((p) => ({ ...p, createdAt: now, updatedAt: now }));
  }
  initialized = true;
  if (freshProblems) save('problems');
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

function nextProblemId() {
  let max = 0;
  for (const p of state.problems) {
    const m = /^A(\d+)$/.exec(p.id);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return 'A' + String(max + 1).padStart(4, '0');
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
