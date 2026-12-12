'use strict';

/**
 * 提交代号：先生成 64 位雪花 ID，再取 SHA-512 十六进制摘要前 12 位作为 UI 显示的 SID。
 *
 * 雪花位布局（与常见实现一致）：
 *   41 bit 毫秒时间戳（相对 2024-01-01 UTC）
 *    5 bit 数据中心
 *    5 bit 工作节点
 *   12 bit 同一毫秒内序号
 *
 * 单机默认 worker/datacenter 都是 0；同一机器多实例部署时可用
 * OJ_SNOWFLAKE_WORKER_ID / OJ_SNOWFLAKE_DATACENTER_ID 指定不同值。
 */

const crypto = require('crypto');

const EPOCH = 1704067200000n; // 2024-01-01T00:00:00Z
const SEQUENCE_MASK = 0xFFFn;
const WORKER_MASK = 0x1F;
const DATACENTER_MASK = 0x1F;

let lastTimestamp = -1n;
let sequence = 0n;

function envInt(name) {
  const n = Number.parseInt(process.env[name] || '0', 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

const WORKER_ID = envInt('OJ_SNOWFLAKE_WORKER_ID') & WORKER_MASK;
const DATACENTER_ID = envInt('OJ_SNOWFLAKE_DATACENTER_ID') & DATACENTER_MASK;

/** 生成下一个雪花 ID（十进制字符串，避免超过 Number.MAX_SAFE_INTEGER）。 */
function nextSnowflakeId() {
  let timestamp = BigInt(Date.now());
  if (timestamp < EPOCH) timestamp = EPOCH;

  // 系统时钟回拨时直接把时间推进 1 ms，避免生成更小的 ID，也避免死等时钟追上。
  if (timestamp < lastTimestamp) {
    timestamp = lastTimestamp + 1n;
    sequence = 0n;
  } else if (timestamp === lastTimestamp) {
    sequence = (sequence + 1n) & SEQUENCE_MASK;
    if (sequence === 0n) {
      while (timestamp <= lastTimestamp) timestamp = BigInt(Date.now());
    }
  } else {
    sequence = 0n;
  }
  lastTimestamp = timestamp;

  const id = ((timestamp - EPOCH) << 22n) |
    (BigInt(DATACENTER_ID) << 17n) |
    (BigInt(WORKER_ID) << 12n) |
    sequence;
  return id.toString();
}

/** 面向用户界面的提交号：SHA-512 十六进制摘要前 12 位，可能包含字母。 */
function submissionCode(snowflakeId) {
  return crypto.createHash('sha512').update(String(snowflakeId), 'utf8').digest('hex').slice(0, 12);
}

module.exports = { nextSnowflakeId, submissionCode };