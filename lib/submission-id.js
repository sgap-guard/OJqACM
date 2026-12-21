// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 提交号（SID）：由 Node 内置 crypto 的 CSPRNG 直接生成 14 位 Base62 字符串。
 *
 * - 字符集为 0-9A-Za-z（62 个字符），不包含时间、序号或可推测前缀；
 * - 14 位空间约为 62^14 ≈ 8.36e24（约 83 bit），不再使用雪花 ID / SHA-512；
 * - 旧版 12 位十六进制提交号已弃用，路由只接受新的 14 位格式。
 */

const crypto = require('crypto');

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const SID_LENGTH = 14;
const SID_RE = /^[0-9A-Za-z]{14}$/;

/** 生成一个不可预测的 14 位 Base62 提交号。 */
function submissionCode() {
  let out = '';
  for (let i = 0; i < SID_LENGTH; i++) {
    out += BASE62[crypto.randomInt(0, BASE62.length)];
  }
  return out;
}

/** 判断字符串是否为当前格式的提交号；旧 12 位十六进制格式返回 false。 */
function isSubmissionCode(value) {
  return typeof value === 'string' && SID_RE.test(value);
}

module.exports = {
  BASE62,
  SID_LENGTH,
  submissionCode,
  isSubmissionCode
};