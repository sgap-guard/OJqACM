// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 轻量多用户账号与会话（零依赖，只用 Node 内置 crypto）。
 *
 *  - 账号存放在 data/users.json：name / salt / hash / role / createdAt；
 *    密码用 scrypt 加盐哈希，任何接口都不返回 hash。
 *  - 会话只在内存中（Map<token, {name, expiresAt}>），服务重启后需要重新登录；
 *    浏览器通过 HttpOnly Cookie `ojq_sid` 携带 token。
 *  - 首个账号（默认 `user` / `user`，角色 admin）在空库时自动创建，README 说明如何修改密码。
 *  - 角色只区分「管理员能清空全部做题记录」，其余权限一致，属于基础多用户而非完整权限系统。
 */

const crypto = require('crypto');
const store = require('./store');

const SESSION_COOKIE = 'ojq_sid';
const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;
const KEY_LEN = 64;
const NAME_RE = /^[A-Za-z0-9_.\-\u4e00-\u9fa5]{1,32}$/;
const DEFAULT_NAME = 'user';
const DEFAULT_PASSWORD = 'user';

const sessions = new Map();

function sha(password, salt) {
  return crypto.scryptSync(String(password), salt, KEY_LEN).toString('hex');
}

function normalizeName(raw) {
  const name = String(raw == null ? '' : raw).trim();
  return NAME_RE.test(name) ? name : '';
}

function validPassword(raw) {
  const p = raw == null ? '' : String(raw);
  return p.length >= 1 && p.length <= 64 && p.trim() === p;
}

function findByToken(token) {
  const item = sessions.get(String(token || ''));
  if (!item) return null;
  if (item.expiresAt <= Date.now()) {
    sessions.delete(item.token);
    return null;
  }
  return item;
}

function publicUser(u) {
  if (!u) return null;
  return { name: u.name, role: u.role || 'user', aiAllowed: !!(u.role === 'admin' || u.aiAllowed), createdAt: u.createdAt || null };
}

function findUser(name) {
  return (store.state.users || []).find((u) => u.name === name) || null;
}

/** 首次启动（或账号表被清空）时建立默认账号。 */
function ensureSeed() {
  if (!Array.isArray(store.state.users)) store.state.users = [];
  if (!store.state.users.length) {
    const user = makeUser(DEFAULT_NAME, DEFAULT_PASSWORD, 'admin');
    store.state.users.push(user);
    store.save('users');
    console.log('[users] 已创建默认账号 ' + DEFAULT_NAME + ' / ' + DEFAULT_PASSWORD + '（请登录后在右上角账户菜单修改密码）');
  }
}

function makeUser(name, password, role) {
  const salt = crypto.randomBytes(16).toString('hex');
  const now = new Date().toISOString();
  return {
    name,
    salt,
    hash: sha(password, salt),
    role: role === 'admin' ? 'admin' : 'user',
    aiAllowed: role === 'admin',
    createdAt: now,
    updatedAt: now
  };
}

/** 创建账号；重名或参数非法时返回 { ok:false, error }。 */
function createUser(rawName, rawPassword, role) {
  const name = normalizeName(rawName);
  if (!name) return { ok: false, error: '用户名需为 1~32 位字母、数字、汉字、下划线或短横线' };
  if (!validPassword(rawPassword)) return { ok: false, error: '密码需为 1~64 位且首尾不能是空格' };
  if (findUser(name)) return { ok: false, error: '用户名已存在' };
  if ((store.state.users || []).length >= 500) return { ok: false, error: '账号数量已达上限（500）' };
  const user = makeUser(name, rawPassword, role);
  store.state.users.push(user);
  store.save('users');
  return { ok: true, user: publicUser(user) };
}

function verifyPassword(user, password) {
  if (!user || !user.salt || !user.hash) return false;
  let actual;
  try { actual = Buffer.from(sha(password, user.salt), 'hex'); } catch (e) { return false; }
  const expected = Buffer.from(user.hash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/** 登录成功返回 { ok:true, token, user }，失败只返回原因，不区分账号是否存在。 */
function login(rawName, rawPassword) {
  const name = String(rawName == null ? '' : rawName).trim();
  const user = findUser(name);
  if (!user || !verifyPassword(user, rawPassword)) {
    return { ok: false, error: '用户名或密码不正确' };
  }
  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.set(token, { token, name: user.name, expiresAt });
  return { ok: true, token, user: publicUser(user), expiresAt };
}

function logout(token) {
  if (!token) return false;
  return sessions.delete(String(token));
}

function userByToken(token) {
  const item = findByToken(token);
  if (!item) return null;
  const user = findUser(item.name);
  if (!user) { sessions.delete(item.token); return null; }
  return publicUser(user);
}

/** 修改自己的密码；成功后吊销该账号的其他会话（当前会话由调用方保留）。 */
function changePassword(name, oldPassword, nextPassword, keepToken) {
  const user = findUser(name);
  if (!user) return { ok: false, error: '账号不存在' };
  if (!verifyPassword(user, oldPassword)) return { ok: false, error: '原密码不正确' };
  if (!validPassword(nextPassword)) return { ok: false, error: '新密码需为 1~64 位且首尾不能是空格' };
  user.salt = crypto.randomBytes(16).toString('hex');
  user.hash = sha(nextPassword, user.salt);
  user.updatedAt = new Date().toISOString();
  store.save('users');
  for (const [token, item] of sessions) {
    if (item.name === user.name && token !== keepToken) sessions.delete(token);
  }
  return { ok: true };
}

function listAccounts() {
  return (store.state.users || []).map(publicUser).sort((a, b) => a.name.localeCompare(b.name));
}

function roleOf(name) {
  const user = findUser(name);
  return user ? (user.role || 'user') : '';
}

function isAiAllowed(name) {
  const user = findUser(name);
  return !!(user && (user.role === 'admin' || user.aiAllowed));
}

function setAiAllowed(name, allowed) {
  const user = findUser(name);
  if (!user) return { ok: false, error: '账号不存在' };
  if (user.role !== 'admin') {
    user.aiAllowed = !!allowed;
    user.updatedAt = new Date().toISOString();
    store.save('users');
  }
  return { ok: true, user: publicUser(user) };
}

function parseCookies(req) {
  const out = {};
  const raw = (req && req.headers && req.headers.cookie) || '';
  raw.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx < 0) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) return;
    try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
  });
  return out;
}

function cookieHeader(token, maxAgeMs) {
  const maxAge = Math.max(0, Math.floor((maxAgeMs == null ? SESSION_TTL_MS : maxAgeMs) / 1000));
  return SESSION_COOKIE + '=' + encodeURIComponent(token || '') + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + maxAge;
}

function clearCookieHeader() {
  return SESSION_COOKIE + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0';
}

module.exports = {
  SESSION_COOKIE,
  DEFAULT_NAME,
  DEFAULT_PASSWORD,
  ensureSeed,
  createUser,
  login,
  logout,
  userByToken,
  changePassword,
  listAccounts,
  roleOf,
  isAiAllowed,
  setAiAllowed,
  normalizeName,
  parseCookies,
  cookieHeader,
  clearCookieHeader,
  publicUser,
  findUser
};