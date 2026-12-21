// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 极简 WebSocket 服务端（RFC 6455 子集，零依赖）。
 *
 * 只做本项目需要的部分：
 *   - 握手（Sec-WebSocket-Accept）；
 *   - 解析客户端帧（必须带 mask），支持文本帧 / ping / pong / close；
 *   - 发送服务端帧（不 mask），支持文本与 ping；
 *   - 心跳保活；
 *   - 按 listId 订阅，只广播「数据已变化」的信号。
 *
 * 榜单算法仍在前端（`views-exam.js` 的 computeStandings），这里只负责通知客户端
 * 「该刷新了」，避免服务端与前端出现两套算法。
 */

const crypto = require('crypto');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME = 1024 * 1024;
const HEARTBEAT_MS = 30000;

const clients = new Set();
let timer = null;

function acceptValue(key) {
  return crypto.createHash('sha1').update(String(key || '') + GUID).digest('base64');
}

function encodeFrame(payload, opcode) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload || ''), 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  header[0] = 0x80 | (opcode == null ? 0x1 : opcode);
  return Buffer.concat([header, data]);
}

function send(client, payload, opcode) {
  try {
    client.socket.write(encodeFrame(payload, opcode));
  } catch (e) {
    drop(client);
  }
}

function drop(client) {
  clients.delete(client);
  client.alive = false;
  try { client.socket.destroy(); } catch (e) { /* ignore */ }
}

function closeFrame(client) {
  send(client, Buffer.from([0x03, 0xe8]), 0x8);
  drop(client);
}

function handleMessage(client, text) {
  let msg;
  try { msg = JSON.parse(text); } catch (e) { return; }
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'subscribe') {
    client.listId = String(msg.listId || '').slice(0, 40);
    send(client, JSON.stringify({ type: 'subscribed', listId: client.listId }));
  } else if (msg.type === 'unsubscribe') {
    client.listId = '';
  } else if (msg.type === 'ping') {
    send(client, JSON.stringify({ type: 'pong', at: Date.now() }));
  }
}

function onData(client, chunk) {
  client.buf = Buffer.concat([client.buf, chunk]);
  for (;;) {
    const b = client.buf;
    if (b.length < 2) return;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f;
    let offset = 2;
    if (len === 126) {
      if (b.length < 4) return;
      len = b.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (b.length < 10) return;
      const big = b.readBigUInt64BE(2);
      if (big > BigInt(MAX_FRAME)) { drop(client); return; }
      len = Number(big);
      offset = 10;
    }
    if (len > MAX_FRAME) { drop(client); return; }
    const maskLen = masked ? 4 : 0;
    if (b.length < offset + maskLen + len) return;
    const mask = masked ? b.slice(offset, offset + 4) : null;
    const payload = Buffer.from(b.slice(offset + maskLen, offset + maskLen + len));
    if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    client.buf = b.slice(offset + maskLen + len);

    if (opcode === 0x8) { closeFrame(client); return; }
    if (opcode === 0x9) { send(client, payload, 0xA); continue; }
    if (opcode === 0xA) { client.alive = true; continue; }
    if (opcode === 0x1 || opcode === 0x2) {
      if (!fin) continue; // 分片帧不支持，忽略半包
      handleMessage(client, payload.toString('utf8'));
    }
  }
}

function onUpgrade(req, socket) {
  const upgrade = String(req.headers.upgrade || '').toLowerCase();
  if (upgrade !== 'websocket' || !req.headers['sec-websocket-key']) {
    try { socket.destroy(); } catch (e) { /* ignore */ }
    return;
  }
  const headers = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    'Sec-WebSocket-Accept: ' + acceptValue(req.headers['sec-websocket-key'])
  ];
  try {
    socket.write(headers.join('\r\n') + '\r\n\r\n');
  } catch (e) {
    try { socket.destroy(); } catch (e2) { /* ignore */ }
    return;
  }
  socket.setNoDelay(true);
  const client = { socket, buf: Buffer.alloc(0), listId: '', alive: true };
  clients.add(client);
  socket.on('data', (d) => onData(client, d));
  socket.on('close', () => clients.delete(client));
  socket.on('error', () => clients.delete(client));
}

/** 广播变化信号；listId 为空表示通知所有连接。 */
function broadcast(listId, payload) {
  const msg = Object.assign({ type: 'update', at: Date.now() }, payload || {});
  if (listId) msg.listId = listId;
  const text = JSON.stringify(msg);
  for (const c of clients) {
    if (listId && c.listId && c.listId !== listId) continue;
    send(c, text);
  }
}

function startHeartbeat() {
  if (timer) return;
  timer = setInterval(function () {
    for (const c of clients) {
      if (!c.alive) { drop(c); continue; }
      c.alive = false;
      send(c, Buffer.alloc(0), 0x9);
    }
  }, HEARTBEAT_MS);
  if (timer.unref) timer.unref();
}

function stats() {
  return { connections: clients.size, listIds: Array.from(new Set(Array.from(clients).map((c) => c.listId).filter(Boolean))) };
}

module.exports = { onUpgrade, broadcast, startHeartbeat, stats };