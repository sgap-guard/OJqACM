// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * isolate 沙箱执行层（仅 Linux）。
 *
 * 设计要点：
 *  - Windows 上整个模块不可用（available() 恒为 false），判题一律走 lib/judge.js 的本地进程路径。
 *  - 每次判题使用两个 box：一个编译、一个运行。isolate 的 cgroup 内存峰值按 box 累积，
 *    编译（g++ 展开 STL 头文件可达 300 MB+）与运行的峰值混在一起会让内存统计失真，
 *    分开两个 box 后 max-rss / cg-mem 都只反映各自阶段。
 *  - box 内一律使用 /box/... 绝对路径；--stdin/--stdout/--stderr 写沙箱内路径，--meta 写宿主路径。
 *  - 运行结束后 isolate 会把 box 目录 chown 回调用者（isolate.c box_exit），因此可以逐测试点写入。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const IS_WIN = process.platform === 'win32';
const BOX_IDS = [0, 1, 2, 3];
const WALL_GRACE_MS = 8000;
const SANDBOX_ENV_PATH = '/usr/local/bin:/usr/bin:/bin';
const VISIBLE_ROOTS = ['/usr/', '/lib/', '/lib32/', '/lib64/', '/bin/', '/sbin/', '/etc/', '/opt/'];

// Debian / Ubuntu 及其常见衍生版的 os-release ID。未列入的衍生版再由
// /etc/debian_version + dpkg 兜底判断，避免每出一个新衍生版就漏判。
const DEBIAN_IDS = new Set([
  'debian', 'ubuntu', 'kubuntu', 'lubuntu', 'xubuntu', 'ubuntukylin', 'ubuntu-kylin',
  'ubuntustudio', 'ubuntumate', 'ubuntubudgie', 'ubuntucinnamon',
  'linuxmint', 'lmde', 'kali', 'devuan', 'deepin', 'uos', 'openkylin',
  'kylin', 'neokylin', 'nf', 'founder', 'zhongkefangde',
  'pop', 'elementary', 'zorin', 'mx', 'parrot', 'raspbian'
]);

const state = {
  checked: false,
  available: false,
  reason: '',
  version: '',
  binary: '',
  cgRoot: '',
  cgKeeper: '',
  cgMode: false,
  debianFamily: true
};

let seq = 0;
const busy = new Set();

/* ---------------- 探测 ---------------- */

function findBinary() {
  if (process.env.ISOLATE_BIN && fs.existsSync(process.env.ISOLATE_BIN)) return process.env.ISOLATE_BIN;
  for (const p of ['/usr/local/bin/isolate', '/usr/bin/isolate', '/usr/local/sbin/isolate']) {
    try { if (fs.existsSync(p)) return p; } catch (e) { /* ignore */ }
  }
  const r = spawnSync('isolate', ['--version'], { encoding: 'utf8', timeout: 4000 });
  if (r && !r.error && r.status === 0) return 'isolate';
  return '';
}

function parseVersion(text) {
  const m = /(\d+\.\d+(?:\.\d+)?)/.exec(text || '');
  return m ? m[1] : '';
}

/**
 * 本项目 Linux 沙箱只面向 Debian / Ubuntu 系（含所有 Debian 衍生版）：
 * isolate 官方只提供 Debian 包，其他发行版（Fedora / Arch / RHEL 等）没有支持路径。
 *
 * 判断顺序：os-release 的 ID → ID_LIKE → /etc/debian_version + dpkg。
 * 最后一条覆盖 Deepin、UOS、OpenKylin、银河麒麟、中科方德等
 * 没有写 ID_LIKE 的衍生版；OJ_OS_RELEASE 只用于测试，设置时不做本机兜底。
 */
function isDebianFamily() {
  let osr = '';
  const osrFile = process.env.OJ_OS_RELEASE || '/etc/os-release';
  try { osr = fs.readFileSync(osrFile, 'utf8'); } catch (e) { /* ignore */ }

  const norm = (s) => String(s || '').replace(/["']/g, '').trim().toLowerCase();
  const idm = /^ID=(.*)$/m.exec(osr);
  const likem = /^ID_LIKE=(.*)$/m.exec(osr);
  const id = norm(idm && idm[1]);
  const like = norm(likem && likem[1]);

  if (DEBIAN_IDS.has(id)) return true;
  if (/(^|\s)(debian|ubuntu)(\s|$)/.test(like)) return true;

  if (!process.env.OJ_OS_RELEASE) {
    const hasDpkg = ['/usr/bin/dpkg', '/bin/dpkg', '/usr/bin/dpkg-query'].some((p) => {
      try { return fs.existsSync(p); } catch (e) { return false; }
    });
    if (hasDpkg && fs.existsSync('/etc/debian_version')) return true;
  }
  return false;
}

/**
 * 普通用户执行失败时的可操作提示。
 * Debian/Ubuntu 包的 isolate 是 4754 root:isolate（setuid root），普通用户必须属于
 * isolate 组或拥有 ACL，否则 exec 直接 EACCES；权限位被改掉则缺少 setuid。
 */
function permissionHint(bin) {
  let st = null;
  try { st = fs.statSync(bin); } catch (e) { return ''; }
  const mode = (st.mode & 0o7777).toString(8).padStart(4, '0');
  if (!(st.mode & 0o4000)) {
    return 'isolate 已安装，但缺少 setuid 位（当前 ' + mode + '），普通用户无法运行：' +
      '执行 sudo chown root:root ' + bin + ' && sudo chmod 4754 ' + bin +
      '，或运行 sudo bash tools/isolate-setup.sh 自动修复';
  }
  return 'isolate 已安装（' + mode + '），但当前用户无权执行：' +
    '运行 sudo bash tools/isolate-setup.sh（自动加入 isolate 组并设置 ACL），' +
    '或单独授权 sudo setfacl -m u:<你的用户名>:r-x ' + bin +
    '；完成后点「重新检测 isolate」，无需重启服务';
}

/** 探测 isolate 是否可用；结果缓存，force=true 时重新探测（设置页「重新检测」可用）。 */
function probe(force) {
  if (state.checked && !force) return { ...state };
  state.checked = true;
  Object.assign(state, {
    available: false, reason: '', version: '', cgRoot: '', cgKeeper: '', cgMode: false, binary: '',
    debianFamily: !IS_WIN && isDebianFamily()
  });

  if (IS_WIN) {
    state.reason = 'Windows 平台不启用 isolate，判题使用本地进程';
    return { ...state };
  }

  // 只面向 Debian / Ubuntu：即使其他发行版手工装了 isolate，也不进入沙箱路径，
  // 避免出现“文档说不支持、实际却在用”的两套行为。
  if (!state.debianFamily) {
    state.reason = '本项目 Linux 沙箱仅支持 Debian / Ubuntu 系；当前发行版使用本机进程判题';
    return { ...state };
  }

  const bin = findBinary();
  if (!bin) {
    state.reason = '未安装 isolate（Debian / Ubuntu 可运行 tools/isolate-setup.sh 安装）';
    return { ...state };
  }
  state.binary = bin;

  const ver = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 5000 });
  if (!ver || ver.error || ver.status !== 0) {
    const err = ver && ver.error;
    const errText = String((ver && (ver.stderr || '')) || (err && err.message) || '').trim();
    if ((err && err.code === 'EACCES') || /permission denied|权限不够|must be setuid|setuid root/i.test(errText)) {
      state.reason = permissionHint(bin) || ('isolate 无法执行：' + (errText || '权限不足'));
    } else {
      state.reason = 'isolate 无法执行：' + (errText || '未知原因');
    }
    return { ...state };
  }
  state.version = parseVersion(ver.stdout || '');

  const cg = spawnSync(bin, ['--print-cg-root'], { encoding: 'utf8', timeout: 5000 });
  if (cg && !cg.error && cg.status === 0) {
    state.cgRoot = String(cg.stdout || '').trim();
    state.cgMode = !!state.cgRoot;
  }

  // Debian / Ubuntu 包把 keeper 装成 isolate.service；兼容手工源码安装的 isolate-cg-keeper.service
  for (const unit of ['isolate-cg-keeper.service', 'isolate.service']) {
    const kp = spawnSync('systemctl', ['is-active', unit], { encoding: 'utf8', timeout: 5000 });
    const v = kp && !kp.error ? String(kp.stdout || '').trim() : '';
    if (v === 'active') { state.cgKeeper = unit; break; }
    if (!state.cgKeeper && v) state.cgKeeper = unit + '(' + v + ')';
  }
  // --print-cg-root 只有在 keeper 已写入 cgroup 路径时才成功，成功即视为 cg 模式可用
  if (state.cgMode && state.cgKeeper && state.cgKeeper.indexOf('(inactive') >= 0) {
    state.cgMode = false;
  }

  // 实测一次 init + cleanup：验证 box 目录可创建、可写、可清理
  const probeId = BOX_IDS[BOX_IDS.length - 1];
  // --init 与 --run 必须使用一致的 cgroup 模式，否则 isolate 拒绝执行
  let probeArgs = ['--box-id=' + probeId].concat(state.cgMode ? ['--cg'] : []).concat(['--init']);
  let initR = spawnSync(bin, probeArgs, { encoding: 'utf8', timeout: 10000 });
  // 部分 Linux 上 --print-cg-root 可读，但普通用户实际创建 --cg box 仍会被 cgroup 拒绝；
  // 这时退回 rlimit 模式再试一次，避免把“cg 权限不足”误判成整个 isolate 不可用。
  if ((!initR || initR.error || initR.status !== 0) && state.cgMode) {
    state.cgMode = false;
    probeArgs = ['--box-id=' + probeId, '--init'];
    initR = spawnSync(bin, probeArgs, { encoding: 'utf8', timeout: 10000 });
  }
  if (!initR || initR.error || initR.status !== 0) {
    state.reason = 'isolate 无法创建沙箱：' + String((initR && (initR.stderr || initR.error && initR.error.message)) || '未知原因').trim() +
      '；普通用户权限不足时运行 sudo OJ_USER=<服务用户> bash tools/isolate-setup.sh --repair';
    return { ...state };
  }
  const boxDir = String(initR.stdout || '').trim().split('\n').pop().trim();
  try {
    fs.writeFileSync(path.join(boxDir, 'box', '.probe'), 'ok');
  } catch (e) {
    state.reason = '沙箱目录不可写（' + boxDir + '）：' + e.message;
    spawnSync(bin, ['--box-id=' + probeId].concat(state.cgMode ? ['--cg'] : []).concat(['--cleanup']), { timeout: 5000 });
    return { ...state };
  }
  spawnSync(bin, ['--box-id=' + probeId].concat(state.cgMode ? ['--cg'] : []).concat(['--cleanup']), { encoding: 'utf8', timeout: 5000 });

  state.available = true;
  state.reason = '';
  return { ...state };
}

function available() {
  if (IS_WIN) return false;
  return probe().available;
}

function info() {
  return { ...state };
}

/* ---------------- box 内的路径换算 ---------------- */

/** 宿主机绝对路径在沙箱内是否可见（isolate 默认只挂载 bin/dev/lib/lib64/proc/tmp/usr）。 */
function boxVisible(hostPath) {
  if (!hostPath || !path.isAbsolute(hostPath)) return false;
  return VISIBLE_ROOTS.some((root) => hostPath.startsWith(root));
}

/* ---------------- 单个 box 的执行 ---------------- */

function initBox(boxId) {
  const bin = state.binary || findBinary();
  const mk = (cg) => ['--box-id=' + boxId].concat(cg ? ['--cg'] : []).concat(['--init']);
  let r = spawnSync(bin, mk(state.cgMode), { encoding: 'utf8', timeout: 15000 });
  if (r && !r.error && r.status === 0) return finishInit(r);
  const msg0 = String((r && (r.stderr || (r.error && r.error.message))) || '').trim();
  // 遗留 box 的 lock 里记着另一套 cgroup 模式：先用相反模式 cleanup，再按当前模式重建
  if (/incompatible control group mode|belongs to a different user|not initialized properly/i.test(msg0)) {
    spawnSync(bin, ['--box-id=' + boxId].concat(state.cgMode ? [] : ['--cg']).concat(['--cleanup']),
      { encoding: 'utf8', timeout: 10000 });
    r = spawnSync(bin, mk(state.cgMode), { encoding: 'utf8', timeout: 15000 });
    if (r && !r.error && r.status === 0) return finishInit(r);
  }
  throw new Error('isolate 初始化沙箱失败：' + (msg0 || 'unknown'));
}

function finishInit(r) {
  const boxDir = String(r.stdout || '').trim().split('\n').pop().trim();
  if (!boxDir) throw new Error('isolate 未返回沙箱目录');
  return boxDir;
}

function cleanupBox(boxId) {
  try {
    spawnSync(state.binary || findBinary(),
      ['--box-id=' + boxId].concat(state.cgMode ? ['--cg'] : []).concat(['--cleanup']),
      { encoding: 'utf8', timeout: 10000 });
  } catch (e) { /* ignore */ }
}

function parseMeta(text) {
  const meta = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return meta;
}

function readCapped(fp, cap) {
  try {
    const fd = fs.openSync(fp, 'r');
    const st = fs.fstatSync(fd);
    const size = Math.min(st.size, cap || 64 * 1024 * 1024);
    const buf = Buffer.alloc(size);
    const n = fs.readSync(fd, buf, 0, size, 0);
    fs.closeSync(fd);
    return buf.subarray(0, n);
  } catch (e) {
    return Buffer.alloc(0);
  }
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/* isolate 的 meta.time 是秒、精度到毫秒（3 位小数），程序 CPU 时间不足 0.5 ms 时会被写成
 * 0.000，直接乘 1000 四舍五入就得到 0——这类「测到了、但不到 1 ms」的运行如果记成 0，
 * 前端会当成没有数据（旧版显示「—」）。因此按 1 ms 记，与 Windows 本机后端「至少 1 ms」一致；
 * 只有 meta 里根本没有 time（未知）才返回 0。 */
function timeMsOfMeta(meta) {
  const raw = meta ? meta.time : null;
  if (raw == null || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(1, Math.round(n * 1000));
}

/**
 * 在指定 box 内执行一次命令。
 * @param {number} boxId
 * @param {string} boxDir isolate --init 输出的宿主目录
 * @param {object} opt { argv, env, stdin, stdout, stderr, timeMs, wallMs, memKB, cgMemKB, stackKB, processes, workDir, chdir }
 */
function execInBox(boxId, boxDir, opt) {
  return new Promise((resolve) => {
    const metaDir = opt.metaDir || os.tmpdir();
    const metaFile = path.join(metaDir, '.iso-meta-' + process.pid + '-' + boxId + '-' + (++seq) + '.txt');
    const args = ['--box-id=' + boxId];
    // --cg / --cg-mem / --processes 都依赖 cgroup；isolate-cg-keeper 未运行时只能用 rlimit（--mem）。
    if (state.cgMode) {
      args.push('--cg');
      if (opt.cgMemKB) args.push('--cg-mem=' + Math.max(1024, Math.round(opt.cgMemKB)));
      if (opt.processes) args.push('--processes=' + opt.processes);
    }
    if (opt.memKB) args.push('--mem=' + Math.max(1024, Math.round(opt.memKB)));
    if (opt.stackKB) args.push('--stack=' + Math.max(1, Math.round(opt.stackKB)));
    if (opt.timeMs) args.push('--time=' + (Math.round(opt.timeMs) / 1000).toFixed(3));
    if (opt.wallMs) args.push('--wall-time=' + (Math.round(opt.wallMs) / 1000).toFixed(3));
    const env = Object.assign({ PATH: SANDBOX_ENV_PATH, LANG: 'C.UTF-8', HOME: '/tmp', TMPDIR: '/tmp' }, opt.env || {});
    for (const k of Object.keys(env)) {
      if (env[k] == null) continue;
      args.push('--env=' + k + '=' + String(env[k]));
    }
    args.push('--meta=' + metaFile);
    if (opt.stdin) args.push('--stdin=' + opt.stdin);
    if (opt.stdout) args.push('--stdout=' + opt.stdout);
    if (opt.stderr) args.push('--stderr=' + opt.stderr);
    if (opt.chdir) args.push('--chdir=' + opt.chdir);
    args.push('--run', '--', ...(opt.argv || []));

    let proc;
    let finished = false;
    let killedByUs = false;
    const hard = setTimeout(() => {
      killedByUs = true;
      try { proc.kill('SIGKILL'); } catch (e) { /* ignore */ }
    }, Math.max(3000, (opt.wallMs || opt.timeMs || 1000) + WALL_GRACE_MS));

    const finish = (stderrText) => {
      if (finished) return;
      finished = true;
      clearTimeout(hard);
      let raw = '';
      try { raw = fs.readFileSync(metaFile, 'utf8'); } catch (e) { /* ignore */ }
      try { fs.unlinkSync(metaFile); } catch (e) { /* ignore */ }
      const meta = parseMeta(raw);
      if (!raw) {
        resolve({
          status: 'se',
          msg: '拿不到 isolate 的运行信息（meta 为空）：' + String(stderrText || '').slice(0, 300),
          exitCode: null, signal: null, timeMs: 0, wallMs: 0, memoryKB: 0, cgKB: 0, meta: {},
          isolateStderr: String(stderrText || '').slice(0, 4000)
        });
        return;
      }
      const timeMs = timeMsOfMeta(meta);
      const wallMs = Math.round(toNum(meta['time-wall']) * 1000);
      const rssKB = Math.round(toNum(meta['max-rss']));
      const cgKB = Math.round(toNum(meta['cg-mem']));
      const cl = classify(meta, { timeMs, rssKB, cgKB, killedByUs }, opt);
      resolve({
        status: cl.status,
        msg: cl.msg,
        exitCode: meta.exitcode != null ? Number(meta.exitcode) : null,
        signal: meta.exitsig != null ? Number(meta.exitsig) : null,
        timeMs,
        wallMs,
        memoryKB: rssKB > 0 ? rssKB : cgKB,
        cgKB,
        meta,
        isolateStderr: String(stderrText || '').slice(0, 4000)
      });
    };

    try {
      proc = spawn(state.binary || findBinary(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (e) {
      clearTimeout(hard);
      resolve({ status: 'se', msg: '无法启动 isolate：' + e.message, exitCode: null, timeMs: 0, memoryKB: 0, meta: {} });
      return;
    }
    let err = '';
    proc.stderr.on('data', (b) => {
      if (err.length < 8000) err += b.toString('utf8');
    });
    proc.on('error', (e) => {
      finish('启动 isolate 失败：' + e.message);
      resolve({ status: 'se', msg: '无法启动 isolate：' + e.message, exitCode: null, timeMs: 0, memoryKB: 0, meta: {} });
    });
    proc.on('close', () => finish(err));
  });
}

/** 把 isolate 的 meta 归类成判题状态。 */
function classify(meta, measured, opt) {
  const status = String(meta.status || '').toUpperCase();
  const message = String(meta.message || '');
  const memLimitKB = Number(opt.cgMemKB || 0);
  const peak = Math.max(measured.rssKB, measured.cgKB);
  const overMem = memLimitKB > 0 && peak > 0 && peak >= memLimitKB * 0.95;

  if (measured.killedByUs) {
    return { status: 'se', msg: 'isolate 执行超出外部兜底时间，已被强制终止' };
  }
  if (status === 'XX') {
    return { status: 'se', msg: '沙箱内部错误：' + (message || '未知原因') };
  }
  if (status === 'TO') {
    return { status: 'tle', msg: '运行超时（限制 ' + Math.round((opt.timeMs || 0)) + ' ms）' };
  }
  if (status === 'SG') {
    if (overMem || /memory/i.test(message)) {
      return { status: 'mle', msg: '内存超限' + (memLimitKB ? '（限制 ' + Math.round(memLimitKB / 1024) + ' MB）' : '') };
    }
    return { status: 're', msg: '进程被信号终止：' + (message || ('signal ' + (meta.exitsig || '?'))) };
  }
  if (status === 'RE') {
    return { status: 're', msg: '运行错误（退出码 ' + (meta.exitcode || '?') + '）' + (message ? '：' + message : '') };
  }
  if (meta.killed && overMem) {
    return { status: 'mle', msg: '内存超限' + (memLimitKB ? '（限制 ' + Math.round(memLimitKB / 1024) + ' MB）' : '') };
  }
  if (meta.exitcode != null && Number(meta.exitcode) !== 0) {
    return { status: 're', msg: '运行错误（退出码 ' + meta.exitcode + '）' + (message ? '：' + message : '') };
  }
  if (!meta.exitcode && meta.exitsig) {
    if (overMem) return { status: 'mle', msg: '内存超限' };
    return { status: 're', msg: '进程被信号终止（signal ' + meta.exitsig + '）' };
  }
  return { status: 'ok', msg: '' };
}

/* ---------------- 判题会话：编译 box + 运行 box ---------------- */

class Session {
  constructor(ids) {
    this.compileId = ids[0];
    this.runId = ids[1];
    this.compileDir = '';
    this.runDir = '';
    this.opened = false;
  }

  open() {
    this.compileDir = initBox(this.compileId);
    this.runDir = initBox(this.runId);
    this.opened = true;
    return this;
  }

  get workDir() {
    return path.dirname(this.compileDir);
  }

  /** box 目录下的实际文件目录（isolate 把 <box_dir>/box 挂载为沙箱内的 /box）。 */
  filesDir(which) {
    return path.join(which === 'compile' ? this.compileDir : this.runDir, 'box');
  }

  writeBoxFile(which, name, content) {
    fs.writeFileSync(path.join(this.filesDir(which), name), content, 'utf8');
  }

  readBoxFile(which, name, cap) {
    return readCapped(path.join(this.filesDir(which), name), cap);
  }

  /** 列出编译 box 中匹配的文件名（Java 内部类会产生 Main$1.class 等）。 */
  listCompileFiles(re) {
    try {
      return fs.readdirSync(this.filesDir('compile')).filter((n) => re.test(n));
    } catch (e) {
      return [];
    }
  }

  /** 把编译产物从编译 box 复制到运行 box（两个 box 目录不共享，宿主侧复制）。 */
  copyCompileToRun(names) {
    for (const name of names) {
      const src = path.join(this.filesDir('compile'), name);
      const dst = path.join(this.filesDir('run'), name);
      fs.copyFileSync(src, dst);
      try { fs.chmodSync(dst, 0o755); } catch (e) { /* ignore */ }
    }
  }

  execCompile(opt) {
    return execInBox(this.compileId, this.compileDir, Object.assign({ workDir: this.workDir }, opt));
  }

  execRun(opt) {
    return execInBox(this.runId, this.runDir, Object.assign({ workDir: this.workDir }, opt));
  }

  close() {
    if (this.opened) {
      cleanupBox(this.compileId);
      cleanupBox(this.runId);
      this.opened = false;
    }
  }
}

/** 打开一个判题会话（占用两个 box id）。 */
function openSession() {
  probe();
  if (!state.available) throw new Error(state.reason || 'isolate 不可用');
  const ids = [];
  for (const id of BOX_IDS) {
    if (!busy.has(id)) {
      ids.push(id);
      if (ids.length === 2) break;
    }
  }
  if (ids.length < 2) throw new Error('没有空闲的 isolate 沙箱');
  for (const id of ids) busy.add(id);
  const s = new Session(ids);
  try {
    s.open();
  } catch (e) {
    s.close();
    for (const id of ids) busy.delete(id);
    throw e;
  }
  return s;
}

function releaseSession(session) {
  if (!session) return;
  session.close();
  busy.delete(session.compileId);
  busy.delete(session.runId);
}

module.exports = {
  probe,
  info,
  available,
  boxVisible,
  openSession,
  releaseSession,
  SANDBOX_ENV_PATH,
  IS_WIN
};