// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';
(function () {
  const App = window.App;
  const S = App.S;
  const esc = App.esc;

  const listFilters = App.listFilters = { kw: '', source: '', tags: [], status: '', page: 1, pageSize: 20 };
  const DEFAULT_TAGS = App.DEFAULT_TAGS || ['洛谷', '牛客', 'VJudge', '拼题A', '基础', '算法', 'NOI', '拔高'];

  function problemTagFilterHTML(tags, selected, allowAdd) {
    const picked = Array.isArray(selected) ? selected : [];
    return '<details class="tag-filter-details"><summary>标签筛选' + (picked.length ? '（' + picked.length + '）' : '') + '</summary>' +
      '<div class="tag-filter tag-filter-scroll">' +
      '<input type="search" class="input tag-search" data-problem-tag-search placeholder="搜索标签…">' +
      tags.map(function (t) {
        return '<label class="tag-choice"><input type="checkbox" data-problem-tag="' + esc(t) + '"' +
          (picked.indexOf(t) >= 0 ? ' checked' : '') + '> #' + esc(t) + '</label>';
      }).join('') + '</div></details>' +
      (allowAdd ? '<button type="button" class="btn small" data-problem-tag-add>+ 新增标签</button>' : '');
  }

  function bindProblemTagFilter(state, render) {
    function attach(el) {
      el.addEventListener('change', function () {
        const tag = el.getAttribute('data-problem-tag');
        const idx = state.tags.indexOf(tag);
        if (el.checked && idx < 0) state.tags.push(tag);
        if (!el.checked && idx >= 0) state.tags.splice(idx, 1);
        state.page = 1;
        render();
      });
    }
    App.$$('input[data-problem-tag]').forEach(attach);
    function filterProblemTagChoices() {
      const kw = String((App.$('[data-problem-tag-search]') || {}).value || '').trim().toLowerCase();
      App.$$('.tag-filter-details .tag-choice').forEach(function (label) {
        label.style.display = (!kw || label.textContent.toLowerCase().indexOf(kw) >= 0) ? '' : 'none';
      });
    }
    const tagSearch = App.$('[data-problem-tag-search]');
    if (tagSearch) tagSearch.addEventListener('input', filterProblemTagChoices);
    const add = App.$('[data-problem-tag-add]');
    if (add) add.addEventListener('click', function () {
      const raw = window.prompt('新增标签名称（最多 40 字）：');
      if (raw == null) return;
      const tag = String(raw).trim().slice(0, 40);
      if (!tag) { App.toast('标签名不能为空', 'err'); return; }
      const already = App.$$('input[data-problem-tag]').some(function (x) { return x.value === tag; });
      if (already) {
        App.toast('标签已存在', 'err'); return;
      }
      App.addCustomTag(tag);
      const box = App.$('.tag-filter-details .tag-filter');
      if (box) {
        const label = document.createElement('label');
        label.className = 'tag-choice';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = tag;
        cb.setAttribute('data-problem-tag', tag);
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' #' + tag));
        box.appendChild(label);
        attach(cb);
        filterProblemTagChoices();
      }
      App.toast('标签已添加：' + tag, 'ok');
    });
  }

  function examWindow(list) {
    if (!list || list.mode !== 'exam') return false;
    const now = Date.now();
    const s = Date.parse(list.start || 0), e = Date.parse(list.end || 0);
    return !!(s && e && now >= s && now <= e);
  }
  App.examWindow = examWindow;

  App.watchSubmission = function (sid, host, opts) {
    opts = opts || {};
    let tries = 0;
    function schedule(ms) {
      const t = setTimeout(tick, ms);
      App.addTimer(function () { clearTimeout(t); });
    }
    async function tick() {
      if (!host.isConnected) return;
      let sub;
      try { sub = await App.getSubmission(sid); }
      catch (e) {
        if (tries++ < 3) { schedule(1200); return; }
        host.innerHTML = '<div class="error-box">获取判题结果失败：' + esc(e.message) + '</div>';
        return;
      }
      if (!host.isConnected) return;
      try {
        if (opts.fullRender) opts.fullRender(sub);
        else host.innerHTML = App.resultHTML(sub);
      } catch (e) { /* ignore render race */ }
      if (sub.phase === 'done') {
        if (App.showLimitWarning) App.showLimitWarning(sub);
        if (sub.status === 'ac') {
          if (opts.confetti !== false) App.confetti();
          if (!opts.silent) App.toast('恭喜 AC！', 'ok');
        } else if (!opts.silent) {
          App.toast('判题完成：' + App.stLabel(sub.status), sub.status === 'ce' ? 'err' : '');
        }
        App.refreshSubmissions();
        if (opts.onDone) opts.onDone(sub);
        return;
      }
      schedule(600);
    }
    tick();
  };

  function publicProblemsView() {
    const state = App.listFilters;
    const sources = Array.from(new Set(S.problems.map(function (p) { return p.source; }).filter(Boolean))).sort();
    const tagSet = new Set(DEFAULT_TAGS);
    App.getCustomTags().forEach(function (t) { tagSet.add(t); });
    S.problems.forEach(function (p) {
      (p.tags || []).forEach(function (t) { tagSet.add(t); });
      (p.knowledge || []).forEach(function (t) { tagSet.add(t); });
    });
    const tags = Array.from(tagSet);

    function filtered() {
      const kw = state.kw.trim().toLowerCase();
      return S.problems.filter(function (p) {
        if (kw) {
          const hay = (p.id + ' ' + p.title + ' ' + (p.source || '') + ' ' + (p.tags || []).join(' ') + ' ' + (p.knowledge || []).join(' ')).toLowerCase();
          if (hay.indexOf(kw) < 0) return false;
        }
        if (state.source && p.source !== state.source) return false;
        if (state.tags.length) {
          const all = (p.tags || []).concat(p.knowledge || []);
          for (const t of state.tags) if (all.indexOf(t) < 0) return false;
        }
        return true;
      });
    }

    App.setApp(
      '<div class="page-head"><div><h1 class="page-title">题库</h1>' +
      '<div class="page-sub">共 ' + S.problems.length + ' 题 · 游客只读 · 登录后可提交代码、保存草稿和查看个人记录</div></div>' +
      '<span class="spacer"></span><button class="btn primary" id="guestProblemsLogin">登录 / 注册</button></div>' +
      '<div class="filters">' +
      '<input id="problemSearchOpen" class="input search-launch" readonly placeholder="分类搜索题目（按 /）">' +
      '<input id="fKw" class="input" placeholder="搜索题号 / 标题 / 标签 / 知识点" value="' + esc(state.kw) + '">' +
      '<select id="fSource" class="select"><option value="">全部来源</option>' +
      sources.map(function (s) { return '<option value="' + esc(s) + '"' + (state.source === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
      '</select>' +
      problemTagFilterHTML(tags, state.tags, !App.isGuest()) + '</div>' +
      '<div id="problemTableBox"></div>' +
      '<div id="problemPager"></div>' +
      '<div id="countInfo" class="muted small" style="margin-top:8px;"></div>'
    );
    const box = App.$('#problemTableBox');
    const pager = App.$('#problemPager');
    const countInfo = App.$('#countInfo');
    function render() {
      const all = filtered();
      const slice = App.pageSlice(all, state.page, state.pageSize);
      state.page = slice.page;
      state.pageSize = slice.pageSize;
      box.innerHTML = App.problemsTableHTML(slice.rows, {}, { langs: App.homeLangs() });
      App.bindProblemsTable(box);
      pager.innerHTML = App.pagerHTML(slice);
      App.bindPager(pager, {
        total: slice.total, page: slice.page, pageSize: slice.pageSize,
        onChange: function (next) { state.page = next.page; state.pageSize = next.pageSize; render(); }
      });
      countInfo.textContent = slice.total
        ? '显示 ' + slice.start + '–' + slice.end + ' / ' + slice.total + ' 题 · 游客只读'
        : '没有符合条件的题目 · 游客只读';
    }
    render();
    App.bindProblemSearchLauncher('problemSearchOpen', { problems: S.problems, title: '分类搜索题目' });
    App.$('#fKw').addEventListener('input', App.debounce(function (e) {
      state.kw = e.target.value; state.page = 1; render();
    }, 120));
    App.$('#fSource').addEventListener('change', function (e) { state.source = e.target.value; state.page = 1; render(); });
    bindProblemTagFilter(state, render);
    App.$('#guestProblemsLogin').addEventListener('click', function () {
      App.showLogin('登录后可提交代码并查看个人记录');
    });
  }

  App.route('problems', async function () {
    if (App.isGuest()) { publicProblemsView(); return; }
    const meta = App.computeProblemMeta(S.submissions.filter(function (s) { return s.user === S.user; }));
    const sources = Array.from(new Set(S.problems.map(function (p) { return p.source; }).filter(Boolean))).sort();
    const tagSet = new Set(DEFAULT_TAGS);
    App.getCustomTags().forEach(function (t) { tagSet.add(t); });
    S.problems.forEach(function (p) {
      (p.tags || []).forEach(function (t) { tagSet.add(t); });
      (p.knowledge || []).forEach(function (t) { tagSet.add(t); });
    });
    const tags = Array.from(tagSet);
    function statusOf(p) {
      const m = meta[p.id];
      if (!m) return 'todo';
      const anyAC = Object.keys(m.langs).some(function (l) { return m.langs[l].ac; });
      if (anyAC) return 'ac';
      if (m.latest || Object.keys(m.langs).length) return 'tried';
      return 'todo';
    }
    function filtered() {
      const kw = listFilters.kw.trim().toLowerCase();
      return S.problems.filter(function (p) {
        if (kw) {
          const hay = (p.id + ' ' + p.title + ' ' + (p.source || '') + ' ' + (p.tags || []).join(' ') + ' ' + (p.knowledge || []).join(' ')).toLowerCase();
          if (hay.indexOf(kw) < 0) return false;
        }
        if (listFilters.source && p.source !== listFilters.source) return false;
        if (listFilters.tags.length) {
          const all = (p.tags || []).concat(p.knowledge || []);
          for (const t of listFilters.tags) if (all.indexOf(t) < 0) return false;
        }
        if (listFilters.status) {
          const st = statusOf(p);
          if (listFilters.status === 'todo' && st !== 'todo') return false;
          if (listFilters.status === 'ac' && st !== 'ac') return false;
          if (listFilters.status === 'tried' && st !== 'tried') return false;
        }
        return true;
      });
    }
    App.setApp(
      '<div class="page-head"><div><h1 class="page-title">题库</h1>' +
      '<div class="page-sub">共 ' + S.problems.length + ' 题 · 行末空格默认忽略（可在题目中开启严格比对） · 每种语言单独记录 AC 状态</div></div>' +
      '<span class="spacer"></span>' +
      '<button class="btn" id="importBtn">导入题目包</button>' +
      '<button class="btn" id="exportAllBtn">导出全部</button>' +
      '<button class="btn" id="exportStatementsBtn">导出题面 zip</button>' +
      '<button class="btn" id="statementsPdfBtn">导出题面 PDF</button>' +
      '<button class="btn" id="fetchBtn">拉取站外题目</button>' +
      '<a class="btn" href="#/new-problem">添加题目</a>' +
      '<button class="btn" id="reloadBtn">刷新</button></div>' +
      '<div class="filters">' +
      '<input id="problemSearchOpen" class="input search-launch" readonly placeholder="分类搜索题目（按 /）">' +
      '<input id="fKw" class="input" placeholder="搜索题号 / 标题 / 标签 / 知识点" value="' + esc(listFilters.kw) + '">' +
      '<select id="fSource" class="select"><option value="">全部来源</option>' +
      sources.map(function (s) { return '<option value="' + esc(s) + '"' + (listFilters.source === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
      '</select>' +
      problemTagFilterHTML(tags, listFilters.tags, !App.isGuest()) +
      '<select id="fStatus" class="select">' +
      '<option value="">全部状态</option>' +
      '<option value="todo"' + (listFilters.status === 'todo' ? ' selected' : '') + '>未尝试</option>' +
      '<option value="tried"' + (listFilters.status === 'tried' ? ' selected' : '') + '>有提交未通过</option>' +
      '<option value="ac"' + (listFilters.status === 'ac' ? ' selected' : '') + '>已通过</option>' +
      '</select></div>' +
      '<div id="batchBar" class="batch-bar" style="display:none;">' +
      '<span>已选 <b id="batchCount">0</b> 题</span>' +
      '<button class="btn small" id="batchAddList">加入现有题单</button>' +
      '<button class="btn small" id="batchNewList">新建题单并加入</button>' +
      '<button class="btn danger small" id="batchDelete">批量删除</button>' +
      '<button class="btn ghost small" id="batchClear">取消选择</button></div>' +
      '<div id="problemTableBox"></div>' +
      '<div id="problemPager"></div>' +
      '<div id="countInfo" class="muted small" style="margin-top:8px;"></div>'
    );
    const box = App.$('#problemTableBox');
    const pager = App.$('#problemPager');
    const countInfo = App.$('#countInfo');
    const selected = new Set();

    function selectedIds() {
      return Array.from(selected).filter(function (id) {
        return S.problems.some(function (p) { return p.id === id; });
      });
    }

    function syncBatchBar() {
      const bar = App.$('#batchBar');
      const count = App.$('#batchCount');
      if (!bar || !count) return;
      count.textContent = selectedIds().length;
      bar.style.display = selectedIds().length ? 'flex' : 'none';
    }

    function bindSelection(rows) {
      const all = App.$('#selectAllProblems');
      if (all) {
        const visible = rows.map(function (p) { return p.id; });
        const chosen = visible.filter(function (id) { return selected.has(id); }).length;
        all.checked = !!visible.length && chosen === visible.length;
        all.indeterminate = chosen > 0 && chosen < visible.length;
        all.addEventListener('change', function () {
          visible.forEach(function (id) {
            if (all.checked) selected.add(id);
            else selected.delete(id);
          });
          App.$$('.row-select', box).forEach(function (input) { input.checked = all.checked; });
          syncBatchBar();
        });
      }
      App.$$('.row-select', box).forEach(function (input) {
        input.checked = selected.has(input.value);
        input.addEventListener('change', function () {
          if (input.checked) selected.add(input.value);
          else selected.delete(input.value);
          const allBox = App.$('#selectAllProblems');
          if (allBox) {
            const visible = rows.map(function (p) { return p.id; });
            const chosen = visible.filter(function (id) { return selected.has(id); }).length;
            allBox.checked = !!visible.length && chosen === visible.length;
            allBox.indeterminate = chosen > 0 && chosen < visible.length;
          }
          syncBatchBar();
        });
      });
      syncBatchBar();
    }

    function render() {
      const all = filtered();
      const slice = App.pageSlice(all, listFilters.page, listFilters.pageSize);
      listFilters.page = slice.page;
      listFilters.pageSize = slice.pageSize;
      box.innerHTML = App.problemsTableHTML(slice.rows, meta, { selectable: true, langs: App.homeLangs() });
      App.bindProblemsTable(box);
      bindSelection(slice.rows);
      pager.innerHTML = App.pagerHTML(slice);
      App.bindPager(pager, {
        total: slice.total, page: slice.page, pageSize: slice.pageSize,
        onChange: function (next) { listFilters.page = next.page; listFilters.pageSize = next.pageSize; render(); }
      });
      countInfo.textContent = slice.total
        ? '显示 ' + slice.start + '–' + slice.end + ' / ' + slice.total + ' 题 · 状态按当前用户「' + S.user + '」统计'
        : '没有符合条件的题目 · 状态按当前用户「' + S.user + '」统计';
    }
    render();
    App.bindProblemSearchLauncher('problemSearchOpen', { problems: S.problems, title: '分类搜索题目' });
    App.$('#fKw').addEventListener('input', App.debounce(function (e) {
      listFilters.kw = e.target.value; listFilters.page = 1; render();
    }, 120));
    App.$('#fSource').addEventListener('change', function (e) { listFilters.source = e.target.value; listFilters.page = 1; render(); });
    bindProblemTagFilter(listFilters, render);
    App.$('#fStatus').addEventListener('change', function (e) { listFilters.status = e.target.value; listFilters.page = 1; render(); });
    App.$('#fetchBtn').addEventListener('click', openFetchModal);
    App.$('#batchClear').addEventListener('click', function () {
      selected.clear();
      App.$$('.row-select', box).forEach(function (input) { input.checked = false; });
      syncBatchBar();
    });
    App.$('#batchDelete').addEventListener('click', async function () {
      const ids = selectedIds();
      if (!ids.length) { App.toast('请先选择题目', 'err'); return; }
      if (!window.confirm('确定删除选中的 ' + ids.length + ' 道题？此操作不可撤销。')) return;
      this.disabled = true;
      let deleted = 0;
      const failed = [];
      for (const id of ids) {
        try { await App.deleteProblem(id); deleted++; }
        catch (e) { failed.push(id + '：' + e.message); }
      }
      await App.ensureData(true);
      selected.clear();
      App.onRoute();
      if (failed.length) App.toast('已删除 ' + deleted + ' 题，失败 ' + failed.length + ' 题：' + failed[0], 'err');
      else App.toast('已删除 ' + deleted + ' 道题', 'ok');
    });
    App.$('#batchAddList').addEventListener('click', function () {
      const ids = selectedIds();
      if (!ids.length) { App.toast('请先选择题目', 'err'); return; }
      if (!S.lists.length) { App.toast('还没有题单，请先新建题单', 'err'); return; }
      const body = '<div class="notice-box">将选中的 ' + ids.length + ' 道题加入现有题单；已在题单中的题目不会重复添加。</div>' +
        '<div class="field"><label>目标题单</label><select id="batchListTarget" class="select">' +
        S.lists.map(function (l) {
          return '<option value="' + esc(l.id) + '">' + esc(l.name) + '（' + (l.problemIds || []).length + ' 题）</option>';
        }).join('') + '</select></div>';
      App.modal({
        title: '加入现有题单', body: body,
        footer: [
          { text: '取消', onClick: function (close) { close(); } },
          { text: '加入', cls: 'primary', onClick: async function (close) {
            const target = S.lists.find(function (l) { return l.id === App.$('#batchListTarget').value; });
            if (!target) { App.toast('题单不存在', 'err'); return; }
            const merged = Array.from(new Set((target.problemIds || []).concat(ids)));
            try {
              await App.saveList(Object.assign({}, target, { problemIds: merged }), target.id);
              selected.clear();
              close();
              await App.ensureData(true);
              App.onRoute();
              App.toast('已将 ' + ids.length + ' 道题加入「' + target.name + '」', 'ok');
            } catch (e) { App.toast('加入失败：' + e.message, 'err'); }
          } }
        ]
      });
    });
    App.$('#batchNewList').addEventListener('click', function () {
      const ids = selectedIds();
      if (!ids.length) { App.toast('请先选择题目', 'err'); return; }
      const body = '<div class="notice-box">将选中的 ' + ids.length + ' 道题加入一个新题单（自由练习）。</div>' +
        '<div class="field"><label>题单名称</label><input id="batchListName" class="input" maxlength="100" placeholder="例如：我的练习集合"></div>';
      App.modal({
        title: '新建题单并加入', body: body,
        footer: [
          { text: '取消', onClick: function (close) { close(); } },
          { text: '创建并加入', cls: 'primary', onClick: async function (close) {
            const name = App.$('#batchListName').value.trim();
            if (!name) { App.toast('请输入题单名称', 'err'); return; }
            try {
              const list = await App.saveList({ name: name, description: '从题库批量加入', mode: 'free', scoring: 'acm', problemIds: ids });
              selected.clear();
              close();
              await App.ensureData(true);
              App.toast('已创建题单「' + list.name + '」并加入 ' + ids.length + ' 题', 'ok');
              location.hash = '#/list/' + encodeURIComponent(list.id);
            } catch (e) { App.toast('创建失败：' + e.message, 'err'); }
          } }
        ]
      });
    });

    const importInput = document.createElement('input');
    importInput.type = 'file';
    importInput.accept = '.zip,application/zip';
    importInput.style.display = 'none';
    document.body.appendChild(importInput);
    App.addTimer(function () { importInput.remove(); });
    App.$('#importBtn').addEventListener('click', function () {
      if (!S.online) { App.toast('离线单文件版不支持导入', 'err'); return; }
      importInput.value = '';
      importInput.click();
    });
    importInput.addEventListener('change', async function () {
      const f = importInput.files && importInput.files[0];
      if (!f) return;
      if (f.size > 48 * 1024 * 1024) { App.toast('压缩包过大（上限 48 MB）', 'err'); return; }
      App.toast('正在导入 ' + f.name + ' …');
      try {
        const b64 = await App.fileToBase64(f);
        const r = await App.importPack(b64, { keepId: true, overwrite: false });
        App.toast('导入完成：新增/更新 ' + r.created.length + ' 题，跳过 ' + r.skipped.length + ' 题', 'ok');
        await App.ensureData(true);
        await App.loadNotifications();
        App.onRoute();
      } catch (e) {
        App.toast('导入失败：' + e.message, 'err');
      }
    });
    App.$('#exportAllBtn').addEventListener('click', async function () {
      if (!S.online) { App.toast('离线单文件版不支持导出', 'err'); return; }
      this.disabled = true;
      try {
        await App.downloadExport('/api/problems/export', {}, 'ojq-problems-' + S.problems.length + '.zip');
        App.toast('已开始下载题目包', 'ok');
      } catch (e) { App.toast('导出失败：' + e.message, 'err'); }
      finally { this.disabled = false; }
    });
    App.$('#exportStatementsBtn').addEventListener('click', async function () {
      if (!S.online) { App.toast('离线单文件版不支持导出', 'err'); return; }
      const ids = filtered().map(function (p) { return p.id; });
      if (!ids.length) { App.toast('当前筛选没有题目', 'err'); return; }
      this.disabled = true;
      try {
        await App.downloadStatements(ids, 'ojq-statements-' + ids.length + '.zip');
        App.toast('已开始下载题面包（含样例与测试点）', 'ok');
      } catch (e) { App.toast('导出失败：' + e.message, 'err'); }
      finally { this.disabled = false; }
    });
    App.$('#statementsPdfBtn').addEventListener('click', function () {
      const rows = filtered();
      if (!rows.length) { App.toast('当前筛选没有题目', 'err'); return; }
      App.printProblems(rows, { title: '题库题面 · ' + rows.length + ' 题' });
    });
    App.$('#reloadBtn').addEventListener('click', async function () {
      this.disabled = true;
      try {
        await App.ensureData(true);
        App.toast('已刷新', 'ok');
        App.onRoute();
      } catch (e) {
        App.toast('刷新失败：' + e.message, 'err');
      } finally { this.disabled = false; }
    });
  });

  function openFetchModal() {
    if (!S.online) { App.toast('离线单文件版无法拉取站外题目', 'err'); return; }
    const sites = [
      { id: 'luogu', name: '洛谷 Luogu' },
      { id: 'nowcoder', name: '牛客 Nowcoder' },
      { id: 'jisuanke', name: '计蒜客 Jisuanke' },
      { id: 'vjudge', name: 'Vjudge' },
      { id: 'pintia', name: '拼题A PTA' }
    ];

    function showCollection(collection, usedCookie) {
      const items = Array.isArray(collection && collection.items) ? collection.items : [];
      if (!items.length) {
        App.toast('题单中没有解析到题目', 'err');
        return;
      }
      const body =
        '<div class="notice-box">已识别为牛客题单《' + esc(collection.title || '') + '》，共 ' + items.length +
        ' 题。请选择一题继续拉取，拉取后进入「添加题目」核对题面、样例与限制。</div>' +
        '<div class="test-rows" style="max-height:380px;overflow:auto;">' +
        items.map(function (it, i) {
          return '<label class="inline" style="display:flex;gap:8px;align-items:flex-start;padding:7px 4px;border-bottom:1px solid var(--line);">' +
            '<input type="radio" name="fx_col_item" value="' + esc(it.id) + '"' + (i === 0 ? ' checked' : '') + '>' +
            '<span><b class="mono">' + esc(it.label || ('NC' + it.id)) + '</b> · ' + esc(it.title || '') +
            (it.tags && it.tags.length ? '<br><span class="small muted">' + it.tags.map(function (t) { return '#' + esc(t); }).join(' ') + '</span>' : '') +
            '</span></label>';
        }).join('') +
        '</div>';
      App.modal({
        title: '牛客题单 · ' + (collection.title || collection.id || ''),
        body: body,
        footer: [
          { text: '取消', onClick: function (close) { close(); } },
          {
            text: '拉取所选题目', cls: 'primary', onClick: async function (close) {
              const checked = App.$('input[name="fx_col_item"]:checked');
              if (!checked) { App.toast('请选择一道题目', 'err'); return; }
              App.toast('正在拉取，请稍候…');
              try {
                const rr = await App.fetchExternal(collection.origin || 'nowcoder', checked.value);
                if (!rr || !rr.problem) throw new Error('返回数据为空');
                S.fetchedDraft = rr.problem;
                close();
                App.toast('拉取成功' + (rr.usedCookie ? '（已使用保存的 Cookie）' : '（未使用 Cookie）'), 'ok');
                location.hash = '#/new-problem';
              } catch (e) {
                App.toast('拉取失败：' + e.message, 'err');
              }
            }
          }
        ]
      });
    }

    const m = App.modal({
      title: '拉取站外题目（实验性 / 大概率失败）',
      body:
        '<div class="notice-box">该功能标记为 BUG 状态：各站页面结构与反爬策略经常变化，拉取通常会失败，且题面/样例可能不完整。' +
        '系统会尝试自动读取本机 Chrome / Edge 的登录 Cookie；若失败，可在「设置」中手动粘贴 Cookie。请遵守各站点服务条款，仅用于个人学习。</div>' +
        '<div class="form-row"><label>站点</label><div><select id="fx_site" class="select">' +
        sites.map(function (s) { return '<option value="' + s.id + '">' + s.name + '</option>'; }).join('') +
        '</select></div></div>' +
        '<div class="field"><label>题号或题目 URL</label>' +
        '<input id="fx_query" class="input" placeholder="洛谷 P/B/CF/AT 等官方题号或链接 / 牛客 NCxxxx / PTA / 计蒜客完整题目链接"></div>' +
        '<div class="muted small">PTA 需要完整链接（/problem-sets/…/problems/…）；牛客题单链接会先列出题单中的题目供选择。</div>' +
        '<div class="muted small">拉取成功后进入「添加题目」页面，请核对题面、样例与限制后再保存。</div>',
      footer: [
        { text: '取消', onClick: function (close) { close(); } },
        {
          text: '开始拉取', cls: 'primary', onClick: async function (close) {
            const site = App.$('#fx_site').value;
            const query = App.$('#fx_query').value.trim();
            if (!query) { App.toast('请输入题号或 URL', 'err'); return; }
            App.toast('正在拉取，请稍候…');
            try {
              const r = await App.fetchExternal(site, query);
              if (r && r.collection) {
                close();
                showCollection(r.collection, r.usedCookie);
                return;
              }
              if (!r || !r.problem) throw new Error('返回数据为空');
              S.fetchedDraft = r.problem;
              close();
              App.toast('拉取成功' + (r.usedCookie ? '（已使用保存的 Cookie）' : '（未使用 Cookie）'), 'ok');
              location.hash = '#/new-problem';
            } catch (e) {
              App.toast('拉取失败：' + e.message, 'err');
            }
          }
        }
      ]
    });
    return m;
  }
  App.openFetchModal = openFetchModal;

  App.route('submissions', async function () {
    const users = Array.from(new Set(S.submissions.map(function (s) { return s.user; }).filter(Boolean))).sort();
    const problems = {};
    S.problems.forEach(function (p) { problems[p.id] = p; });
    const state = { user: 'all', status: 'all', kw: '' };
    App.setApp(
      '<div class="page-head"><div><h1 class="page-title">提交记录</h1>' +
      '<div class="page-sub">共 ' + S.submissions.length + ' 条 · 按提交时间倒序</div></div>' +
      '<span class="spacer"></span><button class="btn small" id="batchRejudgeBtn">批量重判</button><button class="btn ghost" id="subReload">刷新</button></div>' +
      '<div class="filters">' +
      '<select id="sfUser" class="select"><option value="all">全部用户</option>' +
      users.map(function (u) { return '<option value="' + esc(u) + '"' + (u === S.user ? ' data-me="1"' : '') + '>' + esc(u) + '</option>'; }).join('') +
      '</select>' +
      '<select id="sfStatus" class="select"><option value="all">全部状态</option>' +
      ['ac', 'wa', 'pe', 'ce', 're', 'tle', 'mle', 'ole', 'se'].map(function (st) {
        return '<option value="' + st + '">' + App.stLabel(st) + ' · ' + (App.STATUS_INFO[st] || {}).desc + '</option>';
      }).join('') +
      '</select>' +
      '<input id="sfKw" class="input" placeholder="搜索提交号 / 题目 / 用户">' +
      '</div>' +
      '<div id="subsBox"></div>'
    );
    const box = App.$('#subsBox');
    function render() {
      const kw = state.kw.trim().toLowerCase();
      let rows = S.submissions.filter(function (s) {
        if (state.user !== 'all' && s.user !== state.user) return false;
        if (state.status !== 'all' && (s.phase !== 'done' || s.status !== state.status)) return false;
        if (kw) {
          const p = problems[s.problemId] || {};
          const hay = (s.sid + ' ' + s.problemId + ' ' + (p.title || '') + ' ' + s.user).toLowerCase();
          if (hay.indexOf(kw) < 0) return false;
        }
        return true;
      });
      const total = rows.length;
      rows = rows.slice(0, 400);
      if (!rows.length) {
        box.innerHTML = '<div class="empty"><div class="big">暂无提交</div><div>去题库里写第一份代码吧</div></div>';
        return;
      }
      box.innerHTML = '<div class="table-wrap"><table class="tbl compact"><thead><tr>' +
        '<th>编号</th><th>用户</th><th>题目</th><th>语言</th><th>标准</th><th>状态</th>' +
        '<th class="right">用时</th><th class="right">内存</th><th class="right">得分</th><th class="right">提交时间</th>' +
        '</tr></thead><tbody>' + rows.map(function (s) {
          const p = problems[s.problemId];
          const st = s.phase !== 'done'
            ? '<span class="st st-running">' + (App.phaseText(s.phase) || '判题中') + '</span>'
            : '<span class="st st-' + (s.status || 'se') + '">' + App.stLabel(s.status) + '</span>';
          const score = s.maxScore ? s.score + '/' + s.maxScore : '—';
          return '<tr><td class="mono"><a href="#/submission/' + esc(s.sid) + '">' + esc(s.sid) + '</a></td>' +
            '<td>' + esc(s.user) + '</td>' +
            '<td>' + (p ? '<a href="#/problem/' + esc(p.id) + '"><span class="pid">' + esc(p.id) + '</span>' + esc(p.title) + '</a>' : esc(s.problemId)) + '</td>' +
            '<td>' + esc(App.langName(s.lang)) + '</td><td class="mono small">' + esc(s.std || '') + '</td>' +
            '<td>' + st + '</td>' +
            '<td class="right small">' + (s.phase === 'done' ? App.fmtTime(s.timeMs) : '—') + '</td>' +
            '<td class="right small">' + (s.phase === 'done' ? App.fmtMem(s.memoryKB) : '—') + '</td>' +
            '<td class="right small">' + score + '</td>' +
            '<td class="right small nowrap">' + App.fmtDate(s.createdAt) + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        (total > rows.length ? '<div class="muted small" style="margin-top:8px;">仅显示最近 ' + rows.length + ' 条，共 ' + total + ' 条符合条件</div>' : '');
    }
    App.$('#sfUser').addEventListener('change', function (e) { state.user = e.target.value; render(); });
    App.$('#sfStatus').addEventListener('change', function (e) { state.status = e.target.value; render(); });
    App.$('#sfKw').addEventListener('input', App.debounce(function (e) { state.kw = e.target.value; render(); }, 120));
    App.$('#batchRejudgeBtn').addEventListener('click', async function () {
      if (!S.online) { App.toast('离线单文件版不支持重判', 'err'); return; }
      const kw0 = state.kw.trim().toLowerCase();
      const rows0 = S.submissions.filter(function (s) {
        if (state.user !== 'all' && s.user !== state.user) return false;
        if (state.status !== 'all' && (s.phase !== 'done' || s.status !== state.status)) return false;
        if (kw0) {
          const p = problems[s.problemId] || {};
          const hay = (s.sid + ' ' + s.problemId + ' ' + (p.title || '') + ' ' + s.user).toLowerCase();
          if (hay.indexOf(kw0) < 0) return false;
        }
        return true;
      });
      if (!rows0.length) { App.toast('当前筛选没有提交记录', 'err'); return; }
      const n = Math.min(200, rows0.length);
      if (!window.confirm('将对当前筛选的最近 ' + n + ' 条提交重新判题，继续？')) return;
      this.disabled = true;
      try {
        const sids = rows0.slice(0, n).map(function (s) { return s.sid; });
        const r = await App.rejudgeBatch({ sids: sids });
        App.toast('已提交 ' + r.count + ' 条重判', 'ok');
        await App.refreshSubmissions();
        render();
      } catch (e) { App.toast('重判失败：' + e.message, 'err'); }
      finally { this.disabled = false; }
    });

    App.$('#subReload').addEventListener('click', async function () {
      this.disabled = true;
      try { await App.refreshSubmissions(); render(); App.toast('已刷新', 'ok'); }
      finally { this.disabled = false; }
    });
    const meOpt = App.$('#sfUser option[data-me="1"]');
    if (meOpt) { meOpt.selected = true; state.user = S.user; }
    render();
  });

  App.route('submission', async function (parts) {
    const sid = parts[1];
    App.setApp('<div class="loading"><span class="spin"></span> 正在加载提交 ' + esc(sid || '') + '…</div>');
    let sub;
    try { sub = await App.getSubmission(sid); }
    catch (e) {
      App.setApp('<div class="page-head"><h1 class="page-title">提交详情</h1></div><div class="empty"><div class="big">找不到提交</div><div>' + esc(e.message) + '</div></div>');
      return;
    }
    const p = S.problems.find(function (x) { return x.id === sub.problemId; });
    App.setApp(
      '<div class="page-head"><div><a class="page-sub" href="#/submissions">← 返回提交记录</a>' +
      '<h1 class="page-title">提交 <span class="mono">' + esc(sub.sid) + '</span></h1>' +
      '<div class="page-sub">' + (p ? '<a href="#/problem/' + esc(p.id) + '">' + esc(p.id) + ' · ' + esc(p.title) + '</a>' : esc(sub.problemId)) +
      ' · ' + esc(sub.user) + ' · ' + esc(App.langName(sub.lang)) + (sub.std ? ' · ' + esc(sub.std) : '') +
      ' · ' + App.fmtDate(sub.createdAt) + (sub.listId ? ' · 题单 ' + esc(sub.listId) : '') + '</div></div>' +
      '<span class="spacer"></span><button class="btn small" id="rejudgeBtn">重判</button>' +
      '<button class="btn small" id="copyCodeBtn">复制代码</button></div>' +
      '<div class="result-host" id="subResultHost" style="padding:0;">' + App.resultHTML(sub) + '</div>' +
      '<div class="settings-card" style="margin-top:14px;"><div class="settings-title">提交代码</div>' +
      '<pre class="code-view"><code>' + (sub.code ? window.OJEditor.highlight(sub.code, sub.lang) : '') + '</code></pre></div>'
    );
    const rejudgeBtn = App.$('#rejudgeBtn');
    if (rejudgeBtn) rejudgeBtn.addEventListener('click', async function () {
      if (!S.online) { App.toast('离线单文件版不支持重判', 'err'); return; }
      if (!window.confirm('按当前题目配置重新评测这条提交？')) return;
      this.disabled = true;
      try {
        await App.rejudgeSubmission(sid);
        App.toast('已进入重判队列', 'ok');
        App.onRoute();
      } catch (e) { App.toast('重判失败：' + e.message, 'err'); this.disabled = false; }
    });

    const copyBtn = App.$('#copyCodeBtn');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      navigator.clipboard.writeText(sub.code || '').then(function () { App.toast('代码已复制', 'ok'); },
        function () { App.toast('复制失败', 'err'); });
    });
    if (sub.phase !== 'done') {
      App.watchSubmission(sid, App.$('#subResultHost'), { silent: true, confetti: false });
    }
  });
})();
