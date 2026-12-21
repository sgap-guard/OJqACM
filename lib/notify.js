// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 站内通知。
 *
 * 结构：data/notifications.json 里一个数组，每条：
 *   { id, user, type, title, body, link, read, readers, createdAt }
 *   - user 为空字符串表示「公告」：所有人可见，已读状态记录在 readers 用户名数组里；
 *   - user 为具体用户名表示「个人通知」：判题完成、重判完成、导入结果等。
 *
 * 不做系统推送（没有邮件/短信/IM），只做页面内的通知中心 + 未读计数，符合本地题库定位。
 */

const store = require('./store');

const MAX_ITEMS = 500;
const MAX_PER_USER = 200;

function nowIso() {
  return new Date().toISOString();
}

function nextId() {
  return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function all() {
  if (!Array.isArray(store.state.notifications)) store.state.notifications = [];
  return store.state.notifications;
}

function isAnnouncement(item) {
  return !item.user;
}

function isUnread(item, user) {
  if (isAnnouncement(item)) {
    const readers = Array.isArray(item.readers) ? item.readers : [];
    return readers.indexOf(user) < 0;
  }
  return !item.read;
}

function prune(items) {
  if (items.length <= MAX_ITEMS) return items;
  // 超过总量上限时，优先删除最早的、已读的个人通知
  const sorted = items.slice().sort(function (a, b) {
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });
  const keep = [];
  const drop = [];
  for (const it of sorted) {
    if (keep.length + (sorted.length - drop.length - keep.length) > MAX_ITEMS && it.read) drop.push(it);
    else keep.push(it);
  }
  return (drop.length ? keep : sorted.slice(-MAX_ITEMS));
}

function trimPerUser(items, user) {
  if (!user) return items;
  const mine = items.filter(function (x) { return x.user === user; });
  if (mine.length <= MAX_PER_USER) return items;
  const dropIds = mine.slice(0, mine.length - MAX_PER_USER).map(function (x) { return x.id; });
  return items.filter(function (x) { return dropIds.indexOf(x.id) < 0; });
}

function persist() {
  store.state.notifications = trimPerUser(prune(all()), '');
  store.save('notifications');
}

/**
 * 推一条通知。
 * @param {string} user 目标用户；空串表示公告
 * @param {{type?:string,title:string,body?:string,link?:string}} payload
 */
function push(user, payload) {
  const p = payload || {};
  const item = {
    id: nextId(),
    user: String(user || ''),
    type: String(p.type || 'info').slice(0, 20),
    title: String(p.title || '通知').slice(0, 120),
    body: String(p.body || '').slice(0, 600),
    link: String(p.link || '').slice(0, 300),
    read: false,
    readers: [],
    createdAt: nowIso()
  };
  const items = all();
  items.push(item);
  persist();
  return item;
}

/**
 * 列出某用户可见的通知（个人 + 公告），未读在前、时间倒序。
 */
function list(user, limit) {
  const u = String(user || '');
  const max = Math.max(1, Math.min(200, Number(limit) || 50));
  const items = all().filter(function (x) { return isAnnouncement(x) || x.user === u; });
  items.sort(function (a, b) {
    const ua = isUnread(a, u) ? 1 : 0;
    const ub = isUnread(b, u) ? 1 : 0;
    if (ua !== ub) return ub - ua;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
  return {
    items: items.slice(0, max).map(function (x) {
      return {
        id: x.id,
        type: x.type,
        title: x.title,
        body: x.body,
        link: x.link,
        announcement: isAnnouncement(x),
        unread: isUnread(x, u),
        createdAt: x.createdAt
      };
    }),
    unread: items.filter(function (x) { return isUnread(x, u); }).length,
    total: items.length
  };
}

/**
 * 标记已读。ids 为空表示把该用户所有可见通知标记已读。
 */
function markRead(user, ids) {
  const u = String(user || '');
  const wanted = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null;
  let changed = 0;
  for (const item of all()) {
    const visible = isAnnouncement(item) || item.user === u;
    if (!visible) continue;
    if (wanted && !wanted.has(item.id)) continue;
    if (isAnnouncement(item)) {
      const readers = Array.isArray(item.readers) ? item.readers : [];
      if (readers.indexOf(u) < 0) { readers.push(u); item.readers = readers.slice(-500); changed++; }
    } else if (!item.read) {
      item.read = true;
      changed++;
    }
  }
  if (changed) store.save('notifications');
  return changed;
}

/** 发公告（所有人可见）。 */
function announce(payload) {
  return push('', Object.assign({ type: 'announce' }, payload || {}));
}

module.exports = { push, list, markRead, announce, isUnread };