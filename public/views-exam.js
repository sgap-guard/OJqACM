// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';
(function () {
  const App = window.App;
  const S = App.S;
  const esc = App.esc;

  function toLocalInput(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function listState(list) {
    if (list.mode !== 'exam') return '自由练习';
    const now = Date.now();
    const s = Date.parse(list.start || 0), e = Date.parse(list.end || 0);
    if (!s || !e) return '未设置时间';
    if (now < s) return '未开始';
    if (now > e) return '已结束';
    return '进行中';
  }

  function scoringLabel(l) {
    return l.scoring === 'points' ? '按测试点计分（部分分，无罚时）' : 'ACM 罚时（每次非 CE 失败 +20 分钟）';
  }

  const DEFAULT_LIST_TAGS = App.DEFAULT_TAGS || ['洛谷', '牛客', 'VJudge', '拼题A', '基础', '算法', 'NOI', '拔高'];
  const listFilterState = { kw: '', mode: '', tags: [] };

  function listTagsOf(list) {
    const out = [];
    (Array.isArray(list && list.tags) ? list.tags : []).forEach(function (t) {
      const tag = String(t || '').trim().slice(0, 40);
      if (tag && out.indexOf(tag) < 0) out.push(tag);
    });
    return out;
  }

  function knownListTags(extra) {
    const out = DEFAULT_LIST_TAGS.slice();
    function addTag(t) {
      const tag = String(t || '').trim().slice(0, 40);
      if (tag && out.indexOf(tag) < 0) out.push(tag);
    }
    (S.lists || []).forEach(function (l) { listTagsOf(l).forEach(addTag); });
    (extra || []).forEach(addTag);
    (App.getCustomTags ? App.getCustomTags() : []).forEach(addTag);
    return out;
  }

  function tagChipsHTML(list) {
    return listTagsOf(list).map(function (t) {
      return '<span class="chip">#' + esc(t) + '</span>';
    }).join('');
  }

  function listCardHTML(l, guest) {
    const count = (l.problemIds || []).length;
    const st = listState(l);
    const actions = guest
      ? '<div class="actions-row"><a class="btn small" href="#/list/' + esc(l.id) + '">打开</a></div>'
      : '<div class="actions-row"><a class="btn small" href="#/list/' + esc(l.id) + '">打开</a>' +
        '<button class="btn small" data-act="edit" data-id="' + esc(l.id) + '">编辑</button>' +
        '<button class="btn danger small" data-act="del" data-id="' + esc(l.id) + '">删除</button></div>';
    const tags = tagChipsHTML(l);
    return '<div class="list-card" data-list-id="' + esc(l.id) + '">' +
      '<div class="list-head"><span class="badge ' + (l.mode === 'exam' ? 'exam' : 'free') + '">' + (l.mode === 'exam' ? '考试' : '自由练习') + '</span>' +
      '<span class="badge ' + (l.scoring === 'points' ? 'points' : 'acm') + '">' + (l.scoring === 'points' ? '按测试点' : 'ACM') + '</span>' +
      '<span class="spacer"></span><span class="small muted">' + esc(l.id) + '</span></div>' +
      '<h3><a href="#/list/' + esc(l.id) + '">' + esc(l.name) + '</a></h3>' +
      '<div class="desc">' + esc(l.description || '（无描述）') + '</div>' +
      (tags ? '<div class="list-tags">' + tags + '</div>' : '') +
      '<div class="list-meta"><span>' + count + ' 题</span><span>' + esc(st) + '</span>' +
      (l.mode === 'exam' ? '<span>' + fmtRange(l.start, l.end) + '</span>' : '') + '</div>' +
      actions + '</div>';
  }

  App.route('lists', async function () {
    const guest = App.isGuest();
    function filteredLists() {
      const kw = listFilterState.kw.trim().toLowerCase();
      const need = listFilterState.tags;
      return (S.lists || []).filter(function (l) {
        if (kw) {
          const hay = (l.id + ' ' + l.name + ' ' + (l.description || '') + ' ' + listTagsOf(l).join(' ')).toLowerCase();
          if (hay.indexOf(kw) < 0) return false;
        }
        if (listFilterState.mode && l.mode !== listFilterState.mode) return false;
        if (need.length) {
          const tags = listTagsOf(l);
          for (const t of need) if (tags.indexOf(t) < 0) return false;
        }
        return true;
      });
    }
    function bindCards() {
      App.$$('#listGrid [data-act]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          const id = btn.getAttribute('data-id');
          const list = S.lists.find(function (l) { return l.id === id; });
          if (!list) return;
          if (btn.getAttribute('data-act') === 'edit') openListEditor(list);
          else {
            if (!window.confirm('确定删除题单《' + list.name + '》吗？（不会删除题目与提交记录）')) return;
            try {
              await App.deleteList(id);
              App.toast('题单已删除', 'ok');
              renderGrid();
            } catch (e) { App.toast('删除失败：' + e.message, 'err'); }
          }
        });
      });
    }
    function renderGrid() {
      const grid = App.$('#listGrid');
      if (!grid) return;
      const items = filteredLists();
      if (!S.lists.length) {
        grid.className = '';
        grid.innerHTML = '<div class="empty"><div class="big">还没有题单</div><div>新建一个自由练习或模拟考试题单</div></div>';
      } else if (!items.length) {
        grid.className = '';
        grid.innerHTML = '<div class="empty"><div class="big">没有符合条件的题单</div><div>调整关键词、类型或标签筛选</div></div>';
      } else {
        grid.className = 'list-grid';
        grid.innerHTML = items.map(function (l) { return listCardHTML(l, guest); }).join('');
      }
      const count = App.$('#listCount');
      if (count) count.textContent = '显示 ' + items.length + ' / ' + S.lists.length + ' 个题单';
      bindCards();
    }
    const tags = knownListTags();
    App.setApp('<div class="page-head"><div><h1 class="page-title">题单 / 考试</h1>' +
      '<div class="page-sub">自由练习或模拟考试；考试支持 ACM 罚时 / 按测试点计分、封榜与答卷导出</div></div>' +
      '<span class="spacer"></span>' + (guest ? '<span class="small muted">游客只读 · 登录后可创建和管理题单</span>'
        : '<button class="btn" id="importListBtn">导入外部题单</button>' +
          '<button class="btn primary" id="newListBtn">新建题单</button>') + '</div>' +
      '<div class="filters list-filters">' +
      '<input id="lf_kw" class="input" placeholder="搜索题单名称 / 描述 / ID" value="' + esc(listFilterState.kw) + '">' +
      '<select id="lf_mode" class="select">' +
      '<option value="">全部类型</option>' +
      '<option value="free"' + (listFilterState.mode === 'free' ? ' selected' : '') + '>自由练习</option>' +
      '<option value="exam"' + (listFilterState.mode === 'exam' ? ' selected' : '') + '>考试</option></select>' +
      '<span class="small muted">标签（需同时包含）</span><div class="tag-filter">' +
      '<input type="search" id="lf_tag_search" class="input tag-search" placeholder="搜索标签…">' +
      tags.map(function (t) {
        return '<label class="tag-choice"><input type="checkbox" data-list-tag="' + esc(t) + '"' +
          (listFilterState.tags.indexOf(t) >= 0 ? ' checked' : '') + '> #' + esc(t) + '</label>';
      }).join('') + '</div>' +
      (guest ? '' : '<button type="button" class="btn small" id="lf_add_tag">+ 新增标签</button>') +
      '<button class="btn small" id="lf_clear">清除筛选</button>' +
      '<span class="small muted" id="listCount"></span></div>' +
      '<div id="listGrid"></div>');
    const newListBtn = App.$('#newListBtn');
    if (newListBtn) newListBtn.addEventListener('click', function () { openListEditor(null); });
    const importListBtn = App.$('#importListBtn');
    if (importListBtn) importListBtn.addEventListener('click', openImportListModal);
    App.$('#lf_kw').addEventListener('input', App.debounce(function (e) {
      listFilterState.kw = e.target.value; renderGrid();
    }, 120));
    App.$('#lf_mode').addEventListener('change', function (e) { listFilterState.mode = e.target.value; renderGrid(); });
    function filterListTagChoices() {
      const kw = String((App.$('#lf_tag_search') || {}).value || '').trim().toLowerCase();
      App.$$('.list-filters .tag-filter .tag-choice').forEach(function (label) {
        label.style.display = (!kw || label.textContent.toLowerCase().indexOf(kw) >= 0) ? '' : 'none';
      });
    }
    const lfTagSearch = App.$('#lf_tag_search');
    if (lfTagSearch) lfTagSearch.addEventListener('input', filterListTagChoices);
    App.$$('input[data-list-tag]').forEach(function (el) {
      el.addEventListener('change', function () {
        const tag = el.getAttribute('data-list-tag');
        const idx = listFilterState.tags.indexOf(tag);
        if (el.checked && idx < 0) listFilterState.tags.push(tag);
        if (!el.checked && idx >= 0) listFilterState.tags.splice(idx, 1);
        renderGrid();
      });
    });
    App.$('#lf_clear').addEventListener('click', function () {
      listFilterState.kw = ''; listFilterState.mode = ''; listFilterState.tags = [];
      App.$('#lf_kw').value = ''; App.$('#lf_mode').value = '';
      App.$$('input[data-list-tag]').forEach(function (el) { el.checked = false; });
      renderGrid();
    });
    const addListTag = App.$('#lf_add_tag');
    if (addListTag) addListTag.addEventListener('click', function () {
      const raw = window.prompt('新增标签名称（最多 40 字）：');
      if (raw == null) return;
      const tag = String(raw).trim().slice(0, 40);
      if (!tag) { App.toast('标签名不能为空', 'err'); return; }
      if (knownListTags().indexOf(tag) >= 0) { App.toast('标签已存在', 'err'); return; }
      App.addCustomTag(tag);
      const box = App.$('.list-filters .tag-filter');
      if (box) {
        const label = document.createElement('label');
        label.className = 'tag-choice';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.value = tag;
        cb.setAttribute('data-list-tag', tag);
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' #' + tag));
        box.appendChild(label);
        cb.addEventListener('change', function () {
          const idx = listFilterState.tags.indexOf(tag);
          if (cb.checked && idx < 0) listFilterState.tags.push(tag);
          if (!cb.checked && idx >= 0) listFilterState.tags.splice(idx, 1);
          renderGrid();
        });
        filterListTagChoices();
      }
      App.toast('标签已添加：' + tag, 'ok');
    });
    renderGrid();
  });

  function fmtRange(start, end) {
    if (!start && !end) return '未设置时间';
    return App.fmtDateShort(start) + ' ~ ' + App.fmtDateShort(end);
  }

  function openImportListModal() {
    const body =
      '<div class="notice-box">从 PTA / 牛客 / 洛谷 / VJudge 题单导入题面、样例和限制，并创建一个本地题单。' +
      '需要登录权限的题集，请在「设置 → 站外 Cookie」保存对应站点 Cookie。' +
      '公开接口通常只返回样例，隐藏测试点无法拉取。</div>' +
      '<div class="field"><label>站点</label><select id="il_site" class="select">' +
      '<option value="pintia">拼题A PTA</option>' +
      '<option value="nowcoder">牛客 Nowcoder</option>' +
      '<option value="luogu">洛谷 Luogu</option>' +
      '<option value="vjudge">VJudge</option></select></div>' +
      '<div class="field"><label>题单 / 比赛链接</label>' +
      '<input id="il_url" class="input" placeholder="PTA：problem-sets/xxxxxxxxxxxxxxxx/exam/overview；牛客：acm/contest/xxxxxx；洛谷：training/xxxxx 或 contest/xxxxxx；VJudge：contest/xxxxxx"></div>' +
      '<div class="muted small">PTA 使用 `#0`（全部测试用例）与 `#1`（AI 生成的 20 个样例）两组评判用例；公开接口只会返回 `#1` 中的公开样例。牛客、洛谷、VJudge 同样只返回公开样例。' +
      '导入前会先显示题单标题、题目数量、考试时间与总分，确认后才会写入本地题库。</div>';
    App.modal({
      title: '导入外部题单',
      wide: true,
      body: body,
      footer: [
        { text: '取消', onClick: function (close) { close(); } },
        {
          text: '解析题单', cls: 'primary', onClick: async function (close) {
            const site = App.$('#il_site').value;
            const url = App.$('#il_url').value.trim();
            if (!url) { App.toast('请输入题单链接', 'err'); return; }
            App.toast('正在读取题单，请稍候…');
            try {
              const r = await App.previewExternalList(site, url);
              if (!r || !r.preview) throw new Error('返回数据为空');
              close();
              openImportPreview(r.preview, r.usedCookie, url, site);
            } catch (e) {
              App.toast('解析失败：' + e.message, 'err');
            }
          }
        }
      ]
    });
  }

  function openImportPreview(preview, usedCookie, url, site) {
    const items = Array.isArray(preview.items) ? preview.items : [];
    if (!items.length) {
      App.toast('题单中没有可导入的题目', 'err');
      return;
    }
    const siteLabel = preview.site === 'nowcoder' ? '牛客' : preview.site === 'luogu' ? '洛谷' :
      preview.site === 'vjudge' ? 'VJudge' : 'PTA';
    const modeLabel = preview.mode === 'exam' ? '模拟考试' : '自由练习';
    const scoreLabel = preview.scoring === 'points' ? '按题目分值' : 'ACM 罚时';
    const timeLabel = preview.mode === 'exam' ? fmtRange(preview.start, preview.end) : '不限时';
    const body =
      '<div class="notice-box">将导入《' + esc(preview.title || (siteLabel + ' 题单')) + '》：' +
      items.length + ' 道题，总分 ' + esc(preview.totalScore || 0) + '；' +
      esc(modeLabel) + ' · ' + esc(scoreLabel) + ' · ' + esc(timeLabel) +
      (usedCookie ? ' · 已使用保存的 ' + esc(siteLabel) + ' Cookie' : ' · 未使用 Cookie') + '。</div>' +
      '<div class="test-rows" style="max-height:320px;overflow:auto;">' +
      items.map(function (it) {
        return '<div style="display:flex;gap:8px;padding:6px 4px;border-bottom:1px solid var(--line);">' +
          '<span class="muted small" style="min-width:28px;">' + esc(it.index) + '.</span>' +
          '<span class="mono small" style="min-width:52px;">' + esc(it.externalId || '') + '</span>' +
          '<span style="flex:1;">' + esc(it.title || '') + '</span>' +
          '<b class="small">' + esc(it.score || 0) + ' 分</b></div>';
      }).join('') + '</div>' +
      '<div class="muted small" style="margin-top:8px;">PTA 题单采用 `#0`（全部测试用例）与 `#1`（AI 生成的 20 个样例）两组评判用例；PTA、牛客、洛谷、VJudge 的公开接口都只返回公开样例，隐藏测试点无法通过公开接口获取。' +
      '导入时会用公开样例生成测试点。导入后可在题库中继续编辑题面和测试点。重复导入同一题集会复用已有题目，不会重复增加题库记录。</div>';
    App.modal({
      title: '确认导入外部题单',
      wide: true,
      body: body,
      footer: [
        { text: '取消', onClick: function (close) { close(); } },
        {
          text: '确认导入', cls: 'primary', onClick: async function (close) {
            App.toast('正在导入题单，请稍候…');
            try {
              const r = await App.importExternalList(site, url);
              if (!r || !r.list) throw new Error('返回数据为空');
              close();
              await App.ensureData(true);
              App.toast('已导入《' + r.list.name + '》：新增 ' + (r.created || []).length + ' 题，复用 ' + (r.reused || []).length + ' 题', 'ok');
              location.hash = '#/list/' + encodeURIComponent(r.list.id);
            } catch (e) {
              App.toast('导入失败：' + e.message, 'err');
            }
          }
        }
      ]
    });
  }

  function openListEditor(existing) {
    const isEdit = !!existing;
    const l = existing || {
      name: '', description: '', mode: 'free', scoring: 'acm',
      problemIds: [], start: '', end: '', freezeMinutes: 0, tags: []
    };
    const selectedTags = listTagsOf(l);
    const tagOptions = knownListTags(selectedTags);
    const body = document.createElement('div');
    body.innerHTML =
      '<div class="form-grid">' +
      '<div class="field"><label>题单名称 *</label><input id="le_name" class="input" maxlength="100" value="' + esc(l.name) + '"></div>' +
      '<div class="field"><label>模式</label><select id="le_mode" class="select">' +
      '<option value="free"' + (l.mode !== 'exam' ? ' selected' : '') + '>自由练习</option>' +
      '<option value="exam"' + (l.mode === 'exam' ? ' selected' : '') + '>模拟考试</option></select></div>' +
      '<div class="field"><label>计分方式（考试）</label><select id="le_scoring" class="select">' +
      '<option value="acm"' + (l.scoring !== 'points' ? ' selected' : '') + '>ACM 罚时（20 分钟/次）</option>' +
      '<option value="points"' + (l.scoring === 'points' ? ' selected' : '') + '>按测试点计分</option></select></div>' +
      '<div class="field"><label>封榜提前（分钟，0 表示不封榜）</label><input id="le_freeze" class="input" type="number" min="0" value="' + esc(l.freezeMinutes || 0) + '"></div>' +
      '<div class="field" data-exam="1"><label>开始时间</label><input id="le_start" class="input" type="datetime-local" value="' + esc(toLocalInput(l.start)) + '"></div>' +
      '<div class="field" data-exam="1"><label>结束时间</label><input id="le_end" class="input" type="datetime-local" value="' + esc(toLocalInput(l.end)) + '"></div>' +
      '</div>' +
      '<div class="field"><label>描述（Markdown 可选）</label><textarea id="le_desc" class="input" rows="3">' + esc(l.description || '') + '</textarea></div>' +
      '<div class="field"><label>题单标签（可多选，可新增）</label>' +
      '<div id="le_tags" class="tag-picker">' +
      '<input type="search" id="le_tag_search" class="input tag-search" placeholder="搜索标签…">' +
      tagOptions.map(function (t) {
        return '<label class="tag-choice"><input type="checkbox" value="' + esc(t) + '"' +
          (selectedTags.indexOf(t) >= 0 ? ' checked' : '') + '> #' + esc(t) + '</label>';
      }).join('') +
      '<button type="button" class="tag-choice tag-add-choice" id="le_tag_add_inline">+ 新增标签</button></div>' +
      '<div class="tag-add-row"><input id="le_tag_new" class="input" maxlength="40" placeholder="新增标签，例如：动态规划"><button type="button" class="btn small" id="le_tag_add">添加标签</button></div></div>' +
      '<div class="field"><label>选择题目（' + S.problems.length + ' 题）</label>' +
      '<input id="le_search" class="input" placeholder="筛选题目…" style="margin-bottom:6px;">' +
      '<div id="le_problems" style="max-height:240px;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:6px 10px;">' +
      (S.problems.length ? S.problems.map(function (p) {
        const sel = (l.problemIds || []).indexOf(p.id) >= 0;
        return '<label class="inline" data-search="' + esc((p.id + ' ' + p.title).toLowerCase()) + '" style="display:flex;gap:8px;align-items:center;margin:3px 0;">' +
          '<input type="checkbox" value="' + esc(p.id) + '"' + (sel ? ' checked' : '') + '>' +
          '<span class="pid">' + esc(p.id) + '</span><span class="small">' + esc(p.title) + '</span></label>';
      }).join('') : '<div class="muted small">题库为空，请先添加题目。</div>') +
      '</div></div>' +
      '<div class="notice-box" id="le_note" style="margin-top:10px;">考试提交仅在开始~结束时间内计入题单；封榜后排行榜隐藏封榜后的提交，考试结束后全部公开。可导出含代码的答卷 JSON。</div>';

    const m = App.modal({
      title: isEdit ? '编辑题单 ' + l.id : '新建题单',
      wide: true,
      body: body,
      footer: [
        { text: '取消', onClick: function (close) { close(); } },
        {
          text: '保存', cls: 'primary', onClick: async function (close) {
            const mode = body.querySelector('#le_mode').value;
            const startVal = body.querySelector('#le_start').value;
            const endVal = body.querySelector('#le_end').value;
            const freeze = Math.max(0, parseInt(body.querySelector('#le_freeze').value, 10) || 0);
            const name = body.querySelector('#le_name').value.trim();
            if (!name) { App.toast('题单名称不能为空', 'err'); return; }
            let start = '', end = '';
            if (mode === 'exam') {
              if (!startVal || !endVal) { App.toast('考试需要设置开始与结束时间', 'err'); return; }
              const s = new Date(startVal), e = new Date(endVal);
              if (!(s instanceof Date) || isNaN(s.getTime()) || isNaN(e.getTime())) { App.toast('时间格式错误', 'err'); return; }
              if (s.getTime() >= e.getTime()) { App.toast('开始时间必须早于结束时间', 'err'); return; }
              start = s.toISOString(); end = e.toISOString();
            }
            const ids = App.$$('#le_problems input[type="checkbox"]').filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
            const tags = Array.from(body.querySelectorAll('#le_tags input[type="checkbox"]')).filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
            const payload = {
              name: name,
              description: body.querySelector('#le_desc').value,
              mode: mode,
              scoring: body.querySelector('#le_scoring').value,
              problemIds: ids,
              start: start,
              end: end,
              freezeMinutes: freeze,
              tags: tags
            };
            try {
              await App.saveList(payload, l.id);
              close();
              App.toast(isEdit ? '题单已更新' : '题单已创建', 'ok');
              App.onRoute();
            } catch (e) {
              App.toast('保存失败：' + e.message, 'err');
            }
          }
        }
      ],
      onMount: function (b) {
        const modeSel = b.querySelector('#le_mode');
        function toggleExam() {
          App.$$('[data-exam="1"]', b).forEach(function (el) { el.style.display = modeSel.value === 'exam' ? '' : 'none'; });
        }
        modeSel.addEventListener('change', toggleExam);
        toggleExam();
        const search = b.querySelector('#le_search');
        search.addEventListener('input', function () {
          const kw = search.value.trim().toLowerCase();
          App.$$('#le_problems label[data-search]').forEach(function (lab) {
            lab.style.display = (!kw || lab.getAttribute('data-search').indexOf(kw) >= 0) ? 'flex' : 'none';
          });
        });
        const tagAdd = b.querySelector('#le_tag_add');
        const tagNew = b.querySelector('#le_tag_new');
        const tagSearch = b.querySelector('#le_tag_search');
        function filterEditorTagChoices() {
          const kw = String((tagSearch || {}).value || '').trim().toLowerCase();
          b.querySelectorAll('#le_tags .tag-choice').forEach(function (label) {
            label.style.display = (!kw || label.textContent.toLowerCase().indexOf(kw) >= 0) ? '' : 'none';
          });
        }
        if (tagSearch) tagSearch.addEventListener('input', filterEditorTagChoices);
        function addTagChoice() {
          const raw = String(tagNew.value || '').trim().slice(0, 40);
          if (!raw) { App.toast('请输入标签名', 'err'); return; }
          const choices = b.querySelector('#le_tags');
          const inputs = Array.from(choices.querySelectorAll('input[type="checkbox"]'));
          const found = inputs.find(function (c) { return c.value === raw; });
          if (found) {
            found.checked = true;
          } else {
            const label = document.createElement('label');
            label.className = 'tag-choice';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.value = raw;
            cb.checked = true;
            label.appendChild(cb);
            label.appendChild(document.createTextNode(' #' + raw));
            choices.appendChild(label);
          }
          tagNew.value = '';
          tagNew.focus();
          filterEditorTagChoices();
        }
        if (tagAdd) tagAdd.addEventListener('click', addTagChoice);
        if (tagNew) tagNew.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); addTagChoice(); }
        });
        const inlineAdd = b.querySelector('#le_tag_add_inline');
        if (inlineAdd) inlineAdd.addEventListener('click', function () {
          const raw = window.prompt('新增标签名称（最多 40 字）：');
          if (raw == null) return;
          const clean = String(raw).trim().slice(0, 40);
          if (!clean) { App.toast('标签名不能为空', 'err'); return; }
          tagNew.value = clean;
          addTagChoice();
        });
      }
    });
    return m;
  }
  App.openListEditor = openListEditor;

  function computeStandings(list) {
    const start = Date.parse(list.start || 0);
    const end = Date.parse(list.end || 0);
    const now = Date.now();
    const freezeAt = end - (Number(list.freezeMinutes) || 0) * 60000;
    const freezeActive = !!(list.freezeMinutes > 0 && start && end && now < end && now >= freezeAt);
    const virtuals = Array.isArray(list.virtuals) ? list.virtuals : [];
    const vmap = new Map();
    virtuals.forEach(function (v) { vmap.set(v.user, v); });

    const subs = S.submissions.filter(function (s) {
      return s.listId === list.id && s.phase === 'done' && s.status;
    }).sort(function (a, b) { return Date.parse(a.createdAt) - Date.parse(b.createdAt); });

    let hidden = 0;
    const map = new Map();
    const firstByProblem = new Map();
    for (const s of subs) {
      const v = vmap.get(s.user);
      // 虚拟参赛者以虚拟开始时间作为计时基准，只统计虚拟时间窗内的提交
      const base = v ? Date.parse(v.start) : start;
      const limit = v ? Date.parse(v.end) : end;
      const t = Date.parse(s.createdAt || 0);
      if (base && t < base) continue;
      if (limit && t > limit) continue;
      if (!v && freezeActive && t > freezeAt) { hidden++; continue; }
      if (s.status === 'ac' && !firstByProblem.has(s.problemId)) firstByProblem.set(s.problemId, s.user);

      let u = map.get(s.user);
      if (!u) { u = { user: s.user, probs: new Map(), solved: 0, penalty: 0, score: 0, virtual: !!v }; map.set(s.user, u); }
      let pm = u.probs.get(s.problemId);
      if (!pm) { pm = { attempts: 0, nonAc: 0, ce: 0, solved: false, acMin: 0, best: 0, ac: false }; u.probs.set(s.problemId, pm); }
      if (list.scoring === 'points') {
        pm.best = Math.max(pm.best, Number(s.score) || 0);
        if (s.status === 'ac') pm.ac = true;
        else { pm.nonAc++; if (s.status === 'ce') pm.ce++; }
      } else {
        if (pm.solved) continue;
        if (s.status === 'ac') {
          pm.solved = true;
          pm.acMin = Math.max(0, Math.floor((t - (base || t)) / 60000));
        } else {
          pm.nonAc++;
          if (s.status === 'ce') pm.ce++;
          else pm.attempts++;
        }
      }
    }
    for (const u of map.values()) {
      if (list.scoring === 'points') {
        u.score = 0; u.solved = 0;
        for (const pm of u.probs.values()) { u.score += pm.best || 0; if (pm.ac) u.solved++; }
      } else {
        u.solved = 0; u.penalty = 0;
        for (const pm of u.probs.values()) {
          if (pm.solved) { u.solved++; u.penalty += (pm.acMin || 0) + 20 * pm.attempts; }
        }
      }
    }
    const rows = Array.from(map.values());
    rows.sort(function (a, b) {
      if (list.scoring === 'points') return (b.score - a.score) || (b.solved - a.solved);
      return (b.solved - a.solved) || (a.penalty - b.penalty);
    });
    return { rows: rows, firstByProblem: firstByProblem, hidden: hidden, freezeActive: freezeActive, freezeAt: freezeAt, start: start, end: end };
  }
  App.computeStandings = computeStandings;

  function leaderboardHTML(list, data) {
    if (!data.rows.length) {
      return '<div class="empty"><div class="big">暂无有效提交</div><div>考试时间内的提交会出现在排行榜中</div></div>';
    }
    const pids = (list.problemIds || []).filter(function (id) { return S.problems.some(function (p) { return p.id === id; }); });
    const byId = {};
    S.problems.forEach(function (p) { byId[p.id] = p; });
    let html = '';
    if (data.freezeActive) {
      html += '<div class="frozen-note">封榜中：' + (data.hidden || 0) + ' 条封榜后的提交暂不公开，考试结束后自动显示（本次排行榜仅统计封榜前提交）。</div>';
    } else if (list.freezeMinutes > 0 && Date.now() < data.freezeAt) {
      html += '<div class="muted small" style="margin-bottom:8px;">将于 ' + App.fmtDate(new Date(data.freezeAt).toISOString()) + ' 封榜，之后提交在考试结束前不公开。</div>';
    }
    html += '<div class="lb-scroll"><table class="lb-table"><thead><tr><th>排名</th><th class="lbp">用户</th>' +
      (list.scoring === 'points' ? '<th>总分</th><th>解出</th>' : '<th>解出</th><th>罚时</th>') +
      pids.map(function (id) {
        return '<th class="lbp" title="' + esc((byId[id] || {}).title || '') + '">' + esc(id) + '</th>';
      }).join('') + '</tr></thead><tbody>';
    html += data.rows.map(function (u, i) {
      const rankCls = i === 0 ? ' rank-1' : (i === 1 ? ' rank-2' : (i === 2 ? ' rank-3' : ''));
      let cells = '';
      for (const id of pids) {
        const pm = u.probs.get(id);
        if (!pm) { cells += '<td class="lb-cell"></td>'; continue; }
        const first = !!(data.firstByProblem && data.firstByProblem.get(id) === u.user);
        const firstMark = first ? '<span class="lb-first-mark" title="本题一血">★</span>' : '';
        const cellCls = 'lb-cell' + (first ? ' lb-first' : '');
        if (list.scoring === 'points') {
          const onlyCe = pm.nonAc > 0 && pm.ce === pm.nonAc;
          let inner = '';
          if (pm.best > 0) inner = '<span class="' + (pm.ac ? 'lb-ac' : 'lb-fail') + '">' + pm.best + '</span>';
          else if (pm.nonAc) inner = '<span class="' + (onlyCe ? 'lb-ce' : 'lb-fail') + '">' + (onlyCe ? 'CE ' : '✗ ') + pm.nonAc + '</span>';
          if (pm.nonAc > 0) inner += '<small class="lb-nonac">非AC ' + pm.nonAc + '</small>';
          cells += '<td class="' + cellCls + '">' + inner + firstMark + '</td>';
        } else if (pm.solved) {
          const nonAc = pm.nonAc ? '<small class="lb-nonac">非AC ' + pm.nonAc + '</small>' : '';
          cells += '<td class="' + cellCls + '"><span class="lb-ac">✓ ' + pm.acMin + '′</span>' + nonAc + firstMark + '</td>';
        } else {
          const onlyCe = pm.nonAc > 0 && pm.ce === pm.nonAc;
          const content = pm.nonAc
            ? '<span class="' + (onlyCe ? 'lb-ce' : 'lb-fail') + '">' + (onlyCe ? 'CE ' : '✗ ') + pm.nonAc + '</span>'
            : '';
          cells += '<td class="' + cellCls + '">' + content + firstMark + '</td>';
        }
      }
      return '<tr class="' + rankCls.trim() + '"><td>' + (i + 1) + '</td><td class="lbp">' + esc(u.user) + '</td>' +
        (list.scoring === 'points'
          ? '<td><b>' + u.score + '</b></td><td>' + u.solved + '</td>'
          : '<td><b>' + u.solved + '</b></td><td>' + u.penalty + '</td>') +
        cells + '</tr>';
    }).join('');
    html += '</tbody></table></div>';
    html += '<div class="muted small" style="margin-top:8px;">' +
      (list.scoring === 'points'
        ? '按测试点计分：每题取历史最高分，总分最高者胜。'
        : 'ACM：解出题数多者胜；同题数按罚时（AC 用时 + 20×首次 AC 前非 CE 失败次数）升序。') +
      ' 仅统计考试时间内的提交。' +
      ' <span class="lb-legend lb-ac">AC</span> <span class="lb-legend lb-ce">CE</span>' +
      ' <span class="lb-legend lb-fail">其他非 AC</span> <span class="lb-first-mark">★</span> 一血；' +
      ' “非AC n”为该题首次 AC 前的非 AC 次数（含 CE），ACM 罚时仍只计非 CE。</div>';
    return html;
  }

  /* ---------------- 气球统计 ---------------- */
  const BALLOON_COLORS = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#a3e635', '#06b6d4'];

  function balloonColorOf(list, problem) {
    if (problem && problem.balloonColor) return problem.balloonColor;
    const idx = (list.problemIds || []).indexOf(problem ? problem.id : '');
    return BALLOON_COLORS[(idx >= 0 ? idx : 0) % BALLOON_COLORS.length];
  }
  App.balloonColorOf = balloonColorOf;

  function computeBalloons(list) {
    const pids = (list.problemIds || []).filter(function (id) {
      return S.problems.some(function (p) { return p.id === id; });
    });
    const byId = {};
    S.problems.forEach(function (p) { byId[p.id] = p; });
    const virtuals = Array.isArray(list.virtuals) ? list.virtuals : [];
    const vmap = new Map();
    virtuals.forEach(function (v) { vmap.set(v.user, v); });
    const users = new Map();
    const subs = S.submissions.filter(function (s) {
      return s.listId === list.id && s.phase === 'done' && s.status === 'ac';
    }).sort(function (a, b) { return Date.parse(a.createdAt) - Date.parse(b.createdAt); });
    for (const s of subs) {
      const v = vmap.get(s.user);
      const base = v ? Date.parse(v.start) : Date.parse(list.start || 0);
      const limit = v ? Date.parse(v.end) : Date.parse(list.end || 0);
      const t = Date.parse(s.createdAt || 0);
      if (base && t < base) continue;
      if (limit && t > limit) continue;
      let u = users.get(s.user);
      if (!u) { u = { user: s.user, got: new Map(), virtual: !!v }; users.set(s.user, u); }
      if (!u.got.has(s.problemId)) {
        u.got.set(s.problemId, { pid: s.problemId, at: t, color: balloonColorOf(list, byId[s.problemId]) });
      }
    }
    const rows = Array.from(users.values());
    rows.sort(function (a, b) { return b.got.size - a.got.size || String(a.user).localeCompare(String(b.user)); });
    return { pids: pids, rows: rows, byId: byId };
  }
  App.computeBalloons = computeBalloons;

  function balloonsHTML(list) {
    const data = computeBalloons(list);
    if (!data.rows.length) {
      return '<div class="empty"><div class="big">还没有气球</div><div>ACM 赛制下每题首次 AC 会发一个气球</div></div>';
    }
    let html = '<div class="lb-scroll"><table class="lb-table"><thead><tr><th>用户</th>' +
      data.pids.map(function (id) {
        const p = data.byId[id] || {};
        return '<th><span class="dot" style="background:' + esc(balloonColorOf(list, p)) + '"></span>' + esc(id) + '</th>';
      }).join('') + '<th class="right">合计</th></tr></thead><tbody>';
    html += data.rows.map(function (u) {
      return '<tr><td class="lbp">' + esc(u.user) + (u.virtual ? ' <small class="vtag">虚拟</small>' : '') + '</td>' +
        data.pids.map(function (id) {
          const g = u.got.get(id);
          return '<td class="lb-cell">' + (g
            ? '<span class="dot" style="background:' + esc(g.color) + '" title="' + esc(id) + ' · ' + App.fmtDate(new Date(g.at).toISOString()) + '"></span>'
            : '') + '</td>';
        }).join('') + '<td class="right"><b>' + u.got.size + '</b></td></tr>';
    }).join('');
    html += '</tbody></table></div>';
    html += '<div class="muted small" style="margin-top:8px;">每个圆点表示某题首次 AC 获得的气球；颜色在题目编辑页可设（未设时按题序自动分配）。</div>';
    return html;
  }

  /* ---------------- 澄清（Clarification） ---------------- */
  function clarifyListHTML(items) {
    if (!items.length) {
      return '<div class="empty"><div class="big">暂无澄清</div><div>有疑问可以在下方提问，回答后所有人或提问者本人可见</div></div>';
    }
    return '<div class="clarify-list">' + items.map(function (it) {
      const answerHtml = it.answer
        ? '<div class="ca"><span class="a-by">' + esc(it.answeredBy || '出题人') + '：</span>' + esc(it.answer) +
          (it.announcement ? '' : (it.isPublic ? ' <small class="muted">（公开）</small>' : ' <small class="muted">（仅提问者可见）</small>')) + '</div>'
        : '<div class="ca muted">尚未回答</div>' +
          (it.announcement ? '' : '<div class="actions-row"><button class="btn small" data-answer="' + esc(it.id) + '">回答</button></div>');
      return '<div class="clarify-item' + (it.announcement ? ' announce' : '') + '">' +
        '<div class="cq"><b>' + (it.announcement ? '公告' : esc(it.user)) + '</b>' +
        '<span class="muted small">' + App.fmtDate(it.createdAt) + '</span></div>' +
        '<div class="ct">' + esc(it.question) + '</div>' + answerHtml + '</div>';
    }).join('') + '</div>';
  }

  App.route('list', async function (parts) {
    const id = parts[1];
    const list = S.lists.find(function (l) { return l.id === id; });
    if (!list) {
      App.setApp('<div class="empty"><div class="big">题单不存在</div><div>' + esc(id || '') + '</div></div>');
      return;
    }
    const problems = (list.problemIds || []).map(function (pid) {
      return S.problems.find(function (p) { return p.id === pid; });
    }).filter(Boolean);
    const meta = App.computeProblemMeta(S.submissions.filter(function (s) { return s.user === S.user; }));
    const isExam = list.mode === 'exam';
    const guest = App.isGuest();
    const state = listState(list);

    let banner = '';
    if (isExam) {
      const now = Date.now();
      const s = Date.parse(list.start || 0), e = Date.parse(list.end || 0);
      banner = '<div class="exam-banner"><span><b>模拟考试</b> · ' + esc(scoringLabel(list)) + ' · ' + fmtRange(list.start, list.end) + '</span>' +
        '<span class="spacer"></span><span class="countdown" id="listCountdown"></span>' +
        '<span class="badge ' + (state === '进行中' ? 'exam' : 'free') + '">' + esc(state) + '</span></div>';
      if (s && now < s) banner += '<div class="notice-box">考试尚未开始，开始后从本页进入题目提交才会计入排行榜。</div>';
      else if (e && now > e) banner += '<div class="notice-box">考试已结束，排行榜与答卷导出已完全公开。</div>';
    }
    const board = isExam ? computeStandings(list) : null;
    let listPage = 1;
    let listPageSize = 20;

    App.setApp(
      '<div class="page-head"><div><a class="page-sub" href="#/lists">← 返回题单</a>' +
      '<h1 class="page-title">' + esc(list.name) + '</h1>' +
      '<div class="page-sub">' + esc(list.description || '无描述') + '</div>' +
      (listTagsOf(list).length ? '<div class="list-tags detail-tags">' + tagChipsHTML(list) + '</div>' : '') +
      '</div>' +
      '<span class="spacer"></span>' +
      (guest ? '<span class="small muted">游客只读 · 登录后可编辑题单、参赛和查看澄清</span>' : '') +
      (isExam && !guest ? '<button class="btn" id="virtualBtn">虚拟参赛</button>' : '') +
      (isExam && !guest ? '<button class="btn" id="exportExamBtn">导出答卷 JSON</button>' : '') +
      '<button class="btn" id="listPdfBtn">导出题面 PDF</button>' +
      (!guest ? '<button class="btn" id="listStatementsBtn">导出题面包</button>' : '') +
      (!guest ? '<button class="btn" id="editListBtn">编辑题单</button>' : '') +
      (!guest ? '<button class="btn danger" id="delListBtn">删除</button>' : '') + '</div>' +
      banner +
      '<div class="tabbar"><button class="tab active" data-tab="problems">题目（' + problems.length + '）</button>' +
      (isExam && !guest ? '<button class="tab" data-tab="board">排行榜</button>' : '') +
      (!guest ? '<button class="tab" data-tab="clarify">澄清<span class="tab-dot" id="clarifyDot" hidden></span></button>' : '') +
      (isExam && !guest && list.scoring !== 'points' ? '<button class="tab" data-tab="balloons">气球</button>' : '') + '</div>' +
      '<section id="tabProblems">' +
      (isExam ? '<div class="notice-box">考试模式：从本页题目链接进入后提交，且只有考试时间内提交才计入题单。' + esc(scoringLabel(list)) + '</div>' : '') +
      '<div class="problem-search-launch"><input id="listSearchOpen" class="input search-launch" readonly placeholder="分类搜索题目（按 /）"></div>' +
      '<div id="listProblemBox"></div>' +
      '<div id="listPager"></div>' +
      '</section>' +
      (isExam && !guest ? '<section id="tabBoard" hidden>' + leaderboardHTML(list, board) + '</section>' : '') +
      (!guest ? '<section id="tabClarify" hidden>' +
        '<div class="clarify-ask"><textarea id="clarifyInput" class="input" rows="3" placeholder="向出题人提问：写清题号与疑问点"></textarea>' +
        '<div class="actions-row"><button class="btn primary" id="clarifySend"' + (S.online ? '' : ' disabled') + '>提交提问</button>' +
        '<button class="btn small" id="announceBtn"' + (S.online ? '' : ' disabled') + '>发布公告</button></div></div>' +
        '<div id="clarifyBox"><div class="muted small">正在加载澄清…</div></div></section>' : '') +
      (isExam && !guest && list.scoring !== 'points' ? '<section id="tabBalloons" hidden>' + balloonsHTML(list) + '</section>' : '')
    );

    function renderListProblems() {
      const box = App.$('#listProblemBox');
      const pager = App.$('#listPager');
      if (!box || !pager) return;
      const slice = App.pageSlice(problems, listPage, listPageSize);
      listPage = slice.page;
      listPageSize = slice.pageSize;
      box.innerHTML = App.problemsTableHTML(slice.rows, meta, { langs: App.homeLangs() });
      App.bindProblemsTable(box, 'list=' + encodeURIComponent(list.id));
      App.$$('a[href^="#/problem/"]', box).forEach(function (a) {
        const href = a.getAttribute('href');
        if (href.indexOf('?') < 0) a.setAttribute('href', href + '?list=' + encodeURIComponent(list.id));
      });
      pager.innerHTML = App.pagerHTML(slice);
      App.bindPager(pager, {
        total: slice.total, page: slice.page, pageSize: slice.pageSize,
        onChange: function (next) { listPage = next.page; listPageSize = next.pageSize; renderListProblems(); }
      });
    }
    renderListProblems();
    App.bindProblemSearchLauncher('listSearchOpen', {
      problems: problems,
      listId: list.id,
      title: '分类搜索：' + list.name
    });
    if (isExam) {
      const timer = App.$('#listCountdown');
      const now = Date.now();
      const s = Date.parse(list.start || 0), e = Date.parse(list.end || 0);
      if (e && now > e) timer.textContent = '已结束';
      else if (s && now < s) App.startCountdown(timer, s, '距开始 ');
      else if (e) App.startCountdown(timer, e, '剩余 ');
    }

    App.$('#listPdfBtn').addEventListener('click', function () {
      if (!problems.length) { App.toast('题单里还没有题目', 'err'); return; }
      App.printProblems(problems, { title: '题单 · ' + list.name });
    });
    const listStatementsBtn = App.$('#listStatementsBtn');
    if (listStatementsBtn) listStatementsBtn.addEventListener('click', async function () {
      if (!S.online) { App.toast('离线单文件版不支持导出', 'err'); return; }
      if (!problems.length) { App.toast('题单里还没有题目', 'err'); return; }
      this.disabled = true;
      try {
        await App.downloadStatements(problems.map(function (p) { return p.id; }),
          'ojq-statements-' + list.id + '.zip');
        App.toast('已开始下载题面包（含样例与测试点）', 'ok');
      } catch (e) { App.toast('导出失败：' + e.message, 'err'); }
      finally { this.disabled = false; }
    });

    App.$$('.tabbar .tab').forEach(function (tab) {
      tab.addEventListener('click', function () {
        App.$$('.tabbar .tab').forEach(function (t) { t.classList.remove('active'); });
        tab.classList.add('active');
        const which = tab.getAttribute('data-tab');
        [['problems', '#tabProblems'], ['board', '#tabBoard'], ['clarify', '#tabClarify'], ['balloons', '#tabBalloons']].forEach(function (pair) {
          const el = App.$(pair[1]);
          if (el) el.hidden = pair[0] !== which;
        });
      });
    });

    if (isExam) {
      let boardEl = App.$('#tabBoard');
      const refreshBoard = function () {
        if (!boardEl || !boardEl.isConnected) return;
        boardEl.innerHTML = leaderboardHTML(list, computeStandings(list));
      };
      const iv = setInterval(function () {
        if (document.hidden) return;
        refreshBoard();
      }, 20000);
      App.addTimer(function () { clearInterval(iv); });

      const exportExamBtn = App.$('#exportExamBtn');
      if (exportExamBtn) exportExamBtn.addEventListener('click', function () {
        if (S.online) {
          window.location.href = '/api/lists/' + encodeURIComponent(list.id) + '/export';
          return;
        }
        const users = {};
        S.submissions.filter(function (sub) { return sub.listId === list.id; }).forEach(function (sub) {
          if (!users[sub.user]) users[sub.user] = { submissions: [], problems: {} };
          users[sub.user].submissions.push(sub);
          const pr = users[sub.user].problems[sub.problemId] || (users[sub.user].problems[sub.problemId] = { submissions: 0, bestScore: 0, ac: false });
          pr.submissions++;
          if (sub.phase === 'done') {
            pr.bestScore = Math.max(pr.bestScore, sub.score || 0);
            if (sub.status === 'ac') pr.ac = true;
          }
        });
        App.downloadJSON({
          exportedAt: new Date().toISOString(),
          list: {
            id: list.id, name: list.name, mode: list.mode, scoring: list.scoring,
            description: list.description, problemIds: list.problemIds,
            start: list.start, end: list.end, freezeMinutes: list.freezeMinutes,
            tags: list.tags || []
          },
          problems: (list.problemIds || []).map(function (pid) {
            const p = S.problems.find(function (x) { return x.id === pid; });
            return p ? {
              id: p.id, title: p.title,
              pointsTotal: (p.tests || []).reduce(function (a, t) { return a + (typeof t.points === 'number' ? t.points : 0); }, 0)
            } : { id: pid };
          }),
          users: users
        }, 'exam-' + list.id + '.json');
      });
    }

    /* ---- 澄清 ---- */
    async function loadClarify() {
      if (guest) return;
      const box = App.$('#clarifyBox');
      if (!box) return;
      try {
        const r = await App.getClarifications(list.id);
        box.innerHTML = clarifyListHTML(r.items || []);
        App.$$('#clarifyBox [data-answer]').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            const id = btn.getAttribute('data-answer');
            const text = window.prompt('回答内容：');
            if (text == null || !String(text).trim()) return;
            const isPublic = window.confirm('公开给所有参赛者？\n确定 = 公开；取消 = 仅提问者可见');
            try {
              await App.answerClarification(id, String(text).trim(), isPublic);
              App.toast('已回复', 'ok');
              loadClarify();
            } catch (e) { App.toast('回复失败：' + e.message, 'err'); }
          });
        });
        const dot = App.$('#clarifyDot');
        if (dot) {
          const waiting = (r.items || []).filter(function (it) { return !it.answer && !it.announcement && it.mine; }).length;
          dot.hidden = !waiting;
        }
      } catch (e) {
        box.innerHTML = '<div class="error-box">澄清加载失败：' + esc(e.message) + '</div>';
      }
    }
    loadClarify();
    const clarifySend = App.$('#clarifySend');
    if (clarifySend) clarifySend.addEventListener('click', async function () {
      const input = App.$('#clarifyInput');
      const q = input ? String(input.value || '').trim() : '';
      if (!q) { App.toast('请先输入问题', 'err'); return; }
      try {
        await App.askClarification(list.id, q);
        input.value = '';
        App.toast('提问已提交', 'ok');
        loadClarify();
      } catch (e) { App.toast('提交失败：' + e.message, 'err'); }
    });
    const announceBtn = App.$('#announceBtn');
    if (announceBtn) announceBtn.addEventListener('click', async function () {
      const title = window.prompt('公告标题：');
      if (title == null || !String(title).trim()) return;
      const body = window.prompt('公告内容（可留空）：') || '';
      try {
        await App.announceList(list.id, String(title).trim(), String(body).trim());
        App.toast('公告已发布', 'ok');
        loadClarify();
      } catch (e) { App.toast('发布失败：' + e.message, 'err'); }
    });

    /* ---- 虚拟参赛 ---- */
    const virtualBtn = App.$('#virtualBtn');
    if (virtualBtn) {
      const mineV = (Array.isArray(list.virtuals) ? list.virtuals : []).find(function (v) { return v.user === S.user; });
      if (mineV) {
        virtualBtn.textContent = '虚拟参赛中';
        virtualBtn.classList.add('primary');
        if (Date.now() < Date.parse(mineV.end)) {
          const holder = document.createElement('span');
          holder.className = 'countdown';
          virtualBtn.insertAdjacentElement('afterend', holder);
          App.startCountdown(holder, Date.parse(mineV.end), '虚拟剩余 ');
        }
      }
      virtualBtn.addEventListener('click', async function () {
        if (!S.online) { App.toast('离线单文件版不支持虚拟参赛', 'err'); return; }
        if (mineV) {
          if (!window.confirm('取消虚拟参赛？已产生的虚拟成绩会从排行榜移除。')) return;
          try {
            await App.cancelVirtual(list.id);
            list.virtuals = (list.virtuals || []).filter(function (v) { return v.user !== S.user; });
            App.toast('已取消虚拟参赛', 'ok');
            App.onRoute();
          } catch (e) { App.toast('取消失败：' + e.message, 'err'); }
          return;
        }
        const spanMin = Math.round((Date.parse(list.end || 0) - Date.parse(list.start || 0)) / 60000);
        const defMin = Math.max(1, spanMin > 0 ? spanMin : 120);
        const raw = window.prompt('虚拟参赛时长（分钟），从现在开始计时：', String(defMin));
        if (raw == null) return;
        const minutes = parseInt(raw, 10);
        if (!minutes || minutes <= 0) { App.toast('时长无效', 'err'); return; }
        try {
          const r = await App.startVirtual(list.id, minutes);
          if (!Array.isArray(list.virtuals)) list.virtuals = [];
          list.virtuals = list.virtuals.filter(function (v) { return v.user !== S.user; }).concat([r.virtual]);
          App.toast('已开始虚拟参赛（' + minutes + ' 分钟）', 'ok');
          App.onRoute();
        } catch (e) { App.toast('开始失败：' + e.message, 'err'); }
      });
    }

    /* ---- 实时更新（WebSocket） ---- */
    const unsub = guest ? function () {} : App.wsSubscribe(list.id, function (msg) {
      const boardEl2 = App.$('#tabBoard');
      if (boardEl2 && boardEl2.isConnected) boardEl2.innerHTML = leaderboardHTML(list, computeStandings(list));
      const bEl = App.$('#tabBalloons');
      if (bEl && bEl.isConnected) bEl.innerHTML = balloonsHTML(list);
      if (msg && msg.reason === 'clarify') loadClarify();
    });
    App.addTimer(unsub);

    const editListBtn = App.$('#editListBtn');
    if (editListBtn) editListBtn.addEventListener('click', function () { openListEditor(list); });
    const delListBtn = App.$('#delListBtn');
    if (delListBtn) delListBtn.addEventListener('click', async function () {
      if (!window.confirm('确定删除题单《' + list.name + '》吗？（不会删除题目与提交记录）')) return;
      this.disabled = true;
      try {
        await App.deleteList(list.id);
        App.toast('题单已删除', 'ok');
        location.hash = '#/lists';
      } catch (e) {
        App.toast('删除失败：' + e.message, 'err');
        this.disabled = false;
      }
    });
  });
})();
