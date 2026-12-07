'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const store = require('./store');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36';

const SITE_META = {
  luogu: { name: '洛谷', home: 'https://www.luogu.com.cn/', domains: ['luogu.com.cn'] },
  nowcoder: { name: '牛客', home: 'https://www.nowcoder.com/', domains: ['nowcoder.com'] },
  jisuanke: { name: '计蒜客', home: 'https://nanti.jisuanke.com/', domains: ['jisuanke.com', 'jisuanke.cn'] },
  vjudge: { name: 'Vjudge', home: 'https://vjudge.net/', domains: ['vjudge.net'] }
};

function httpGet(url, headers, redirects) {
  redirects = redirects == null ? 5 : redirects;
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('无效的 URL: ' + url)); }
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method: 'GET',
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        'Accept-Encoding': 'gzip, deflate, br',
        ...headers
      },
      timeout: 25000
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url).toString(); }
        catch (e) { return reject(new Error('重定向地址无效')); }
        return httpGet(next, headers, redirects - 1).then(resolve, reject);
      }
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        try {
          const enc = String(res.headers['content-encoding'] || '').toLowerCase();
          if (enc === 'gzip') buf = zlib.gunzipSync(buf);
          else if (enc === 'deflate') buf = zlib.inflateSync(buf);
          else if (enc === 'br') buf = zlib.brotliDecompressSync(buf);
        } catch (e) { /* keep raw */ }
        resolve({ status: res.statusCode, headers: res.headers, body: buf });
      });
    });
    req.on('timeout', () => { req.destroy(new Error('请求超时（25 秒）')); });
    req.on('error', reject);
    req.end();
  });
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(parseInt(d, 10)));
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<[^>]+>/g, ''));
}

function html2md(html) {
  if (!html) return '';
  let s = String(html);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, '');
  s = s.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (m, c) => '\n```\n' + decodeEntities(c.replace(/<[^>]+>/g, '')) + '\n```\n');
  s = s.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (m, c) => '`' + decodeEntities(c.replace(/<[^>]+>/g, '')) + '`');
  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (m, lv, t) => '\n' + '#'.repeat(Number(lv)) + ' ' + stripTags(t).trim() + '\n');
  s = s.replace(/<li[^>]*>/gi, '\n- ');
  s = s.replace(/<\/(li|ul|ol|p|div|tr|h[1-6])>/gi, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<img[^>]*alt="([^"]*)"[^>]*>/gi, '$1');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s);
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function extractMeta(html, prop) {
  const re = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]+content=["\']([\\s\\S]*?)["\']', 'i');
  const m = re.exec(html);
  return m ? decodeEntities(m[1]) : '';
}

function extractTitle(html) {
  return (
    extractMeta(html, 'og:title') ||
    (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] ||
    ''
  ).replace(/\s*[-_|].*$/, '').trim();
}

function parseLuogu(html, id) {
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) throw new Error('未能解析洛谷页面数据（可能触发了风控，请更新 Cookie 后重试）');
  let json;
  try { json = JSON.parse(m[1]); } catch (e) { throw new Error('洛谷页面 JSON 解析失败'); }
  const pp = (json.props && json.props.pageProps) || {};
  const p = pp.problem || (pp.data && pp.data.problem);
  if (!p) throw new Error('洛谷页面中没有找到题目数据（可能需要登录 Cookie）');
  const samples = (p.samples || []).map((s) => {
    if (Array.isArray(s)) return { input: String(s[0] == null ? '' : s[0]), output: String(s[1] == null ? '' : s[1]) };
    return { input: String(s.input || ''), output: String(s.output || '') };
  });
  const descriptionParts = [];
  if (p.background) descriptionParts.push(html2md(p.background));
  if (p.description) descriptionParts.push(html2md(p.description));
  const diffText = p.difficulty === 1 ? '入门' : p.difficulty === 2 ? '普及-' : p.difficulty === 3 ? '普及/提高-' : p.difficulty === 4 ? '普及+/提高' : p.difficulty === 5 ? '提高+/省选-' : p.difficulty === 6 ? '省选/NOI-' : p.difficulty === 7 ? 'NOI/NOI+/CTSC' : '';
  return {
    title: p.title || ('P' + id),
    description: descriptionParts.filter(Boolean).join('\n\n'),
    inputFormat: html2md(p.inputFormat || ''),
    outputFormat: html2md(p.outputFormat || ''),
    hint: html2md(p.hint || ''),
    samples,
    difficulty: diffText,
    source: '洛谷',
    origin: 'luogu',
    externalId: 'P' + id
  };
}

function parseGeneric(html, site) {
  const title = extractTitle(html);
  let content = '';
  const candidates = [
    /<div[^>]*class="[^"]*(?:problem-content|subject-question|question-content|problem-statement|nc-post-content)[^"]*"[^>]*>([\s\S]*?)<\/div>\s*(?:<div|<aside|<\/section)/i,
    /<section[^>]*class="[^"]*(?:problem|subject)[^"]*"[^>]*>([\s\S]*?)<\/section>/i,
    /<article[^>]*>([\s\S]*?)<\/article>/i
  ];
  for (const re of candidates) {
    const m = re.exec(html);
    if (m && stripTags(m[1]).trim().length > 80) { content = m[1]; break; }
  }
  if (!content) {
    const desc = extractMeta(html, 'description') || extractMeta(html, 'og:description');
    if (desc && desc.length > 60) content = '<p>' + desc + '</p>';
  }
  if (!content) {
    throw new Error('未能解析' + SITE_META[site].name + '题目内容（站点反爬、需要登录或页面结构已变化）');
  }
  const samples = [];
  const sampleRe = /<pre[^>]*>([\s\S]*?)<\/pre>/gi;
  let mm;
  while ((mm = sampleRe.exec(content)) && samples.length < 40) {
    const text = decodeEntities(mm[1].replace(/<[^>]+>/g, ''));
    if (text.trim()) samples.push({ input: text.trim(), output: '' });
  }
  return {
    title: title || '站外题目',
    description: html2md(content),
    inputFormat: '',
    outputFormat: '',
    hint: '',
    samples: samples.slice(0, 6),
    source: SITE_META[site].name,
    origin: site,
    externalId: ''
  };
}

async function fetchProblem(site, query, cookie) {
  if (!SITE_META[site]) throw new Error('不支持该站点: ' + site);
  const raw = String(query || '').trim();
  if (!raw) throw new Error('请输入题目编号或链接');
  const headers = cookie ? { Cookie: cookie, Referer: SITE_META[site].home } : { Referer: SITE_META[site].home };
  let url = '';
  let id = '';
  if (site === 'luogu') {
    id = (/(?:problem\/)([A-Za-z]+\d+)/.exec(raw) || [])[1] || (/\b([A-Za-z]\d{2,6})\b/.exec(raw) || [])[1] || raw;
    id = id.replace(/^P/i, 'P').toUpperCase();
    url = 'https://www.luogu.com.cn/problem/' + encodeURIComponent(id);
  } else if (site === 'nowcoder') {
    id = (/(?:problem\/)(\d+)/.exec(raw) || [])[1] || (/\d+/.exec(raw) || [])[0] || raw;
    url = 'https://ac.nowcoder.com/acm/problem/' + encodeURIComponent(id);
  } else if (site === 'jisuanke') {
    id = (/(?:t\/)(\d+)/.exec(raw) || [])[1] || (/\d+/.exec(raw) || [])[0] || raw;
    url = 'https://nanti.jisuanke.com/t/' + encodeURIComponent(id);
  } else if (site === 'vjudge') {
    id = (/(?:problem\/)([\w.-]+)/.exec(raw) || [])[1] || raw;
    url = 'https://vjudge.net/problem/' + encodeURIComponent(id);
  }

  const res = await httpGet(url, headers);
  if (res.status === 403) throw new Error('目标站点返回 403：Cookie 无效或触发风控，请重新获取 Cookie');
  if (res.status === 404) throw new Error('题目不存在（404）');
  if (res.status < 200 || res.status >= 400) throw new Error('目标站点返回 HTTP ' + res.status);
  const html = res.body.toString('utf8');

  let data;
  if (site === 'luogu') data = parseLuogu(html, id);
  else data = parseGeneric(html, site);
  data.fetchedAt = new Date().toISOString();
  data.experimental = true;
  return data;
}

/* ---------------- 浏览器 Cookie 自动读取（Windows） ---------------- */

function dpapiUnprotect(b64) {
  const script = 'Add-Type -AssemblyName System.Security;\n' +
    '$b=[Convert]::FromBase64String($env:OJQ_B64);\n' +
    '$p=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,"CurrentUser");\n' +
    '[Convert]::ToBase64String($p)';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, OJQ_B64: b64 },
    encoding: 'utf8',
    timeout: 15000,
    windowsHide: true
  });
  if (r.status !== 0 || !(r.stdout || '').trim()) {
    throw new Error('DPAPI 解密失败（PowerShell 不可用或被安全软件拦截）');
  }
  return r.stdout.trim();
}

function getBrowserKey(root) {
  const lsPath = path.join(root, 'Local State');
  const ls = JSON.parse(fs.readFileSync(lsPath, 'utf8'));
  if (!ls.os_crypt || !ls.os_crypt.encrypted_key) throw new Error('浏览器 Local State 中没有加密密钥');
  const enc = Buffer.from(ls.os_crypt.encrypted_key, 'base64');
  const stripped = enc.subarray(5);
  const keyB64 = dpapiUnprotect(stripped.toString('base64'));
  return Buffer.from(keyB64, 'base64');
}

function browserRoots() {
  const local = process.env.LOCALAPPDATA || '';
  const roots = [];
  if (local) {
    roots.push({ name: 'Edge', root: path.join(local, 'Microsoft', 'Edge', 'User Data') });
    roots.push({ name: 'Chrome', root: path.join(local, 'Google', 'Chrome', 'User Data') });
  }
  return roots.filter((r) => {
    try { return fs.statSync(r.root).isDirectory(); } catch (e) { return false; }
  });
}

function listProfiles(root) {
  const out = [];
  try {
    for (const name of fs.readdirSync(root)) {
      if (name !== 'Default' && !/^Profile \d+$/.test(name)) continue;
      const base = path.join(root, name);
      const candidates = [path.join(base, 'Network', 'Cookies'), path.join(base, 'Cookies')];
      const cookies = candidates.find((p) => {
        try { return fs.statSync(p).isFile(); } catch (e) { return false; }
      });
      if (cookies) out.push({ profile: name, cookies });
    }
  } catch (e) { /* ignore */ }
  return out;
}

function decryptCookieValue(value, encrypted, key) {
  if (value) return value;
  if (!encrypted || !encrypted.length) return '';
  const buf = Buffer.from(encrypted);
  if (buf.length < 3) return '';
  const prefix = buf.subarray(0, 3).toString('latin1');
  if (prefix === 'v20') {
    const err = new Error('v20');
    err.v20 = true;
    throw err;
  }
  if (prefix === 'v10' || prefix === 'v11') {
    const iv = buf.subarray(3, 15);
    const tag = buf.subarray(buf.length - 16);
    const data = buf.subarray(15, buf.length - 16);
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]).toString('utf8');
    } catch (e) {
      return '';
    }
  }
  try { return buf.toString('utf8'); } catch (e) { return ''; }
}

function matchDomain(host, site) {
  const domains = (SITE_META[site] && SITE_META[site].domains) || [];
  const h = String(host || '').replace(/^\./, '');
  return domains.some((d) => h === d || h.endsWith('.' + d));
}

async function autoCookies(site) {
  if (process.platform !== 'win32') {
    throw new Error('自动读取 Cookie 目前仅支持 Windows（Chrome / Edge）。请手动粘贴 Cookie。');
  }
  if (!SITE_META[site]) throw new Error('不支持的站点: ' + site);
  let DatabaseSync;
  try { ({ DatabaseSync } = require('node:sqlite')); }
  catch (e) { throw new Error('当前 Node 版本不支持 node:sqlite，无法自动读取浏览器 Cookie，请手动粘贴。'); }

  const roots = browserRoots();
  if (!roots.length) throw new Error('未找到 Chrome / Edge 的浏览器数据目录');
  let best = null;
  let v20Hit = false;
  const failures = [];

  for (const br of roots) {
    let key;
    try { key = getBrowserKey(br.root); }
    catch (e) { failures.push(br.name + ': ' + e.message); continue; }
    for (const prof of listProfiles(br.root)) {
      let tmpDir = '';
      let db = null;
      try {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ojq-ck-'));
        const dst = path.join(tmpDir, 'Cookies');
        fs.copyFileSync(prof.cookies, dst);
        for (const suffix of ['-wal', '-shm']) {
          const src = prof.cookies + suffix;
          try { if (fs.existsSync(src)) fs.copyFileSync(src, dst + suffix); } catch (e) { /* ignore */ }
        }
        db = new DatabaseSync(dst);
        const rows = db.prepare('SELECT host_key, name, value, encrypted_value, expires_utc FROM cookies').all();
        const picked = new Map();
        let count = 0;
        for (const row of rows) {
          if (!matchDomain(row.host_key, site)) continue;
          if (row.name === undefined) continue;
          if (row.expires_utc && Number(row.expires_utc) > 0) {
            const expMs = Number(row.expires_utc) / 1000 - 11644473600000;
            if (expMs < Date.now()) continue;
          }
          try {
            const val = decryptCookieValue(row.value, row.encrypted_value, key);
            if (val || val === '') {
              if (!val) continue;
              picked.set(row.name, val);
              count++;
            }
          } catch (e) {
            if (e && e.v20) v20Hit = true;
          }
        }
        if (count > 0 && (!best || count > best.count)) {
          best = {
            count,
            browser: br.name,
            profile: prof.profile,
            cookie: Array.from(picked.entries()).map(([k, v]) => k + '=' + v).join('; ')
          };
        }
      } catch (e) {
        failures.push(br.name + '/' + prof.profile + ': ' + e.message);
      } finally {
        try { if (db) db.close(); } catch (e) { /* ignore */ }
        if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* ignore */ } }
      }
    }
  }

  if (!best) {
    if (v20Hit) throw new Error('浏览器使用了 App-Bound 加密（v20 Cookie），无法自动解密。请手动粘贴 Cookie。');
    throw new Error('未能从浏览器读取到该站点的 Cookie。' + (failures.length ? '（' + failures[0] + '）' : '请确认已在浏览器中登录该站点。'));
  }
  if (best.cookie.length > 20000) best.cookie = best.cookie.slice(0, 20000);

  store.state.cookies[site] = {
    cookie: best.cookie,
    savedAt: new Date().toISOString(),
    source: 'auto:' + best.browser + '/' + best.profile
  };
  store.save('cookies');
  return { site, count: best.count, browser: best.browser, profile: best.profile, cookieLength: best.cookie.length, savedAt: store.state.cookies[site].savedAt };
}

function cookieFor(site) {
  const item = store.state.cookies[site];
  return item && item.cookie ? item.cookie : '';
}

module.exports = {
  SITE_META,
  fetchProblem,
  autoCookies,
  cookieFor,
  html2md
};
