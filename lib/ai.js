// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 用户级 AI 模型配置与出题。
 * API Key 使用 AES-256-GCM 加密，主密钥来自 OJ_AI_MASTER_KEY 或 data/ai-master.key。
 * 另外保存带盐 SHA-256 指纹，仅用于显示“已保存 / 末尾 4 位”，不参与解密。
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const users = require('./users');
const judge = require('./judge');

const PROVIDERS = [
  { id: 'doubao', name: '豆包（火山方舟）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-1-6-250615' },
  { id: 'qwen', name: '千问（百炼）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'yuanbao', name: '元宝（腾讯混元）', baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1', model: 'hunyuan-turbos-latest' },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { id: 'qianfan', name: '千帆（百度）', baseUrl: 'https://qianfan.baidubce.com/v2', model: 'ernie-4.5-turbo-128k' },
  { id: 'kimi', name: 'Kimi（月之暗面）', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' }
];
const DIRECTIONS = ['基础语法', '数据结构', '基础算法', '图论', '动态规划', '字符串', '数学', '搜索', '高级数据结构', '综合'];
const MAX_REPLY = 200000;
let cachedMaster = null;

function providerOf(id) {
  return PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
}

function masterKey() {
  if (cachedMaster) return cachedMaster;
  const env = process.env.OJ_AI_MASTER_KEY || '';
  if (env) {
    cachedMaster = crypto.createHash('sha256').update(env).digest();
    return cachedMaster;
  }
  const fp = path.join(store.DATA_DIR, 'ai-master.key');
  try {
    if (fs.existsSync(fp)) {
      const raw = fs.readFileSync(fp);
      if (raw.length >= 32) { cachedMaster = raw.subarray(0, 32); return cachedMaster; }
    }
  } catch (e) { /* regenerate below */ }
  cachedMaster = crypto.randomBytes(32);
  fs.mkdirSync(store.DATA_DIR, { recursive: true });
  fs.writeFileSync(fp, cachedMaster, { mode: 0o600 });
  try { fs.chmodSync(fp, 0o600); } catch (e) { /* ignore */ }
  console.log('[ai] 已生成 data/ai-master.key（请备份；更换后已保存的 API Key 需要重填）');
  return cachedMaster;
}

function encryptSecret(value) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(masterKey(), salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return {
    v: 1,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

function decryptSecret(record) {
  if (!record || record.v !== 1) return '';
  const salt = Buffer.from(record.salt, 'base64');
  const key = crypto.scryptSync(masterKey(), salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf8');
}

function hashKey(value, salt) {
  return crypto.createHash('sha256').update(String(salt) + '\0' + String(value)).digest('hex');
}

function configOf(name) {
  const u = users.findUser(name);
  return u && u.ai ? u.ai : null;
}

function maskConfig(name) {
  const c = configOf(name);
  if (!c) {
    return { provider: 'doubao', model: PROVIDERS[0].model, baseUrl: PROVIDERS[0].baseUrl, temperature: 0.3, hasKey: false, keyHint: '' };
  }
  return {
    provider: c.provider || 'doubao',
    model: c.model || providerOf(c.provider).model,
    baseUrl: c.baseUrl || providerOf(c.provider).baseUrl,
    temperature: c.temperature == null ? 0.3 : c.temperature,
    hasKey: !!c.key,
    keyHint: c.keyHint || ''
  };
}

function allowed(name) { return users.isAiAllowed(name); }

function assertAllowed(name) {
  if (!allowed(name)) {
    const e = new Error('当前账号没有 AI 编题权限，请联系管理员开启');
    e.status = 403;
    throw e;
  }
}

function saveConfig(name, body) {
  assertAllowed(name);
  const user = users.findUser(name);
  if (!user) { const e = new Error('账号不存在'); e.status = 404; throw e; }
  const provider = providerOf(String(body.provider || ''));
  if (provider.id !== String(body.provider || 'doubao')) {
    const e = new Error('不支持的模型平台'); e.status = 400; throw e;
  }
  const model = String(body.model || provider.model).trim().slice(0, 200);
  const baseUrl = String(body.baseUrl || provider.baseUrl).trim().replace(/\/+$/, '').slice(0, 500);
  if (!/^https?:\/\//i.test(baseUrl)) { const e = new Error('BaseURL 必须是 http(s) 地址'); e.status = 400; throw e; }
  const old = user.ai || {};
  let key = old.key || null;
  let hashSalt = old.hashSalt || '';
  let keyHash = old.keyHash || '';
  let keyHint = old.keyHint || '';
  if (body.clearKey) {
    key = null; hashSalt = ''; keyHash = ''; keyHint = '';
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
    const raw = body.apiKey.trim();
    if (raw.length < 8 || raw.length > 500) { const e = new Error('API Key 长度不合法'); e.status = 400; throw e; }
    key = encryptSecret(raw);
    hashSalt = crypto.randomBytes(16).toString('hex');
    keyHash = hashKey(raw, hashSalt);
    keyHint = '****' + raw.slice(-4);
  }
  user.ai = {
    provider: provider.id,
    model,
    baseUrl,
    temperature: Math.max(0, Math.min(2, Number(body.temperature == null ? 0.3 : body.temperature) || 0)),
    key, hashSalt, keyHash, keyHint,
    updatedAt: new Date().toISOString()
  };
  store.save('users');
  return maskConfig(name);
}

function effectiveConfig(name, body, requireKey) {
  const saved = maskConfig(name);
  const c = Object.assign({}, saved, body || {});
  c.provider = providerOf(String(c.provider || 'doubao')).id;
  c.model = String(c.model || providerOf(c.provider).model).trim();
  c.baseUrl = String(c.baseUrl || providerOf(c.provider).baseUrl).trim().replace(/\/+$/, '');
  c.temperature = Math.max(0, Math.min(2, Number(c.temperature == null ? 0.3 : c.temperature) || 0));
  let key = '';
  if (typeof body.apiKey === 'string' && body.apiKey.trim()) key = body.apiKey.trim();
  else {
    const raw = configOf(name);
    if (raw && raw.key) key = decryptSecret(raw.key);
  }
  if (requireKey && !key) { const e = new Error('尚未保存 API Key'); e.status = 400; throw e; }
  c.apiKey = key;
  return c;
}

function endpoint(baseUrl) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  return /\/chat\/completions$/i.test(base) ? base : base + '/chat/completions';
}

async function chat(cfg, messages, maxTokens, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 60000);
  try {
    const r = await fetch(endpoint(cfg.baseUrl), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.apiKey },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: cfg.temperature == null ? 0.3 : cfg.temperature,
        max_tokens: maxTokens || 1200
      }),
      signal: ctrl.signal
    });
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) { /* ignore */ }
    if (!r.ok) {
      const msg = (data && (data.error && (data.error.message || data.error.code) || data.message)) || text.slice(0, 500) || ('HTTP ' + r.status);
      const e = new Error('模型请求失败：' + msg); e.status = 502; throw e;
    }
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    return String(content == null ? '' : content);
  } catch (e) {
    if (e && e.name === 'AbortError') { const x = new Error('模型请求超时'); x.status = 504; throw x; }
    throw e;
  } finally { clearTimeout(timer); }
}

async function testConnection(name, body) {
  assertAllowed(name);
  const cfg = effectiveConfig(name, body, true);
  const reply = await chat(cfg, [{ role: 'user', content: '只回复 OK' }], 8, 30000);
  return { ok: true, reply: String(reply || '').slice(0, 80), provider: cfg.provider, model: cfg.model };
}

function extractJson(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON 题目数据');
  return JSON.parse(s.slice(start, end + 1));
}

function cleanCode(code) {
  return String(code || '').replace(/^```[A-Za-z+#]*\s*/i, '').replace(/\s*```$/i, '').trim();
}

async function verifyWithJudge(generated) {
  const ref = generated.reference || {};
  const lang = ['cpp', 'c', 'python', 'java'].indexOf(ref.language) >= 0 ? ref.language : 'cpp';
  const code = cleanCode(ref.code);
  if (!code) throw new Error('模型没有提供参考程序，无法验证测试点');
  const tests = generated.tests.map((t) => ({ input: String(t.input || ''), output: String(t.output || ''), points: 5 }));
  const problem = {
    id: 'AI-VERIFY',
    title: generated.title || 'AI 题目',
    timeLimit: 2000,
    memoryLimit: 256,
    stackLimitKB: 0,
    tests,
    runTests: tests,
    samples: [],
    judgeType: 'normal',
    strictOutput: false,
    specialJudge: null
  };
  const std = lang === 'cpp' ? 'gnu++17' : lang === 'java' ? '17' : '';
  const result = await judge.runOnce({ problem, lang, std, code, o2: false });
  if (!result || result.ok === false) throw new Error('参考程序编译失败：' + ((result && result.compileError) || '未知错误'));
  const bad = (result.cases || []).find((c) => c.status !== 'ac' && c.status !== 'ok');
  if (bad) throw new Error('参考程序未通过测试点 ' + (bad.index || (result.cases.indexOf(bad) + 1)) + '：' + (bad.status || 'WA'));
  return { backend: result.judgedBy || '', count: tests.length };
}

async function generateTests(name, body) {
  assertAllowed(name);
  const cfg = effectiveConfig(name, {}, true);
  const p = (body && body.problem) || {};
  const title = String(p.title || '未命名题目').slice(0, 200);
  const description = String(p.description || '').slice(0, 20000);
  const inputFormat = String(p.inputFormat || '').slice(0, 5000);
  const outputFormat = String(p.outputFormat || '').slice(0, 5000);
  const samples = Array.isArray(p.samples) ? p.samples.slice(0, 5).map(function (x) {
    return { input: String(x.input || '').slice(0, 20000), output: String(x.output || '').slice(0, 20000) };
  }) : [];
  const custom = String((body && body.custom) || '').trim().slice(0, 200);
  if (!title.trim() || !description.trim()) throw new Error('题目缺少标题或题面，无法生成测试点');
  const system = '你是严谨的中文算法竞赛出题人。只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。';
  const user = [
    '请为下面已有题目生成恰好 20 个测试点，并给出一个能通过全部测试点的 C++17 参考程序。',
    '题目：' + title,
    '题面：' + description,
    inputFormat ? '输入格式：' + inputFormat : '',
    outputFormat ? '输出格式：' + outputFormat : '',
    samples.length ? '已有样例：' + JSON.stringify(samples) : '',
    custom ? '补充要求：' + custom : '',
    '输出 JSON 字段：tests（数组，恰好20项，每项 {input, output}）；reference（{language:"cpp", code:"完整 C++17 参考程序，从 stdin 读入并输出标准答案"}）。',
    '测试点要覆盖普通值、边界值、极限值；输入输出均用字符串保存，末尾带换行。',
    '不要输出 JSON 外的任何文字。'
  ].filter(Boolean).join('\n');
  const text = await chat(cfg, [{ role: 'system', content: system }, { role: 'user', content: user }], 16000, 120000);
  const data = extractJson(text);
  if (!data || !Array.isArray(data.tests) || data.tests.length !== 20) throw new Error('模型返回的不是 20 个测试点');
  const tests = data.tests.map(function (t, i) {
    return {
      input: String(t && t.input == null ? '' : t.input),
      output: String(t && t.output == null ? '' : t.output),
      points: 5,
      index: i + 1
    };
  });
  if (tests.some(function (t) { return !t.input && !t.output; })) throw new Error('模型返回了空测试点');
  const generated = {
    title: title,
    tests: tests,
    reference: data.reference || {}
  };
  const verification = await verifyWithJudge(generated);
  return {
    ok: true,
    tests: tests.map(function (t) { return { input: t.input, output: t.output, points: 5 }; }),
    samples: tests.slice(0, 2).map(function (t) { return { input: t.input, output: t.output, note: 'AI 生成样例' }; }),
    verification: verification,
    provider: cfg.provider,
    model: cfg.model
  };
}

async function generateProblem(name, body) {
  assertAllowed(name);
  const cfg = effectiveConfig(name, {}, true);
  const direction = String(body.direction || '综合').slice(0, 40);
  const custom = String(body.customDirection || '').trim().slice(0, 100);
  const stars = Math.max(0, Math.min(5, Math.round(Number(body.difficultyStars) || 0)));
  const system = '你是严谨的中文算法竞赛出题人。只输出一个 JSON 对象，不要 Markdown 代码围栏，不要解释。';
  const user = [
    '请生成一道原创算法题。',
    '方向：' + direction + (custom ? '；补充方向：' + custom : ''),
    '难度：' + stars + ' 星（0 最简单，5 最难）。',
    '必须包含基础知识点与基础/拔高算法，避免与常见入门题简单重复。',
    '输出 JSON 字段：title, description, inputFormat, outputFormat, hint, tags(数组), knowledge(数组), difficultyStars(0-5), tests(数组，恰好20项，每项 {input, output})。',
    '输入输出均用字符串保存，末尾带换行；20 个测试点要覆盖普通值、边界值、极限值。',
    '再输出 reference：{language:"cpp", code:"完整 C++17 参考程序，从 stdin 读入并输出标准答案"}。',
    '描述与格式用 Markdown；不要在 JSON 外写任何文字。'
  ].join('\n');
  const text = await chat(cfg, [{ role: 'system', content: system }, { role: 'user', content: user }], 16000, 120000);
  const data = extractJson(text);
  if (!data.title || !Array.isArray(data.tests) || data.tests.length !== 20) throw new Error('模型返回的题目缺少标题或不是 20 个测试点');
  const tests = data.tests.slice(0, 20).map((t) => ({ input: String(t.input == null ? '' : t.input), output: String(t.output == null ? '' : t.output), points: 5 }));
  if (tests.some((t) => !t.input && !t.output)) throw new Error('存在空测试点');
  const generated = {
    title: String(data.title || '').slice(0, 200),
    description: String(data.description || ''),
    inputFormat: String(data.inputFormat || ''),
    outputFormat: String(data.outputFormat || ''),
    hint: String(data.hint || ''),
    tags: Array.isArray(data.tags) ? data.tags.map(String).slice(0, 20) : [],
    knowledge: Array.isArray(data.knowledge) ? data.knowledge.map(String).slice(0, 20) : [],
    difficultyStars: stars,
    samples: tests.slice(0, 2).map((t) => ({ input: t.input, output: t.output, note: 'AI 样例' })),
    tests,
    reference: data.reference || {}
  };
  const verification = await verifyWithJudge(generated);
  delete generated.reference;
  return { ok: true, problem: generated, verification, provider: cfg.provider, model: cfg.model };
}

module.exports = {
  PROVIDERS, DIRECTIONS, allowed, assertAllowed, maskConfig, saveConfig,
  testConnection, generateProblem, generateTests, encryptSecret, decryptSecret, hashKey
};