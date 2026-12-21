// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 比赛澄清（Clarification / 提问与公告）。
 *
 * 数据：data/clarifications.json，一条记录：
 *   { id, listId, user, question, answer, answeredBy, answeredAt, isPublic, createdAt }
 *   - 提问：考生针对某个题单发问；
 *   - 回答：出题人回答，可设为「公开」（所有人可见）或仅提问者可见；
 *   - 公告：listId 为空、user 为 '^announce' 的记录，所有人可见。
 *
 * 回答后会给提问者发一条站内通知（复用 lib/notify.js）。
 */

const store = require('./store');
const notify = require('./notify');

const ANNOUNCE_USER = '^announce';

function all() {
  if (!Array.isArray(store.state.clarifications)) store.state.clarifications = [];
  return store.state.clarifications;
}

function nextId() {
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function isAnnouncement(item) {
  return item.user === ANNOUNCE_USER;
}

/** 某用户在某题单可见的澄清：公开回答 + 自己的提问 + 该题单公告。 */
function list(listId, user) {
  const u = String(user || '');
  const items = all().filter(function (x) {
    if (!listId) return isAnnouncement(x);
    if (x.listId !== listId) return false;
    return isAnnouncement(x) || x.user === u || (x.answer && x.isPublic);
  });
  items.sort(function (a, b) { return String(a.createdAt).localeCompare(String(b.createdAt)); });
  return items.map(function (x) {
    return {
      id: x.id,
      listId: x.listId,
      user: isAnnouncement(x) ? '公告' : x.user,
      question: x.question,
      answer: x.answer || '',
      answeredBy: x.answeredBy || '',
      answeredAt: x.answeredAt || '',
      isPublic: !!x.isPublic,
      announcement: isAnnouncement(x),
      mine: isAnnouncement(x) ? false : x.user === u,
      createdAt: x.createdAt
    };
  });
}

function ask(listId, user, question) {
  const q = String(question || '').trim();
  if (!q) throw new Error('提问内容不能为空');
  const item = {
    id: nextId(),
    listId: String(listId || ''),
    user: String(user || '玩家').slice(0, 32),
    question: q.slice(0, 2000),
    answer: '',
    answeredBy: '',
    answeredAt: '',
    isPublic: false,
    createdAt: new Date().toISOString()
  };
  all().push(item);
  store.save('clarifications');
  return item;
}

function answer(id, text, by, isPublic) {
  const item = all().find(function (x) { return x.id === id; });
  if (!item) throw new Error('澄清不存在');
  const a = String(text || '').trim();
  if (!a) throw new Error('回答内容不能为空');
  item.answer = a.slice(0, 4000);
  item.answeredBy = String(by || '出题人').slice(0, 32);
  item.answeredAt = new Date().toISOString();
  item.isPublic = !!isPublic;
  store.save('clarifications');
  if (!isAnnouncement(item)) {
    notify.push(item.user, {
      type: 'clarify',
      title: '你的提问已回复' + (item.isPublic ? '（公开）' : ''),
      body: item.question.slice(0, 80) + ' → ' + item.answer.slice(0, 80),
      link: '#/list/' + item.listId
    });
  }
  return item;
}

function announce(listId, title, body, by) {
  const t = String(title || '').trim();
  if (!t) throw new Error('公告标题不能为空');
  const item = {
    id: nextId(),
    listId: String(listId || ''),
    user: ANNOUNCE_USER,
    question: t.slice(0, 200),
    answer: String(body || '').slice(0, 2000),
    answeredBy: String(by || '出题人').slice(0, 32),
    answeredAt: new Date().toISOString(),
    isPublic: true,
    createdAt: new Date().toISOString()
  };
  all().push(item);
  store.save('clarifications');
  notify.announce({ title: '比赛公告：' + item.question, body: item.answer, link: listId ? '#/list/' + listId : '#/lists' });
  return item;
}

module.exports = { list, ask, answer, announce, isAnnouncement };