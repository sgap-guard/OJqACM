// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';
(function () {
  const App = window.App;
  const S = App.S;
  const esc = App.esc;

  function myDoneSubmissions() {
    return S.submissions.filter(function (s) { return s.user === S.user && s.phase === 'done'; });
  }

  App.route('stats', async function () {
    const subs = myDoneSubmissions();
    const acSubs = subs.filter(function (s) { return s.status === 'ac'; });
    const solvedSet = new Set(acSubs.map(function (s) { return s.problemId; }));
    const rate = subs.length ? Math.round(acSubs.length / subs.length * 100) : 0;

    const byDay = {};
    const days = [];
    const today = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      d.setDate(d.getDate() - i);
      const key = App.dayKey(d);
      byDay[key] = { total: 0, ac: 0 };
      days.push({ key: key, date: d });
    }
    subs.forEach(function (s) {
      const d = new Date(s.createdAt);
      const key = App.dayKey(d);
      if (byDay[key]) {
        byDay[key].total++;
        if (s.status === 'ac') byDay[key].ac++;
      }
    });
    let streak = 0;
    (function () {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      function has(day) { return byDay[App.dayKey(day)] && byDay[App.dayKey(day)].total > 0; }
      if (!has(d)) {
        d.setDate(d.getDate() - 1);
        if (!has(d)) return;
      }
      while (has(d)) { streak++; d.setDate(d.getDate() - 1); }
    })();
    const maxDay = Math.max(1, days.reduce(function (m, d) { return Math.max(m, byDay[d.key].total); }, 0));
    const bars = days.map(function (d, idx) {
      const v = byDay[d.key];
      const hp = v.total ? Math.max(3, Math.round(v.total / maxDay * 100)) : 0;
      const ap = v.total ? Math.round(v.ac / v.total * 100) : 0;
      const label = (idx % 5 === 0 || idx === 29) ? String(d.date.getDate()) : '';
      return '<div class="bar-col" title="' + esc(d.key) + '：' + v.total + ' 次提交 / ' + v.ac + ' 次 AC">' +
        '<div class="bar-stack"><div class="bar-total" style="height:' + hp + '%;display:flex;flex-direction:column;justify-content:flex-end;">' +
        '<div class="bar-ac" style="height:' + ap + '%"></div></div></div>' +
        '<div class="bar-label">' + label + '</div></div>';
    }).join('');

    const tagStat = new Map();
    S.problems.forEach(function (p) {
      const tags = (p.knowledge && p.knowledge.length) ? p.knowledge : (p.tags || []);
      tags.forEach(function (t) {
        let it = tagStat.get(t);
        if (!it) { it = { name: t, total: 0, solved: 0 }; tagStat.set(t, it); }
        it.total++;
        if (solvedSet.has(p.id)) it.solved++;
      });
    });
    const tagRows = Array.from(tagStat.values()).sort(function (a, b) {
      return (b.total - a.total) || a.name.localeCompare(b.name);
    });
    const tagTable = tagRows.length ? '<div class="table-wrap"><table class="tbl"><thead><tr>' +
      '<th>知识点 / 标签</th><th class="right">题目数</th><th class="right">已通过</th><th>AC 率</th></tr></thead><tbody>' +
      tagRows.map(function (t) {
        const pct = t.total ? Math.round(t.solved / t.total * 100) : 0;
        return '<tr><td>' + esc(t.name) + '</td><td class="right">' + t.total + '</td><td class="right">' + t.solved + '</td>' +
          '<td><div style="display:flex;align-items:center;gap:8px;"><div class="progress"><i style="width:' + pct + '%"></i></div>' +
          '<span class="small muted mono">' + pct + '%</span></div></td></tr>';
      }).join('') + '</tbody></table></div>'
      : '<div class="muted small">题目还没有标签 / 知识点，添加题目时可以填写。</div>';

    App.setApp(
      '<div class="page-head"><div><h1 class="page-title">统计</h1>' +
      '<div class="page-sub">用户「' + esc(S.user) + '」的学习数据 · 只统计已完成判题的提交</div></div></div>' +
      '<div class="stat-cards">' +
      '<div class="stat-card ok"><div class="stat-num">' + solvedSet.size + '</div><div class="stat-label">已通过题目（任意语言 AC）</div></div>' +
      '<div class="stat-card"><div class="stat-num">' + subs.length + '</div><div class="stat-label">总提交次数</div></div>' +
      '<div class="stat-card accent"><div class="stat-num">' + rate + '%</div><div class="stat-label">提交 AC 率</div></div>' +
      '<div class="stat-card"><div class="stat-num">' + streak + '</div><div class="stat-label">连续刷题天数</div></div>' +
      '</div>' +
      '<div class="chart-card"><h3 class="chart-title">近 30 天每日刷题量</h3><div class="chart">' + bars + '</div>' +
      '<div class="muted small" style="margin-top:6px;">浅色为当日提交总数，深色为其中 AC 的提交数；悬停查看日期。</div></div>' +
      '<div class="chart-card"><h3 class="chart-title">知识点 AC 率</h3>' + tagTable + '</div>'
    );
  });

  function cookieStatus(site) {
    const c = (S.cookies || {})[site];
    if (!c || !c.saved) return '未保存';
    return '已保存 · ' + (c.source || 'manual') + ' · ' + App.fmtDate(c.savedAt) + ' · ' + (c.length || 0) + ' 字节';
  }

  const SITES = [
    { id: 'luogu', name: '洛谷 Luogu' },
    { id: 'nowcoder', name: '牛客 Nowcoder' },
    { id: 'jisuanke', name: '计蒜客 Jisuanke' },
    { id: 'vjudge', name: 'Vjudge' },
    { id: 'pintia', name: '拼题A PTA' }
  ];

  function envHTML() {
    const env = S.env;
    if (!env) return '<div class="muted small">环境未检测。</div>';
    const names = { gdb: 'GDB' };
    App.LANG_ORDER.forEach(function (k) { names[k] = App.langName(k); });
    const order = App.LANG_ORDER.concat(['gdb']);
    return '<div class="env-scroll"><div class="env-grid">' + order.map(function (k) {
      const c = env.compilers[k] || {};
      const req = c.required ? ' <span class="badge free">必装</span>' : '';
      const badge = c.ok ? '<span class="badge free">已就绪</span>' : '<span class="badge exam">未检测到</span>';
      const standards = Array.isArray(c.standards) && c.standards.length
        ? c.standards.map(function (s) {
          return '<span class="chip" title="' + (s.ok === false ? '不可用' : '可用') + '">' + esc(s.label || s.id) + (s.ok === false ? '✗' : '') + '</span>';
        }).join(' ')
        : '';
      return '<div class="env-item"><div class="name">' + names[k] + ' ' + badge + '</div>' +
        '<div class="path">' + esc(c.path || '—') + '</div>' +
        '<div class="ver">' + esc(c.version || '') + '</div>' +
        (standards ? '<div style="margin-top:5px;">' + standards + '</div>' : '') +
        '</div>';
    }).join('') + '</div></div>';
  }

  /* 判题执行方式卡片：Linux 显示 isolate 状态与模式选择，Windows 固定本机进程。 */
  function sandboxCardHTML(sb) {
    sb = sb || {};
    if (!S.online) {
      return '<div class="settings-card"><div class="settings-title">判题执行方式</div>' +
        '<div class="notice-box">离线单文件版不能编译 / 判题。完整版在 Windows 上固定本机进程判题；Debian / Ubuntu 安装 isolate 后启用沙箱，其他 Linux 发行版使用本机进程。</div></div>';
    }
    const iso = sb.isolate || {};
    const isWin = sb.platform === 'win32';
    const isIso = sb.backend === 'isolate';
    const canInstall = !isWin && iso.debianFamily !== false;
    const desc = isIso
      ? '编译与运行都在 isolate 沙箱内：无网络、只读系统目录、看不到本机文件与 data 目录，超时 / 内存 / 进程数由沙箱强制限制'
      : '在服务所在机器上直接编译并运行，无文件系统 / 网络隔离，只受超时、内存与输出上限约束';
    let html = '<div class="settings-card"><div class="settings-title">判题执行方式</div>' +
      '<div class="env-item"><div class="name">当前后端</div><div class="ver"><b>' + esc(isIso ? 'isolate 沙箱' : '本机进程') + '</b>（' + esc(desc) + '）</div></div>';
    if (isWin) {
      html += '<div class="muted small" style="margin-top:8px;">Windows 上不启用 isolate，判题固定使用本机进程；Debian / Ubuntu 安装 isolate 后会自动启用沙箱，其他 Linux 发行版使用本机进程。</div>';
      html += '</div>';
      return html;
    }
    html += '<div class="env-item"><div class="name">isolate</div><div class="ver">' +
      (iso.available ? '<b>可用</b>' + (iso.version ? ' · 版本 ' + esc(iso.version) : '') + (iso.cgMode ? ' · cgroup 内存限额' : ' · rlimit 限额') : '<b>不可用</b>') +
      (iso.cgMode ? ' · cg-keeper ' + esc(iso.cgKeeper || '未知') : '') + '</div></div>';
    if (!iso.available && iso.reason) {
      html += '<div class="notice-box">' + esc(iso.reason) + '</div>';
      if (canInstall) {
        html += '<div class="muted small" style="margin-top:6px;">一键修复（在项目目录执行，需要管理员权限）：' +
          '<span class="mono">sudo bash tools/isolate-setup.sh</span>；它会把当前用户加入 <span class="mono">isolate</span> 组并设置 ACL，无需重新登录。</div>' +
          '<div class="actions-row"><button class="btn small" id="copyIsoFixBtn">复制修复命令</button></div>';
      } else {
        html += '<div class="muted small" style="margin-top:6px;">本项目 Linux 沙箱仅支持 Debian / Ubuntu 系；当前发行版请直接使用本机进程判题，无需安装 isolate。</div>';
      }
    }
    html += '<div class="notice-box" style="margin-top:10px;">固定策略：检测到 isolate 可用时始终使用沙箱；只有 isolate 整体不可用时才使用本机进程，设置页不提供切换到本机的选项。</div>' +
      '<div class="actions-row"><button class="btn small" id="sandboxRefreshBtn"' + (S.online ? '' : ' disabled') + '>重新检测 isolate</button>' +
      '<span class="small muted">' + (canInstall
        ? 'Debian / Ubuntu 一键安装：<span class="mono">sudo bash tools/isolate-setup.sh</span>'
        : 'Linux 沙箱仅支持 Debian / Ubuntu') + '</span></div>' +
      '</div>';
    return html;
  }

  /* 账户卡片：当前账号、角色与切换/改密/退出入口 */
  function accountCardHTML() {
    if (!S.online) {
      return '<div class="settings-card"><div class="settings-title">账户</div>' +
        '<div class="notice-box">离线单文件版不校验账号，所有操作都在本机浏览器中进行（用户名固定为 ' + esc(S.user) + '）。' +
        '运行 <span class="mono">node server.js</span> 后使用完整的多用户登录。</div></div>';
    }
    const u = S.auth.user || { name: S.user, role: 'user' };
    const roleText = u.role === 'admin' ? '管理员（可清空全部做题记录）' : '普通用户';
    return '<div class="settings-card"><div class="settings-title">账户</div>' +
      '<div class="account-line"><b class="mono">' + esc(u.name) + '</b>' +
      (u.role === 'admin' ? '<span class="badge exam">管理员</span>' : '<span class="badge free">普通用户</span>') +
      '<span class="muted small">' + esc(roleText) + '</span></div>' +
      '<div class="muted small" style="margin-top:6px;">账号由用户名与密码登录；每个账号的提交、草稿、通知与考试成绩彼此独立，题库、题单与代码模板全站共享。' +
      '初始账号 <span class="mono">user</span> / 密码 <span class="mono">user</span>，建议登录后立即修改。</div>' +
      '<div class="actions-row" style="margin-top:10px;">' +
      '<button class="btn small primary" id="accSwitchBtn">切换账户</button>' +
      '<button class="btn small" id="accPassBtn">修改密码</button>' +
      '<button class="btn small danger" id="accLogoutBtn">退出登录</button></div></div>';
  }

  /* 个人信息：导出/导入 JSON（提交、题单、私有题目、草稿与进度） */
  function profileCardHTML() {
    if (!S.online) {
      return '<div class="settings-card"><div class="settings-title">个人信息备份</div>' +
        '<div class="notice-box">离线单文件版不连接账号数据，导出/导入需在完整版中使用。</div></div>';
    }
    const mySubs = (S.submissions || []).filter(function (s) { return s.user === S.user; });
    const solved = new Set();
    mySubs.forEach(function (s) { if (s.status === 'ac' && s.phase === 'done') solved.add(s.problemId); });
    const myLists = (S.lists || []).filter(function (l) { return l && l.owner === S.user; });
    return '<div class="settings-card"><div class="settings-title">个人信息备份</div>' +
      '<div class="muted small">导出当前账号的做题提交、个人题单、私有导入题目、草稿与题单进度为 JSON。' +
      '不包含密码、会话、API Key 等敏感凭据；导入为合并模式，不会覆盖已有账号数据。</div>' +
      '<div class="muted small" style="margin-top:6px;">当前：' + mySubs.length + ' 条提交 · ' + solved.size +
      ' 道已通过 · ' + myLists.length + ' 个个人题单</div>' +
      '<div class="actions-row" style="margin-top:10px;">' +
      '<button class="btn small primary" id="profileExportBtn">导出个人信息 JSON</button>' +
      '<button class="btn small" id="profileImportBtn">导入个人信息</button>' +
      '<input type="file" id="profileFile" accept=".json,application/json" style="display:none;">' +
      '<span class="small muted" id="profileImportHint">导入前建议先导出一份当前数据留档。</span></div></div>';
  }

  /* AI 编题：每用户模型配置 + 管理员授权 */
  function aiCardHTML(info) {
    if (!S.online) {
      return '<div class="settings-card"><div class="settings-title">AI 编题</div><div class="notice-box">离线单文件版不连接外部模型。</div></div>';
    }
    if (!info) return '<div class="settings-card"><div class="settings-title">AI 编题</div><div class="muted small">配置读取失败，请刷新页面重试。</div></div>';
    const c = info.config || {};
    const isAdmin = !!(S.auth.user && S.auth.user.role === 'admin');
    const allowed = !!info.allowed;
    const providers = (info.providers || []).map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === (c.provider || 'doubao') ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
    const accounts = S.auth.accounts || [];
    const permRows = isAdmin && accounts.length ? accounts.map(function (u) {
      return '<label class="small" style="display:flex;gap:6px;align-items:center;"><input type="checkbox" data-ai-user="' + esc(u.name) + '"' + (u.aiAllowed || u.role === 'admin' ? ' checked' : '') + (u.role === 'admin' ? ' disabled' : '') + '> ' + esc(u.name) + (u.role === 'admin' ? '（管理员）' : '') + '</label>';
    }).join('') : '<span class="muted small">仅管理员可分配权限。</span>';
    const body = allowed ? (
      '<div class="form-grid">' +
      '<div class="field"><label>模型平台</label><select id="aiProvider" class="select">' + providers + '</select></div>' +
      '<div class="field"><label>模型名</label><input id="aiModel" class="input" value="' + esc(c.model || '') + '"></div>' +
      '<div class="field"><label>BaseURL</label><input id="aiBase" class="input" value="' + esc(c.baseUrl || '') + '"></div>' +
      '<div class="field"><label>温度（0–2）</label><input id="aiTemp" class="input" type="number" min="0" max="2" step="0.1" value="' + esc(c.temperature == null ? 0.3 : c.temperature) + '"></div>' +
      '</div>' +
      '<div class="field" style="margin-top:10px;"><label>API Key（加密保存，不回显明文）</label><input id="aiKey" class="input" type="password" autocomplete="off" placeholder="' + (c.hasKey ? '已保存 ' + esc(c.keyHint || '') + '，留空保持不变' : '输入 API Key') + '"></div>' +
      '<div class="actions-row"><button class="btn small primary" id="aiSaveBtn">保存模型配置</button>' +
      '<button class="btn small" id="aiTestBtn">测试连接</button>' +
      '<button class="btn small danger" id="aiClearKeyBtn">清除 Key</button>' +
      '<span class="small muted">Key 只存在本机账号数据中，使用 AES-GCM 加密；主密钥在环境变量或 data/ai-master.key。</span></div>'
    ) : '<div class="notice-box">当前账号没有 AI 编题权限，请联系管理员在下方授权。</div>';
    return '<div class="settings-card"><div class="settings-title">AI 编题</div>' +
      '<div class="muted small" style="margin-bottom:8px;">选择平台与模型后，可在「添加题目」页使用 AI 编题。六家均按 OpenAI 兼容接口调用。</div>' +
      body +
      '<div style="margin-top:14px;border-top:1px solid var(--border);padding-top:10px;"><b class="small">授权用户</b><div class="actions-row" style="margin-top:6px;">' + permRows + '</div></div></div>';
  }

  /* 数据维护卡片：清空做题记录（两步确认，题库不动） */
  function dangerCardHTML() {
    const all = (S.submissions || []).length;
    const mine = (S.submissions || []).filter(function (x) { return x.user === S.user; }).length;
    return '<div class="settings-card"><div class="settings-title">数据维护</div>' +
      '<div class="env-item"><div class="name">清空做题记录</div><div class="ver">删除提交与由它派生的成绩，<b>不删除题面与题库</b></div></div>' +
      '<div class="muted small" style="margin-top:8px;">当前共 <b>' + all + '</b> 条提交，其中你的 <b>' + mine + '</b> 条。' +
      '清空后题库的通过标记、统计进度、题单与考试成绩都会归零；题目、测试数据、题单、模板、Cookie、草稿保留。' +
      '操作不可撤销，需要留档请先备份 <span class="mono">data/submissions.json</span>。</div>' +
      '<div class="actions-row"><button class="btn danger" id="clearRecordsBtn"' + (S.online ? '' : ' disabled') + '>清空做题记录…</button>' +
      (S.online ? '' : '<span class="small muted">离线单文件版没有服务端记录，此功能不可用。</span>') + '</div></div>';
  }

  App.route('settings', async function () {
    if (S.online) { try { await App.loadCookies(); } catch (e) { S.cookies = S.cookies || {}; } }
    if (S.online) { try { await App.loadSandbox(); } catch (e) { S.sandbox = S.sandbox || null; } }
    let aiInfo = null;
    if (S.online) { try { aiInfo = await App.api('/api/ai/config'); } catch (e) { aiInfo = null; } }
    const env = S.env || {};
    const siteRows = SITES.map(function (site) {
      return '<div class="site-row" data-site="' + site.id + '">' +
        '<div class="top"><b>' + site.name + '</b>' +
        '<span class="cookie-status" data-cookie-status="' + site.id + '">' + esc(cookieStatus(site.id)) + '</span>' +
        '<span class="spacer"></span>' +
        '<button class="btn small" data-act="auto"' + (S.online ? '' : ' disabled') + '>自动读取浏览器 Cookie</button></div>' +
        '<textarea placeholder="手动粘贴 Cookie：name1=value1; name2=value2" ' + (S.online ? '' : 'disabled') + '></textarea>' +
        '<div class="actions-row"><button class="btn small" data-act="saveCookie"' + (S.online ? '' : ' disabled') + '>保存 Cookie</button>' +
        '<span class="small muted">仅保存在本机 data/cookies.json；自动读取支持 Windows Chrome / Edge（v20 加密暂不支持）。</span></div></div>';
    }).join('');

    const tplLangs = App.LANG_ORDER;
    App.setApp(
      '<div class="page-head"><div><h1 class="page-title">设置</h1>' +
      '<div class="page-sub">个人偏好、编译器路径、站外 Cookie 与每语言代码模板</div></div></div>' +
      accountCardHTML() +
      profileCardHTML() +
      aiCardHTML(aiInfo) +

      '<div class="settings-card"><div class="settings-title">外观</div>' +
      '<div class="form-grid"><div class="field"><label>主题</label><select id="setTheme" class="select">' +
      '<option value="system"' + ((S.theme === 'system' || ['dark', 'light'].indexOf(S.theme) < 0) ? ' selected' : '') + '>跟随系统</option>' +
      '<option value="dark"' + (S.theme === 'dark' ? ' selected' : '') + '>深色（VS Code 2026 Dark）</option>' +
      '<option value="light"' + (S.theme === 'light' ? ' selected' : '') + '>浅色（VS Code 2026 Light）</option></select></div></div>' +
      '<div class="muted small">跟随系统时，随操作系统深浅色自动切换；也可固定为深色或浅色。</div></div>' +

      '<div class="settings-card"><div class="settings-title">编辑器与界面</div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>Tab 长度</label><select id="setTabSize" class="select">' +
      [2,4,8].map(function(n){return '<option value="'+n+'"'+(n===S.editorTabSize?' selected':'')+'>'+n+' 空格</option>';}).join('') + '</select></div>' +
      '<div class="field"><label>默认编辑模式</label><select id="setEditorMode" class="select">' +
      '<option value="default"'+(S.editorMode==='default'?' selected':'')+'>默认（普通文本）</option>' +
      '<option value="vim"'+(S.editorMode==='vim'?' selected':'')+'>Vim（基础按键）</option>' +
      '<option value="emacs"'+(S.editorMode==='emacs'?' selected':'')+'>Emacs（基础按键）</option></select></div>' +
      '<div class="field"><label>代码字体</label><select id="setCodeFont" class="select">' +
      [['','默认等宽'],['"Fira Code", monospace','Fira Code'],['"JetBrains Mono", monospace','JetBrains Mono'],['"Cascadia Code", monospace','Cascadia Code'],['Consolas, monospace','Consolas'],['"Source Code Pro", monospace','Source Code Pro']].map(function(x){return '<option value="'+x[0]+'"'+(S.editorFontFamily===x[0]?' selected':'')+'>'+x[1]+'</option>';}).join('') +
      '</select></div>' +
      '<div class="field"><label>代码字号</label><select id="setFontSize" class="select">' +
      [12,13,14,15,16,17,18,19,20,22,24].map(function(n){return '<option value="'+n+'"'+(n===S.editorFontSize?' selected':'')+'>'+n+' px</option>';}).join('') + '</select></div>' +
      '<div class="field"><label>默认格式化</label><select id="setFormat" class="select">' +
      '<option value="kr"'+(S.editorFormat==='kr'?' selected':'')+'>KR 风格</option><option value="allman"'+(S.editorFormat==='allman'?' selected':'')+'>Allman 风格</option></select></div>' +
      '<div class="field"><label>壁纸背景</label><input type="file" id="wallpaperFile" class="input" accept="image/*"></div>' +
      '</div>' +
      '<div class="actions-row"><button class="btn small" id="wallpaperClearBtn">清除壁纸</button><span class="small muted">壁纸只保存在本机浏览器；代码框会裁取壁纸的一部分作为背景。图片过大会自动压缩。</span></div>' +
      '<div id="wallpaperPreview" class="muted small" style="margin-top:6px;">' + (S.wallpaper ? '已设置壁纸' : '未设置壁纸') + '</div></div>' +

      '<div class="settings-card"><div class="settings-title">题库 / 题单 / 考试语言列（最多 8 个）</div>' +
      '<div class="home-lang-scroll">' + App.LANG_ORDER.map(function (l) {
        return '<label class="home-lang-item"><input type="checkbox" name="homeLang" value="' + esc(l) + '"' +
          (S.homeLangs.indexOf(l) >= 0 ? ' checked' : '') + '> ' + esc(App.LANGS[l].name) + '</label>';
      }).join('') + '</div>' +
      '<div class="actions-row"><button class="btn small primary" id="saveHomeLangsBtn">保存首页语言</button>' +
      '<span class="small muted" id="homeLangHint">已选 ' + S.homeLangs.length + ' / 8</span></div>' +
      '<div class="muted small">首页题库、题单详情与模拟考试表格只显示所选语言；「最后提交时间」列始终保留，不受选择影响。</div></div>' +

      '<div class="settings-card"><div class="settings-title">编译器环境</div>' +
      (S.online ? '' : '<div class="notice-box">当前为离线单文件版，只能编辑代码，不能编译 / 判题。运行 <span class="mono">node server.js</span> 后访问 http://localhost:28500 使用完整功能。</div>') +
      envHTML() +
      '<div class="path-scroll"><div class="form-grid path-grid" style="margin-top:10px;">' +
      App.LANG_ORDER.map(function (l) {
        const it = App.LANGS[l];
        const key = it.pathKey;
        const cur = (env.pathsConfigured || {})[key] || '';
        return '<div class="field"><label>' + esc(it.name) + ' 路径（' + esc(key) + '）</label>' +
          '<input id="path_' + esc(key) + '" class="input" value="' + esc(cur) + '" placeholder="自动检测' + (l === 'go' ? '，如 /usr/local/go/bin/go' : '') + '"></div>';
      }).join('') +
      '<div class="field"><label>GDB 路径（gdb）</label><input id="path_gdb" class="input" value="' + esc((env.pathsConfigured || {}).gdb || '') + '" placeholder="自动检测"></div>' +
      '</div></div>' +
      '<div class="actions-row"><button class="btn small primary" id="savePathsBtn"' + (S.online ? '' : ' disabled') + '>保存路径并重新检测</button>' +
      '<button class="btn small" id="redetectBtn"' + (S.online ? '' : ' disabled') + '>仅重新检测（清空自定义路径）</button>' +
      '<span class="small muted">平台：' + esc(env.platform || '') + ' ' + esc(env.arch || '') + ' · Linux 默认使用 /usr/bin/gcc、g++、python3 等。</span></div></div>' +

      sandboxCardHTML(S.sandbox) +

      '<div class="settings-card"><div class="settings-title">站外题库 Cookie（实验性 / 拉取功能大概率失败）</div>' +
      (S.online ? '' : '<div class="notice-box">离线版不可用。</div>') +
      '<div id="cookiesBox">' + siteRows + '</div></div>' +

      '<div class="settings-card"><div class="settings-title">每语言代码模板</div>' +
      '<div class="template-tabs">' + tplLangs.map(function (l) {
        return '<button class="tab' + (l === 'cpp' ? ' active' : '') + '" data-lang="' + l + '">' + esc(App.LANGS[l].name) + '</button>';
      }).join('') + '</div>' +
      '<textarea id="tplText" class="input" rows="12" spellcheck="false" style="font-family:var(--mono);font-size:12px;"></textarea>' +
      '<div class="actions-row"><button class="btn small primary" id="saveTplBtn">保存模板</button>' +
      '<span class="small muted">新建代码或点击题目页「模板」时使用。</span></div></div>' +

      '<div class="settings-card"><div class="settings-title">快捷键与说明</div>' +
      '<div class="md"><ul>' +
      '<li><span class="kbd">Ctrl</span> + <span class="kbd">Enter</span> 提交代码；<span class="kbd">Ctrl</span> + <span class="kbd">S</span> 保存草稿</li>' +
      '<li><span class="kbd">Ctrl</span> + <span class="kbd">Space</span> 触发补全；输入时自动弹出简洁补全（关键字、变量、函数等）</li>' +
      '<li>输入 <span class="mono">( [ { " \'</span> 自动补全配对字符；<span class="kbd">Tab</span> / <span class="kbd">Shift+Tab</span> 缩进</li>' +
      '<li><span class="kbd">Ctrl</span> + <span class="kbd">/</span> 切换行注释</li>' +
      '<li>默认忽略行末空格、CRLF 与末尾空行差异；题面或样例明确要求时可开启严格比对</li>' +
      '<li>提交号：使用 CSPRNG 生成 14 位 Base62（<span class="mono">0-9A-Za-z</span>，如 <span class="mono">7Kf3Qm9xT2pL8c</span>），不可预测、不可顺序枚举</li>' +
      '</ul><p class="muted small">安全提示：本系统会在本机直接编译并运行你提交的代码（带超时 / 内存 / 输出限制），请勿运行来源不明的恶意代码。服务仅监听 127.0.0.1:28500（仅本机可访问），不对局域网或公网开放。</p></div></div>' +

      dangerCardHTML()
    );

    const tplState = { lang: 'cpp', drafts: Object.assign({}, S.templates) };
    const tplText = App.$('#tplText');
    function loadTpl(lang) {
      tplText.value = tplState.drafts[lang] != null ? tplState.drafts[lang] : (App.FALLBACK_TEMPLATES[lang] || '');
    }
    loadTpl('cpp');
    App.$$('.template-tabs .tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        tplState.drafts[tplState.lang] = tplText.value;
        tplState.lang = tab.getAttribute('data-lang');
        App.$$('.template-tabs .tab').forEach(function (t) { t.classList.remove('active'); });
        tab.classList.add('active');
        loadTpl(tplState.lang);
      });
    });

    const accSwitch = App.$('#accSwitchBtn');
    if (accSwitch) accSwitch.addEventListener('click', function () { App.openSwitchModal(); });
    const accPass = App.$('#accPassBtn');
    if (accPass) accPass.addEventListener('click', function () { App.openChangePasswordModal(); });
    const accLogout = App.$('#accLogoutBtn');
    if (accLogout) accLogout.addEventListener('click', function () { App.doLogout(); });

    const profileExport = App.$('#profileExportBtn');
    if (profileExport) profileExport.addEventListener('click', async function () {
      this.disabled = true;
      try {
        const data = await App.api('/api/profile/export');
        const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
        App.downloadJSON(data, 'ojq-profile-' + S.user + '-' + stamp + '.json');
        App.toast('个人信息已导出', 'ok');
      } catch (e) {
        App.toast('导出失败：' + e.message, 'err');
      } finally { this.disabled = false; }
    });
    const profileImport = App.$('#profileImportBtn');
    const profileFile = App.$('#profileFile');
    if (profileImport && profileFile) {
      profileImport.addEventListener('click', function () { profileFile.click(); });
      profileFile.addEventListener('change', async function () {
        const file = this.files && this.files[0];
        this.value = '';
        if (!file) return;
        if (!confirm('将把文件中的做题记录、题单与草稿合并到当前账号「' + S.user + '」，不会覆盖已有数据。继续导入？')) return;
        profileImport.disabled = true;
        const hint = App.$('#profileImportHint');
        if (hint) hint.textContent = '正在导入…';
        try {
          const text = await file.text();
          let payload;
          try { payload = JSON.parse(text); } catch (e) { throw new Error('JSON 格式错误'); }
          const r = await App.api('/api/profile/import', { method: 'POST', body: JSON.stringify(payload) });
          const m = (r && r.summary) || {};
          const msg = '导入完成：提交 ' + (m.submissionsImported || 0) + ' 条（跳过 ' + (m.submissionsSkipped || 0) +
            '），题单 ' + (m.listsCreated || 0) + ' 个，私有题目 ' + (m.problemsCreated || 0) + ' 道，草稿 ' + (m.draftsImported || 0) + ' 条';
          App.toast(msg, 'ok');
          if (hint) hint.textContent = msg;
          App.onRoute();
        } catch (e) {
          App.toast('导入失败：' + e.message, 'err');
          if (hint) hint.textContent = '导入失败：' + e.message;
        } finally { profileImport.disabled = false; }
      });
    }
    const themeSel = App.$('#setTheme');
    if (themeSel) themeSel.addEventListener('change', function () {
      S.theme = this.value;
      try { localStorage.setItem('ojq.theme', S.theme); } catch (e) { /* ignore */ }
      App.applyTheme();
    });

    const homeChecks = App.$$('input[name="homeLang"]');
    const homeHint = App.$('#homeLangHint');
    function updateHomeLangHint() {
      if (homeHint) homeHint.textContent = '已选 ' + App.$$('input[name="homeLang"]:checked').length + ' / 8';
    }
    homeChecks.forEach(function (el) {
      el.addEventListener('change', function () {
        if (App.$$('input[name="homeLang"]:checked').length > 8) {
          this.checked = false;
          App.toast('首页/题单/考试语言最多选择 8 个', 'err');
        }
        updateHomeLangHint();
      });
    });
    const saveHomeLangsBtn = App.$('#saveHomeLangsBtn');
    if (saveHomeLangsBtn) saveHomeLangsBtn.addEventListener('click', function () {
      const list = App.$$('input[name="homeLang"]:checked').map(function (el) { return el.value; });
      App.setHomeLangs(list);
      updateHomeLangHint();
      App.toast('题库/题单/考试语言列已保存', 'ok');
    });

    const tabSizeSel = App.$('#setTabSize');
    if (tabSizeSel) tabSizeSel.addEventListener('change', function () {
      S.editorTabSize = Number(this.value) || 4;
      try { localStorage.setItem('ojq.tabSize', String(S.editorTabSize)); } catch (e) { /* ignore */ }
      document.documentElement.style.setProperty('--ed-tab-size', S.editorTabSize);
    });
    const modeSel = App.$('#setEditorMode');
    if (modeSel) modeSel.addEventListener('change', function () {
      S.editorMode = ['default','vim','emacs'].indexOf(this.value) >= 0 ? this.value : 'default';
      try { localStorage.setItem('ojq.editorMode', S.editorMode); } catch (e) { /* ignore */ }
    });
    const codeFontSel = App.$('#setCodeFont');
    if (codeFontSel) codeFontSel.addEventListener('change', function () {
      S.editorFontFamily = this.value;
      try { localStorage.setItem('ojq.codeFont', S.editorFontFamily); } catch (e) { /* ignore */ }
      App.applyUiPrefs();
    });
    const setFontSel = App.$('#setFontSize');
    if (setFontSel) setFontSel.addEventListener('change', function () {
      S.editorFontSize = Number(this.value) || 13;
      try { localStorage.setItem('ojq.fontSize', String(S.editorFontSize)); } catch (e) { /* ignore */ }
    });
    const formatSel = App.$('#setFormat');
    if (formatSel) formatSel.addEventListener('change', function () {
      S.editorFormat = this.value === 'allman' ? 'allman' : 'kr';
      try { localStorage.setItem('ojq.format', S.editorFormat); } catch (e) { /* ignore */ }
    });
    const wallFile = App.$('#wallpaperFile');
    if (wallFile) wallFile.addEventListener('change', function () {
      const file = this.files && this.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = function () {
        const img = new Image();
        img.onload = function () {
          const max = 1800;
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          try {
            S.wallpaper = canvas.toDataURL('image/jpeg', 0.82);
            localStorage.setItem('ojq.wallpaper', S.wallpaper);
            App.applyUiPrefs();
            const prev = App.$('#wallpaperPreview');
            if (prev) prev.textContent = '已设置壁纸';
            App.toast('壁纸已应用', 'ok');
          } catch (e) { App.toast('壁纸保存失败（可能超出浏览器存储限制）', 'err'); }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
    const wallClear = App.$('#wallpaperClearBtn');
    if (wallClear) wallClear.addEventListener('click', function () {
      S.wallpaper = '';
      try { localStorage.removeItem('ojq.wallpaper'); } catch (e) { /* ignore */ }
      App.applyUiPrefs();
      const prev = App.$('#wallpaperPreview');
      if (prev) prev.textContent = '未设置壁纸';
      App.toast('壁纸已清除', 'ok');
    });

    async function doSavePaths(clear) {
      const btn = App.$('#savePathsBtn');
      btn.disabled = true;
      try {
        const paths = {};
        if (!clear) {
          const keys = {};
          App.LANG_ORDER.forEach(function (l) { keys[App.LANGS[l].pathKey] = true; });
          keys.gdb = true;
          Object.keys(keys).forEach(function (k) {
            const el = App.$('#path_' + k);
            if (!el) return;
            const v = el.value.trim();
            if (v) paths[k] = v;
          });
          if (!Object.keys(paths).length) { App.toast('请输入至少一个路径，或使用「仅重新检测」', 'err'); return; }
        }
        await App.saveConfig(clear ? {} : paths);
        App.toast('环境已重新检测', 'ok');
        App.onRoute();
      } catch (e) {
        App.toast('保存失败：' + e.message, 'err');
      } finally { btn.disabled = false; }
    }
    App.$('#savePathsBtn').addEventListener('click', function () { doSavePaths(false); });
    App.$('#redetectBtn').addEventListener('click', function () { doSavePaths(true); });

    const sbRefresh = App.$('#sandboxRefreshBtn');
    if (sbRefresh) {
      sbRefresh.addEventListener('click', async function () {
        const btn = this;
        btn.disabled = true;
        try {
          await App.loadSandbox(true);
          App.toast('已重新检测判题隔离', 'ok');
          App.onRoute();
        } catch (e) {
          App.toast('检测失败：' + e.message, 'err');
          btn.disabled = false;
        }
      });
    }

    const copyIso = App.$('#copyIsoFixBtn');
    if (copyIso) {
      copyIso.addEventListener('click', function () {
        const cmd = 'sudo bash tools/isolate-setup.sh';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(cmd).then(function () {
            App.toast('已复制：' + cmd, 'ok');
          }).catch(function () {
            App.toast('请手动执行：' + cmd);
          });
        } else {
          App.toast('请手动执行：' + cmd);
        }
      });
    }

    function aiFormBody(extra) {
      const body = Object.assign({
        provider: App.$('#aiProvider').value,
        model: App.$('#aiModel').value.trim(),
        baseUrl: App.$('#aiBase').value.trim(),
        temperature: Number(App.$('#aiTemp').value) || 0
      }, extra || {});
      const key = App.$('#aiKey').value.trim();
      if (key) body.apiKey = key;
      return body;
    }
    function fillAiProvider(p) {
      const cur = (info.providers || []).find(function (x) { return x.id === p; });
      if (!cur) return;
      if (!App.$('#aiModel').value.trim() || App.$('#aiModel').value === '') App.$('#aiModel').value = cur.model;
      if (!App.$('#aiBase').value.trim() || App.$('#aiBase').value === '') App.$('#aiBase').value = cur.baseUrl;
    }
    if (App.$('#aiProvider')) {
      App.$('#aiProvider').addEventListener('change', function () { fillAiProvider(this.value); });
    }
    if (App.$('#aiSaveBtn')) {
      App.$('#aiSaveBtn').addEventListener('click', async function () {
        this.disabled = true;
        try {
          await App.api('/api/ai/config', { method: 'PUT', body: JSON.stringify(aiFormBody()) });
          App.toast('AI 配置已加密保存', 'ok');
          App.onRoute();
        } catch (e) { App.toast('保存失败：' + e.message, 'err'); this.disabled = false; }
      });
    }
    if (App.$('#aiTestBtn')) {
      App.$('#aiTestBtn').addEventListener('click', async function () {
        this.disabled = true;
        try {
          const r = await App.api('/api/ai/test', { method: 'POST', body: JSON.stringify(aiFormBody()) });
          App.toast('连接成功：' + (r.reply || 'OK'), 'ok');
        } catch (e) { App.toast('连接失败：' + e.message, 'err'); }
        finally { this.disabled = false; }
      });
    }
    if (App.$('#aiClearKeyBtn')) {
      App.$('#aiClearKeyBtn').addEventListener('click', async function () {
        if (!confirm('确定清除已保存的 API Key？')) return;
        try {
          await App.api('/api/ai/config', { method: 'PUT', body: JSON.stringify({ clearKey: true, provider: App.$('#aiProvider').value, model: App.$('#aiModel').value.trim(), baseUrl: App.$('#aiBase').value.trim(), temperature: Number(App.$('#aiTemp').value) || 0 }) });
          App.toast('API Key 已清除', 'ok');
          App.onRoute();
        } catch (e) { App.toast('清除失败：' + e.message, 'err'); }
      });
    }
    App.$$('[data-ai-user]').forEach(function (chk) {
      chk.addEventListener('change', async function () {
        try {
          await App.api('/api/users/ai', { method: 'POST', body: JSON.stringify({ name: this.getAttribute('data-ai-user'), allowed: this.checked }) });
          App.toast('AI 权限已更新', 'ok');
        } catch (e) { this.checked = !this.checked; App.toast('权限更新失败：' + e.message, 'err'); }
      });
    });

    const clearBtn = App.$('#clearRecordsBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () { openClearStep1(); });
    }

    function openClearStep1() {
      const all = (S.submissions || []).length;
      const mine = (S.submissions || []).filter(function (x) { return x.user === S.user; }).length;
      const isAdmin = !!(S.auth.user && S.auth.user.role === 'admin');
      App.modal({
        title: '清空做题记录（第 1 步 / 共 2 步）',
        body: '<div class="notice-box">接下来会删除做题记录本身及由它派生的成绩，<b>题面与题库不受影响</b>。</div>' +
          '<div class="md"><ul>' +
          '<li>删除：提交代码、逐测试点结果、AC 状态、运行时间与内存记录</li>' +
          '<li>随之归零：题库通过标记、统计页进度、题单与考试成绩、连续解题天数</li>' +
          '<li>保留：题目与测试数据、题单与比赛、模板、Cookie、草稿、站内通知</li>' +
          '<li>不可撤销；需要留档请先备份 <span class="mono">data/submissions.json</span></li>' +
          '</ul></div>' +
          '<div class="form-grid"><div class="field"><label>清空范围</label>' +
          '<label class="small"' + (isAdmin ? '' : ' title="仅管理员可以清空全部用户的记录"') + '><input type="radio" name="clearScope" value="all"' +
          (isAdmin ? ' checked' : ' disabled') + '> 全部记录（' + all + ' 条）' + (isAdmin ? '' : ' · 仅管理员') + '</label>' +
          '<label class="small" style="margin-left:14px;"><input type="radio" name="clearScope" value="user"' +
          ((mine > 0 && !isAdmin) ? ' checked' : (mine > 0 ? '' : ' disabled')) + '> 仅我的记录（' + mine + ' 条）</label>' +
          '</div></div>',
        footer: [
          { text: '取消', cls: 'ghost', onClick: function (close) { close(); } },
          {
            text: '下一步', cls: 'danger', onClick: function (close) {
              const picked = document.querySelector('#modal-root input[name="clearScope"]:checked');
              const scope = picked && picked.value === 'user' ? 'user' : 'all';
              close();
              openClearStep2(scope);
            }
          }
        ]
      });
    }

    function openClearStep2(scope) {
      const word = '清空做题记录';
      const scopeText = scope === 'user' ? '仅你的做题记录' : '全部做题记录（所有用户）';
      App.modal({
        title: '清空做题记录（第 2 步 / 共 2 步）',
        body: '<div>即将清空 <b>' + esc(scopeText) + '</b>。请逐字输入 <span class="mono">' + word + '</span> 确认：</div>' +
          '<input id="clearWordInput" class="input" autocomplete="off" spellcheck="false" placeholder="' + word + '" style="margin-top:10px;">' +
          '<div class="muted small" style="margin-top:6px;">只有输入完全一致，服务端才会执行清空；题库与题面不会被删除。</div>',
        footer: [
          { text: '取消', cls: 'ghost', onClick: function (close) { close(); } },
          {
            text: '确认清空', cls: 'danger', onClick: function (close) {
              const input = document.getElementById('clearWordInput');
              const val = input ? input.value.trim() : '';
              if (val !== word) {
                App.toast('确认词不正确，未执行清空', 'err');
                if (input) { input.focus(); input.select(); }
                return;
              }
              close();
              runClearRecords(scope, val);
            }
          }
        ],
        onMount: function () {
          const input = document.getElementById('clearWordInput');
          if (input) input.focus();
        }
      });
    }

    async function runClearRecords(scope, word) {
      try {
        const r = await App.clearSubmissions({ confirm: word, scope: scope, user: S.user });
        App.toast('已清空 ' + (r && r.removed) + ' 条做题记录', 'ok');
        App.onRoute();
      } catch (e) {
        App.toast('清空失败：' + e.message, 'err');
      }
    }

    App.$('#saveTplBtn').addEventListener('click', async function () {
      tplState.drafts[tplState.lang] = tplText.value;
      this.disabled = true;
      try {
        await App.saveTemplates(Object.assign({}, S.templates, tplState.drafts));
        App.toast('模板已保存', 'ok');
      } catch (e) {
        App.toast('模板保存失败：' + e.message, 'err');
      } finally { this.disabled = false; }
    });

    const cookiesBox = App.$('#cookiesBox');
    if (cookiesBox) {
      cookiesBox.addEventListener('click', async function (e) {
        const btn = e.target.closest('[data-act]');
        if (!btn) return;
        const row = btn.closest('.site-row');
        const site = row.getAttribute('data-site');
        if (btn.getAttribute('data-act') === 'saveCookie') {
          const ta = row.querySelector('textarea');
          const val = ta.value.trim();
          if (!val) { App.toast('请先粘贴 Cookie', 'err'); return; }
          btn.disabled = true;
          try {
            await App.saveCookie(site, val);
            ta.value = '';
            row.querySelector('[data-cookie-status]').textContent = cookieStatus(site);
            App.toast('Cookie 已保存', 'ok');
          } catch (err) {
            App.toast('保存失败：' + err.message, 'err');
          } finally { btn.disabled = false; }
        } else if (btn.getAttribute('data-act') === 'auto') {
          btn.disabled = true;
          App.toast('正在从浏览器读取 Cookie…');
          try {
            await App.autoCookie(site);
            App.$$('[data-cookie-status]').forEach(function (el) {
              el.textContent = cookieStatus(el.getAttribute('data-cookie-status'));
            });
            App.toast('自动读取成功（请重试拉取）', 'ok');
          } catch (err) {
            App.toast('自动读取失败：' + err.message, 'err');
          } finally { btn.disabled = false; }
        }
      });
    }
  });
})();
