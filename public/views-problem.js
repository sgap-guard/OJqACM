// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';
(function () {
  const App = window.App;
  const S = App.S;
  const esc = App.esc;

  function canUseAi() {
    return !!(S.online && S.auth.user && (S.auth.user.role === 'admin' || S.auth.user.aiAllowed));
  }

  function openAiTests(problem, onApply) {
    const body =
      '<div class="notice-box">可选功能：调用已配置的 AI 为当前题目生成恰好 20 个测试点，并用参考程序实际运行验证；验证不通过不会应用。' +
      '需要先在「设置 → AI 编题」保存 API Key。生成过程可能需要几十秒，请耐心等待。</div>' +
      '<div class="field"><label>补充要求（可选）</label><input id="aiTestsHint" class="input" maxlength="200" placeholder="例如：多给边界值 / 字符串长度极限"></div>' +
      '<div id="aiTestsStatus" class="muted small" style="margin-top:10px;">将生成 20 个测试点并验证参考程序。</div>' +
      '<div id="aiTestsPreview" style="margin-top:10px;"></div>';
    App.modal({
      title: 'AI 生成测试样例（可选）',
      wide: true,
      body: body,
      footer: [
        { text: '取消', cls: 'ghost', onClick: function (close) { close(); } },
        {
          text: '生成 20 个测试点', cls: 'primary', onClick: async function (close) {
            const status = App.$('#aiTestsStatus');
            const preview = App.$('#aiTestsPreview');
            const btn = document.querySelector('#modal-root .modal-foot button.primary');
            if (btn) btn.disabled = true;
            status.style.color = '';
            status.textContent = '正在调用模型生成并验证 20 个测试点，请稍候…';
            preview.innerHTML = '';
            try {
              const res = await App.api('/api/ai/tests', {
                method: 'POST', body: JSON.stringify({
                  problem: {
                    title: problem.title || '',
                    description: problem.description || '',
                    inputFormat: problem.inputFormat || '',
                    outputFormat: problem.outputFormat || '',
                    samples: problem.samples || []
                  },
                  custom: App.$('#aiTestsHint').value
                })
              });
              status.innerHTML = '<span style="color:var(--ok)">验证通过：' + esc(String(res.verification.count)) + ' 个测试点 · ' + esc(res.provider) + ' / ' + esc(res.model) + '</span>';
              preview.innerHTML = '<div class="muted small">预览（前 5 个，共 ' + res.tests.length + ' 个）</div>' +
                '<div class="test-rows" style="max-height:260px;overflow:auto;margin-top:6px;">' +
                res.tests.slice(0, 5).map(function (t, i) {
                  return '<div class="test-row"><div class="test-head"><b>测试点 ' + (i + 1) + '</b></div>' +
                    '<div class="cases-grid"><div><div class="small muted">输入</div><pre>' + esc(t.input || '') + '</pre></div>' +
                    '<div><div class="small muted">输出</div><pre>' + esc(t.output || '') + '</pre></div></div></div>';
                }).join('') + '</div>' +
                '<div class="actions-row" style="margin-top:8px;"><button class="btn primary small" id="aiTestsApply">应用测试点</button></div>';
              App.$('#aiTestsApply').addEventListener('click', async function () {
                this.disabled = true;
                try {
                  await onApply(res.tests, res.samples);
                  close();
                  App.toast('AI 生成的 20 个测试点已应用', 'ok');
                } catch (e) {
                  App.toast('应用失败：' + e.message, 'err');
                  this.disabled = false;
                }
              });
            } catch (e) {
              status.textContent = '生成失败：' + e.message;
              status.style.color = 'var(--bad)';
            } finally {
              if (btn) btn.disabled = false;
            }
          }
        }
      ]
    });
  }

  function stdOptions(lang) {
    const list = App.standardsFor(lang);
    let std = '';
    try { std = localStorage.getItem('ojq.std.' + lang) || ''; } catch (e) { /* ignore */ }
    const saved = list.find(function (x) { return x.id === std; });
    if (!saved || saved.ok === false) {
      const firstOk = list.find(function (x) { return x.ok !== false; });
      std = (firstOk || list[0] || {}).id || '';
    }
    return list.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === std ? ' selected' : '') + '>' +
        esc(x.label || x.id) + (x.ok === false ? '（不可用）' : '') + '</option>';
    }).join('');
  }

  App.route('problem', async function (parts, query) {
    const id = parts[1];
    if (!id) { location.hash = '#/problems'; return; }
    if (parts[2] === 'edit') { return viewEditProblem(id); }
    if (!window.OJEditor) {
      App.setApp('<div class="error-box">编辑器内核未加载，请刷新页面。</div>');
      return;
    }
    const p = S.problems.find(function (x) { return x.id === id; });
    if (!p) {
      App.setDocumentTitle('题目不存在');
      App.setApp('<div class="page-head"><div><a class="page-sub" href="#/problems">← 返回题库</a>' +
        '<h1 class="page-title">题目不存在</h1></div></div><div class="empty"><div class="big">' + esc(id) + '</div><div>该题目可能已被删除</div></div>');
      return;
    }

    App.setDocumentTitle(p.id + '  ' + p.title);
    let contextList = null;
    if (query && query.list) {
      contextList = S.lists.find(function (l) { return l.id === query.list; }) || null;
    }
    const examList = contextList && contextList.mode === 'exam' ? contextList : null;
    if (examList) S.activeExamListId = examList.id;

    const navPool = contextList
      ? contextList.problemIds.map(function (pid) {
        return S.problems.find(function (x) { return x.id === pid; });
      }).filter(Boolean)
      : S.problems;
    const navIndex = navPool.findIndex(function (x) { return x.id === p.id; });
    const prevProblem = navIndex > 0 ? navPool[navIndex - 1] : null;
    const nextProblem = navIndex >= 0 && navIndex < navPool.length - 1 ? navPool[navIndex + 1] : null;
    function navHref(target) {
      return '#/problem/' + encodeURIComponent(target.id) +
        (contextList ? '?list=' + encodeURIComponent(contextList.id) : '');
    }
    function navButton(target, text) {
      if (!target) {
        return '<span class="btn small disabled" aria-disabled="true">' + text + '</span>';
      }
      return '<a class="btn small" href="' + navHref(target) + '" title="' +
        esc(target.id + ' · ' + target.title) + '">' + text + '</a>';
    }
    const problemNav = '<div class="problem-nav">' +
      navButton(prevProblem, '← 上一题') +
      navButton(nextProblem, '下一题 →') +
      '<span class="problem-nav-pos small muted">第 ' + (navIndex + 1) + ' / ' + navPool.length + ' 题' +
      (contextList ? ' · ' + esc(contextList.name) : '') + '</span></div>';

    if (App.isGuest()) {
      const guestChips = [];
      if (p.source) guestChips.push('<span class="meta-chip">' + esc(p.source) + '</span>');
      const guestStars = App.stars(p.difficultyStars);
      if (guestStars) guestChips.push('<span class="meta-chip stars-chip" title="难度指数 ' + esc(p.difficultyStars) + ' / 5">难度：' + guestStars + '</span>');
      else if (p.difficulty) guestChips.push('<span class="meta-chip">难度：' + esc(p.difficulty) + '</span>');
      (p.tags || []).forEach(function (t) { guestChips.push('<span class="chip">#' + esc(t) + '</span>'); });
      (p.knowledge || []).forEach(function (t) { guestChips.push('<span class="chip">' + esc(t) + '</span>'); });
      guestChips.push('<span class="meta-chip">' + esc(p.id) + '</span>');
      App.setApp(
        '<div class="page-head"><div><a class="page-sub" href="#/problems">← 返回题库</a>' +
        '<h1 class="page-title"><span class="mono">' + esc(p.id) + '</span> · ' + esc(p.title) + '</h1></div>' +
        '<span class="spacer"></span><button class="btn primary" id="guestProblemLogin">登录 / 注册</button></div>' +
        problemNav +
        '<div class="problem-layout">' +
        '<section class="pane"><h2 class="pane-title">题目描述</h2>' +
        '<div class="statement-meta">' + guestChips.join('') + '</div>' +
        '<div class="limits">时间限制 ' + p.timeLimit + ' ms · 内存限制 ' + p.memoryLimit + ' MB · 代码 ≤ ' + (p.codeLimitKB || 600) + ' KB · ' +
          (p.stackLimitKB ? '栈 ≤ ' + p.stackLimitKB + ' KB' : '栈不限') + ' · ' +
          (p.judgeType === 'special' ? '评测：特殊评判' : ('比对：' + (p.strictOutput ? '严格' : '忽略行末空格'))) + '</div>' +
        '<div class="md">' + App.md(p.description) + '</div>' +
        (p.inputFormat ? '<div class="md"><h3>输入格式</h3>' + App.md(p.inputFormat) + '</div>' : '') +
        (p.outputFormat ? '<div class="md"><h3>输出格式</h3>' + App.md(p.outputFormat) + '</div>' : '') +
        App.samplesHTML(p.samples) +
        (p.hint ? '<div class="md"><h3>提示</h3>' + App.md(p.hint) + '</div>' : '') +
        '</section>' +
        '<section class="pane workspace"><div class="empty" style="margin:auto;text-align:center;">' +
        '<div class="big">登录后提交</div><div>游客可以查看全部题面与样例；登录后可以编写、运行和提交代码。</div>' +
        '<div class="actions-row" style="justify-content:center;margin-top:14px;"><button class="btn primary" id="guestProblemLogin2">登录 / 注册</button></div>' +
        '</div></section></div>'
      );
      const login = function () { App.showLogin('登录后可提交代码并查看个人记录'); };
      App.$('#guestProblemLogin').addEventListener('click', login);
      App.$('#guestProblemLogin2').addEventListener('click', login);
      return;
    }

    const canAi = canUseAi();
    let curLang = App.LANG_ORDER.indexOf(S.editorLang) >= 0 ? S.editorLang : 'cpp';
    let initialCode = S.codeCache[p.id + ':' + curLang];
    if (initialCode == null) {
      let draft = null;
      try { draft = await App.loadDraft(p.id, curLang); } catch (e) { /* ignore */ }
      initialCode = (draft && draft.code != null) ? draft.code : (S.templates[curLang] || App.FALLBACK_TEMPLATES[curLang] || '');
      S.codeCache[p.id + ':' + curLang] = initialCode;
    }

    const chips = [];
    if (p.source) chips.push('<span class="meta-chip">' + esc(p.source) + '</span>');
    const starText = App.stars(p.difficultyStars);
    if (starText) chips.push('<span class="meta-chip stars-chip" title="难度指数 ' + esc(p.difficultyStars) + ' / 5">难度：' + starText + '</span>');
    else if (p.difficulty) chips.push('<span class="meta-chip">难度：' + esc(p.difficulty) + '</span>');
    (p.tags || []).forEach(function (t) { chips.push('<span class="chip">#' + esc(t) + '</span>'); });
    (p.knowledge || []).forEach(function (t) { chips.push('<span class="chip">' + esc(t) + '</span>'); });
    chips.push('<span class="meta-chip">' + esc(p.id) + '</span>');

    let examBanner = '';
    if (examList) {
      const now = Date.now();
      const st = Date.parse(examList.start || 0);
      const en = Date.parse(examList.end || 0);
      const active = st && en && now >= st && now <= en;
      examBanner = '<div class="exam-banner"><b>' + (active ? '考试进行中' : '非考试时间') + '</b> · 《' + esc(examList.name) + '》' +
        (active ? ' · 本次提交会计入题单排行榜 · ' : ' · 提交不计入题单 · ') +
        '<span id="examTimer" class="countdown"></span></div>';
    }

    const comp = S.env && S.env.compilers && S.env.compilers[curLang];
    const compWarn = comp && comp.ok === false
      ? '<span class="small" style="color:var(--warn)">未检测到 ' + esc(App.langName(curLang)) + ' 编译器</span>'
      : '';
    const supportsO2 = App.supportsO2(curLang);

    App.setApp(
      '<div class="page-head"><div><a class="page-sub" href="#/problems">← 返回题库</a>' +
      '<h1 class="page-title"><span class="mono">' + esc(p.id) + '</span> · ' + esc(p.title) + '</h1></div>' +
      '<span class="spacer"></span>' + (canAi ? '<button class="btn" id="aiTestsBtn">AI 生成测试</button>' : '') +
      '<a class="btn" href="#/problem/' + esc(p.id) + '/edit">编辑题目</a>' +
      '<button class="btn" id="printProblemBtn">导出 PDF</button>' +
      '<button class="btn" id="exportProblemBtn">导出题目包</button>' +
      '<button class="btn danger" id="delProblemBtn">删除</button></div>' +
      examBanner +
      problemNav +
      '<div class="problem-layout">' +
      '<section class="pane"><h2 class="pane-title">题目描述</h2>' +
      '<div class="statement-meta">' + chips.join('') + '</div>' +
      '<div class="limits">时间限制 ' + p.timeLimit + ' ms · 内存限制 ' + p.memoryLimit + ' MB · 代码 ≤ ' + (p.codeLimitKB || 600) + ' KB · ' +
        (p.stackLimitKB ? '栈 ≤ ' + p.stackLimitKB + ' KB' : '栈不限') + ' · ' +
        (p.judgeType === 'special' ? '评测：特殊评判' : ('比对：' + (p.strictOutput ? '严格' : '忽略行末空格'))) + '</div>' +
      '<div class="md">' + App.md(p.description) + '</div>' +
      (p.inputFormat ? '<div class="md"><h3>输入格式</h3>' + App.md(p.inputFormat) + '</div>' : '') +
      (p.outputFormat ? '<div class="md"><h3>输出格式</h3>' + App.md(p.outputFormat) + '</div>' : '') +
      App.samplesHTML(p.samples) +
      (p.hint ? '<div class="md"><h3>提示</h3>' + App.md(p.hint) + '</div>' : '') +
      '</section>' +
      '<section class="pane workspace">' +
      '<div class="editor-toolbar">' +
      '<select id="langSel" class="select">' + App.LANG_ORDER.map(function (l) {
        return '<option value="' + l + '"' + (l === curLang ? ' selected' : '') + '>' + esc(App.LANGS[l].name) + '</option>';
      }).join('') + '</select>' +
      '<select id="stdSel" class="select">' + stdOptions(curLang) + '</select>' +
      '<button class="btn small" id="tplBtn">模板</button>' +
      '<button class="btn small" id="formatBtn" title="按设置页的默认格式化风格格式化">格式化</button>' +
      '<span class="spacer"></span>' + compWarn +
      '<button class="btn small" id="draftBtn" data-draft-btn>存草稿</button>' +
      '</div>' +
      '<div id="editorHost"></div>' +
      '<div class="editor-outline" id="outlineBox"><details open><summary>代码大纲</summary><div class="outline-list" id="outlineList"><span class="small muted">暂无函数或类</span></div></details></div>' +
      '<div class="actions">' +
      '<button class="btn primary" id="submitBtn" data-submit-btn>提交</button>' +
      '<label class="o2-switch" id="o2Wrap" title="使用 -O2 编译" style="display:' + (supportsO2 ? 'inline-flex' : 'none') + ';align-items:center;gap:6px;">' +
      '<input type="checkbox" id="o2Chk" checked> O2 优化</label>' +
      '<button class="btn" id="runBtn">自测运行（样例）</button>' +
      '<button class="help-circle" id="compileHintBtn" title="查看当前语言与标准的编译命令" aria-label="编译命令">?</button>' +
      '<span class="spacer"></span>' +
      '<span class="small muted">Ctrl+Enter 提交 · Ctrl+S 存草稿</span>' +
      '</div>' +
      '<details class="custom-input" id="customBox"><summary>自定义输入 / 调试（不生成提交记录）</summary>' +
      '<textarea id="customInput" class="input" placeholder="将作为标准输入运行一次"></textarea>' +
      '<div class="actions-row"><button class="btn small" id="runCustomBtn">运行自定义输入</button>' +
      '<span class="small muted">只运行，不判题，不记录</span></div></details>' +
      '<div class="result-host" id="resultHost"><div class="result-card"><span class="muted result-hint">提交或自测后，这里会显示结果、差异对比和首个不同行。</span></div></div>' +
      '</section></div>'
    );

    if (canAi && App.$('#aiTestsBtn')) {
      App.$('#aiTestsBtn').addEventListener('click', function () {
        openAiTests(p, async function (newTests) {
          const payload = Object.assign({}, p, { tests: newTests });
          await App.saveProblem(payload, p.id);
          p.tests = newTests;
        });
      });
    }

    const ed = window.OJEditor.create(App.$('#editorHost'), {
      lang: curLang, value: initialCode, height: 560, fontSize: S.editorFontSize,
      tabSize: S.editorTabSize, mode: S.editorMode
    });
    const langSel = App.$('#langSel');
    const stdSel = App.$('#stdSel');
    const resultHost = App.$('#resultHost');
    const submitBtn = App.$('#submitBtn');
    const runBtn = App.$('#runBtn');
    const o2Chk = App.$('#o2Chk');
    const compileHintBtn = App.$('#compileHintBtn');
    const outlineList = App.$('#outlineList');

    function syncO2() {
      const ok = App.supportsO2(langSel.value);
      App.$('#o2Wrap').style.display = ok ? 'inline-flex' : 'none';
    }

    function renderOutline() {
      if (!outlineList) return;
      const items = ed.outline ? ed.outline() : [];
      if (!items.length) {
        outlineList.innerHTML = '<span class="small muted">暂无符号</span>';
        return;
      }
      const roots = [], stack = [];
      items.forEach(function (it) {
        const node = { item: it, children: [] };
        while (stack.length && stack[stack.length - 1].item.depth >= it.depth) stack.pop();
        if (stack.length) stack[stack.length - 1].children.push(node);
        else roots.push(node);
        stack.push(node);
      });
      const labels = {
        class: 'C', struct: 'S', union: 'U', enum: 'E', namespace: 'N', interface: 'I',
        function: 'ƒ', field: 'F', variable: 'V', type: 'T'
      };
      function renderNode(node) {
        const it = node.item;
        const hasChildren = node.children.length > 0;
        const toggle = hasChildren
          ? '<button type="button" class="outline-toggle" aria-label="折叠" aria-expanded="true">▾</button>'
          : '<span class="outline-toggle outline-leaf" aria-hidden="true"></span>';
        const detail = it.detail
          ? '<span class="outline-detail">' + esc(it.detail) + '</span>'
          : '';
        return '<div class="outline-node' + (hasChildren ? ' has-children' : '') + '">' +
          '<div class="outline-row" style="padding-left:' + (4 + Math.max(0, it.depth) * 14) + 'px">' +
          toggle +
          '<button type="button" class="outline-item" data-line="' + it.line + '" title="第 ' + it.line + ' 行">' +
          '<span class="outline-kind kind-' + esc(it.kind) + '">' + (labels[it.kind] || '•') + '</span>' +
          '<span class="mono outline-name">' + esc(it.name) + '</span>' + detail +
          '<span class="outline-line">:' + it.line + '</span></button></div>' +
          (hasChildren ? '<div class="outline-children">' + node.children.map(renderNode).join('') + '</div>' : '') +
          '</div>';
      }
      outlineList.innerHTML = roots.map(renderNode).join('');
      App.$$('.outline-toggle', outlineList).forEach(function (btn) {
        if (btn.classList.contains('outline-leaf')) return;
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          const node = btn.closest('.outline-node');
          if (!node) return;
          const collapsed = node.classList.toggle('collapsed');
          btn.textContent = collapsed ? '▸' : '▾';
          btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        });
      });
      App.$$('.outline-item', outlineList).forEach(function (btn) {
        btn.addEventListener('click', function () {
          ed.jumpToLine(Number(btn.getAttribute('data-line')));
        });
      });
    }
    renderOutline();
    ed.element.addEventListener('input', App.debounce(renderOutline, 220));

    if (compileHintBtn) compileHintBtn.addEventListener('click', function () {
      const cmd = App.compileCommand(langSel.value, stdSel.value, o2Chk.checked, p.stackLimitKB);
      App.modal({
        title: '编译命令',
        body: '<div class="compile-help"><p>当前语言：<b>' + esc(App.langName(langSel.value)) +
          '</b> · 标准：<code>' + esc(stdSel.value) + '</code>' +
          (App.supportsO2(langSel.value) ? ' · O2 优化：' + (o2Chk.checked ? '开启' : '关闭') : '') + '</p>' +
          '<pre class="md-pre"><code>' + esc(cmd || '该语言无需单独编译') + '</code></pre>' +
          '<p class="small muted">这是服务端判题实际使用的编译命令；Python 只做语法检查，Java 使用 --release 指定版本，Go 使用 go build。</p></div>'
      });
    });

    if (examBanner) {
      const timerEl = App.$('#examTimer');
      const now = Date.now();
      const st = Date.parse(examList.start || 0), en = Date.parse(examList.end || 0);
      if (en && now > en) timerEl.textContent = '已结束';
      else if (st && now < st) App.startCountdown(timerEl, st, '距开始 ');
      else if (en) App.startCountdown(timerEl, en, '剩余 ');
    }

    function fillStd(lang) {
      stdSel.innerHTML = stdOptions(lang);
    }

    langSel.addEventListener('change', async function () {
      S.codeCache[p.id + ':' + curLang] = ed.getValue();
      const nl = langSel.value;
      curLang = nl;
      S.editorLang = nl;
      try { localStorage.setItem('ojq.lang', nl); } catch (e) { /* ignore */ }
      ed.setLang(nl);
      fillStd(nl);
      syncO2();
      renderOutline();
      let code = S.codeCache[p.id + ':' + nl];
      if (code == null) {
        ed.setValue(S.templates[nl] || App.FALLBACK_TEMPLATES[nl] || '');
        try {
          const draft = await App.loadDraft(p.id, nl);
          if (draft && draft.code != null && langSel.value === nl) ed.setValue(draft.code);
        } catch (e) { /* ignore */ }
        S.codeCache[p.id + ':' + nl] = ed.getValue();
      } else {
        ed.setValue(code);
      }
    });
    stdSel.addEventListener('change', function () {
      try { localStorage.setItem('ojq.std.' + curLang, stdSel.value); } catch (e) { /* ignore */ }
    });
    App.$('#tplBtn').addEventListener('click', function () {
      if (ed.getValue().trim() && !window.confirm('将使用代码模板覆盖当前内容，继续？')) return;
      ed.setValue(S.templates[curLang] || App.FALLBACK_TEMPLATES[curLang] || '');
    });
    App.$('#formatBtn').addEventListener('click', function () {
      const style = S.editorFormat === 'allman' ? 'allman' : 'kr';
      ed.setValue(window.OJEditor.format(ed.getValue(), curLang, style));
      App.toast(style === 'kr' ? '已格式化为 KR 风格' : '已格式化为 Allman 风格', 'ok');
    });
    App.$('#draftBtn').addEventListener('click', async function () {
      this.disabled = true;
      try {
        await App.saveDraft(p.id, curLang, ed.getValue());
        App.toast('草稿已保存（' + App.langName(curLang) + '）', 'ok');
      } catch (e) {
        App.toast('草稿保存失败：' + e.message, 'err');
      } finally { this.disabled = false; }
    });

    function codeSizeError(code) {
      const limitKB = Math.max(1, Number(p.codeLimitKB) || 600);
      const bytes = new TextEncoder().encode(code).length;
      return bytes > limitKB * 1024
        ? '代码长度超过限制：题目限制 ' + limitKB + ' KB，当前 ' + Math.ceil(bytes / 1024) + ' KB'
        : '';
    }

    async function doSubmit() {
      if (!S.online) { App.toast('离线单文件版无法判题，请运行 node server.js', 'err'); return; }
      const code = ed.getValue();
      if (!code.trim()) { App.toast('代码不能为空', 'err'); return; }
      const tooLong = codeSizeError(code);
      if (tooLong) { App.toast(tooLong, 'err'); return; }
      const lang = langSel.value;
      const std = stdSel.value;
      let listId = '';
      if (examList) {
        if (App.examWindow(examList)) listId = examList.id;
        else App.toast('当前不在考试时间内，本次提交不计入题单', 'err');
      }
      submitBtn.disabled = true;
      runBtn.disabled = true;
      resultHost.innerHTML = '<div class="result-card"><span class="spin"></span> 正在提交并排队判题…</div>';
      try {
        const r = await App.submitCode({ user: S.user, problemId: p.id, lang: lang, std: std, o2: o2Chk.checked, code: code, listId: listId });
        App.toast('提交成功，编号 ' + r.sid, 'ok');
        resultHost.innerHTML = '<div class="result-card"><span class="spin"></span> 判题中（' + esc(r.sid) + '）…</div>';
        App.watchSubmission(r.sid, resultHost, {});
      } catch (e) {
        resultHost.innerHTML = '<div class="error-box">' + esc(e.message) + '</div>';
        App.toast('提交失败：' + e.message, 'err');
      } finally {
        submitBtn.disabled = false;
        runBtn.disabled = false;
      }
    }
    submitBtn.addEventListener('click', doSubmit);

    async function doRun(custom) {
      if (!S.online) { App.toast('离线单文件版无法运行代码，请运行 node server.js', 'err'); return; }
      const code = ed.getValue();
      if (!code.trim()) { App.toast('代码不能为空', 'err'); return; }
      const tooLong = codeSizeError(code);
      if (tooLong) { App.toast(tooLong, 'err'); return; }
      const payload = { problemId: p.id, lang: langSel.value, std: stdSel.value, o2: o2Chk.checked, code: code };
      if (custom) {
        const inputText = App.$('#customInput').value;
        if (!inputText.trim()) { App.toast('请输入自定义输入', 'err'); return; }
        payload.input = inputText;
      }
      runBtn.disabled = true;
      submitBtn.disabled = true;
      resultHost.innerHTML = '<div class="result-card"><span class="spin"></span> 正在编译并运行' + (custom ? '自定义输入' : '全部样例') + '…</div>';
      try {
        const res = await App.runCode(payload);
        resultHost.innerHTML = App.runResultHTML(res, !!custom);
        App.toast(custom ? '自定义运行完成' : '样例自测完成', 'ok');
      } catch (e) {
        resultHost.innerHTML = '<div class="error-box">' + esc(e.message) + '</div>';
        App.toast('运行失败：' + e.message, 'err');
      } finally {
        runBtn.disabled = false;
        submitBtn.disabled = false;
      }
    }
    runBtn.addEventListener('click', function () { doRun(false); });
    App.$('#runCustomBtn').addEventListener('click', function () { doRun(true); });

    const exportBtn = App.$('#exportProblemBtn');
    if (exportBtn) exportBtn.addEventListener('click', async function () {
      if (!S.online) { App.toast('离线单文件版不支持导出题目包', 'err'); return; }
      this.disabled = true;
      try {
        await App.downloadExport('/api/problems/export', { ids: [p.id] }, 'ojq-problem-' + p.id + '.zip');
        App.toast('已开始下载题目包', 'ok');
      } catch (e) { App.toast('导出失败：' + e.message, 'err'); }
      finally { this.disabled = false; }
    });

    const printBtn = App.$('#printProblemBtn');
    if (printBtn) printBtn.addEventListener('click', function () { App.printProblem(p); });

    App.$('#delProblemBtn').addEventListener('click', async function () {
      if (!window.confirm('确定删除题目 ' + p.id + ' 吗？该操作不可撤销。')) return;
      this.disabled = true;
      try {
        await App.deleteProblem(p.id);
        App.toast('题目已删除', 'ok');
        location.hash = '#/problems';
      } catch (e) {
        App.toast('删除失败：' + e.message, 'err');
        this.disabled = false;
      }
    });
  });

  function defaultProblem() {
    return {
      title: '', source: '本地题库', difficulty: '', difficultyStars: 0, tags: [], knowledge: [],
      description: '', inputFormat: '', outputFormat: '', hint: '',
      samples: [], tests: [], timeLimit: 1000, memoryLimit: 256,
      codeLimitKB: 600, stackLimitKB: 0,
      strictOutput: false, judgeType: 'normal',
      specialJudge: { mode: 'float', eps: 1e-6, lang: 'cpp', code: '' },
      origin: 'local'
    };
  }

  async function viewEditProblem(id) {
    App.setDocumentTitle(id ? '编辑题目 ' + id : '添加题目');
    if (App.isGuest()) {
      App.showLogin('登录后可以添加或编辑题目');
      return;
    }
    if (!window.OJEditor) {
      App.setApp('<div class="error-box">编辑器内核未加载，请刷新页面。</div>');
      return;
    }
    let existing = id ? S.problems.find(function (x) { return x.id === id; }) : null;
    const fetched = !id ? S.fetchedDraft : null;
    if (!id) S.fetchedDraft = null;
    if (id && !existing) {
      App.setApp('<div class="empty"><div class="big">题目不存在</div><div>' + esc(id) + '</div></div>');
      return;
    }
    const base = Object.assign(defaultProblem(), existing || {}, fetched || {});
    const samples = (Array.isArray(base.samples) && base.samples.length ? base.samples : [{ input: '', output: '' }])
      .map(function (s) { return { input: s.input || '', output: s.output || '' }; });
    const tests = (Array.isArray(base.tests) ? base.tests : []).map(function (t) {
      return { input: t.input || '', output: t.output || '', points: typeof t.points === 'number' ? t.points : null };
    });
    const canAi = !!(S.online && S.auth.user && (S.auth.user.role === 'admin' || S.auth.user.aiAllowed));
    const problemTagChoices = [];
    function addProblemTagChoice(t) {
      const tag = String(t == null ? '' : t).trim().slice(0, 40);
      if (tag && problemTagChoices.indexOf(tag) < 0) problemTagChoices.push(tag);
    }
    (App.DEFAULT_TAGS || ['洛谷', '牛客', 'VJudge', '拼题A', '基础', '算法', 'NOI', '拔高']).concat(
      App.getCustomTags ? App.getCustomTags() : [],
      Array.isArray(base.tags) ? base.tags : []
    ).forEach(addProblemTagChoice);
    const selectedProblemTags = Array.isArray(base.tags) ? base.tags.map(function (t) { return String(t || '').trim(); }).filter(Boolean) : [];

    App.setApp(
      '<div class="page-head"><div><a class="page-sub" href="#/problems">← 返回题库</a>' +
      '<h1 class="page-title">' + (id ? '编辑题目 ' + esc(id) : '添加题目') + '</h1>' +
      '<div class="page-sub">题面支持 Markdown 渲染 · 测试点为空时自动使用样例判题</div></div>' +
      '<span class="spacer"></span>' + (canAi ? '<button class="btn" id="aiProblemBtn">AI 编题</button>' +
        '<button class="btn" id="aiTestsBtn">AI 生成测试</button>' : '') +
      '<button class="btn" id="cancelEdit">取消</button>' +
      '<button class="btn primary" id="saveProblem">保存题目</button></div>' +
      (fetched ? '<div class="notice-box">已从站外拉取题目草稿（实验性功能，可能不完整）。来源：' + esc(base.source || '') + '，请核对题面、样例与限制后保存。</div>' : '') +
      '<div class="settings-card"><div class="form-grid">' +
      '<div class="field"><label>标题 *</label><input id="pf_title" class="input" maxlength="200"></div>' +
      '<div class="field"><label>来源</label><input id="pf_source" class="input" maxlength="100" placeholder="本地题库 / 洛谷 Pxxxx"></div>' +
      '<div class="field"><label>难度</label><input id="pf_difficulty" class="input" maxlength="20" placeholder="入门 / 简单 / 中等 / 困难"></div>' +
      '<div class="field"><label>难度指数（可选）</label><select id="pf_stars" class="select">' +
      '<option value="0">无星（最简单 / 未设置）</option>' +
      [1, 2, 3, 4, 5].map(function (n) {
        return '<option value="' + n + '">' + '★'.repeat(n) + '（' + n + ' 星）</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label>时间限制（ms）</label><input id="pf_time" class="input" type="number" min="100" max="20000"></div>' +
      '<div class="field"><label>内存限制（MB）</label><input id="pf_mem" class="input" type="number" min="16" max="4096"></div>' +
      '<div class="field"><label>代码长度上限（KB）</label><input id="pf_code" class="input" type="number" min="1" max="1024"></div>' +
      '<div class="field"><label>栈限制（KB，0=不限制）</label><input id="pf_stack" class="input" type="number" min="0" max="65536"></div>' +
      '<div class="field"><label>标签（可多选，逗号分隔）</label>' +
      '<div id="pf_tag_picker" class="tag-picker">' +
      '<input type="search" id="pf_tag_search" class="input tag-search" placeholder="搜索标签…">' +
      problemTagChoices.map(function (t) {
        return '<label class="tag-choice"><input type="checkbox" value="' + esc(t) + '"' +
          (selectedProblemTags.indexOf(t) >= 0 ? ' checked' : '') + '> #' + esc(t) + '</label>';
      }).join('') +
      '<button type="button" class="tag-choice tag-add-choice" id="pf_tag_add_inline">+ 新增标签</button></div>' +
      '<input id="pf_tags" class="input" placeholder="基础, 模拟"></div>' +
      '<div class="field"><label>知识点（可选，逗号分隔）</label><input id="pf_knowledge" class="input" placeholder="二分, 动态规划"></div>' +
      '<div class="field"><label>输出比对</label><label class="inline"><input type="checkbox" id="pf_strict"> 严格比对（默认忽略行末空格与末尾空行）</label></div>' +
      '<div class="field"><label>气球颜色（可选）</label><input id="pf_balloon" class="input" maxlength="20" placeholder="#ef4444，留空按题序自动分配"></div>' +
      '<div class="field"><label>评测方式</label><select id="pf_judgeType" class="select">' +
      '<option value="normal">普通比对（与标准答案逐项比较）</option>' +
      '<option value="special">特殊评判（Special Judge）</option></select></div>' +
      '</div>' +
      '<div class="settings-card" id="pf_spjCard" style="display:none;"><div class="settings-title">特殊评判（Special Judge）</div>' +
      '<div class="muted small" style="margin-bottom:8px;">用于答案不唯一（多解 / 构造题）或实数答案的题目：不再逐字比对，而是按规则或校验器判断选手输出是否合格。详见 README「特殊评判」章节。</div>' +
      '<div class="form-grid">' +
      '<div class="field"><label>校验方式</label><select id="pf_specMode" class="select">' +
      '<option value="float">内置浮点误差比较</option>' +
      '<option value="code">自定义校验器</option></select></div>' +
      '<div class="field" id="pf_epsField"><label>允许误差（绝对值 / 相对值，如 1e-6）</label>' +
      '<input id="pf_eps" class="input" type="text" placeholder="1e-6" value="1e-6"></div>' +
      '<div class="field" id="pf_langField" style="display:none;"><label>校验器语言</label><select id="pf_specLang" class="select">' +
      '<option value="cpp">C++</option><option value="c">C</option><option value="python">Python</option></select></div>' +
      '</div>' +
      '<div class="field" id="pf_codeField" style="display:none;"><label>校验器代码</label>' +
      '<textarea id="pf_specCode" class="input" rows="12" spellcheck="false" style="font-family:var(--mono);font-size:12px;"></textarea>' +
      '<div class="muted small">约定：argv[1]=题目输入，argv[2]=标准答案，argv[3]=选手输出；退出码 0 表示通过，非 0 表示不通过（stderr / stdout 会作为原因展示）。</div>' +
      '<div class="actions-row"><button class="btn small" id="fillSpjTemplate">填入模板</button>' +
      '<span class="small muted">校验器与选手代码一样在沙箱中编译运行。</span></div></div></div>' +
      '<div class="field"><label>题目描述（Markdown，支持 $行内公式$ 与 $$块级公式$$）</label>' +
      '<div class="md-tools actions-row"><button class="btn small" type="button" id="insertImgBtn">插入图片</button>' +
      '<input id="imgFileInput" type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden>' +
      '<span class="small muted">图片会压缩后上传到 data/uploads，并插入 ![](/uploads/…) 到光标处</span></div>' +
      '<div class="md-editor-wrap"><textarea id="pf_desc" class="input" rows="8"></textarea><div class="md-preview" id="pf_preview"></div></div></div>' +
      '<div class="field"><label>输入格式（Markdown）</label><textarea id="pf_input" class="input" rows="3"></textarea></div>' +
      '<div class="field"><label>输出格式（Markdown）</label><textarea id="pf_output" class="input" rows="3"></textarea></div>' +
      '<div class="field"><label>提示 / 说明（Markdown，可选）</label><textarea id="pf_hint" class="input" rows="3"></textarea></div>' +
      '</div>' +
      '<div class="settings-card"><div class="settings-title">样例（展示 + 自测运行）</div>' +
      '<div id="samplesBox" class="test-rows"></div>' +
      '<div class="actions-row"><button class="btn small" id="addSample">添加样例</button>' +
      '<span class="small muted">自测运行会依次运行全部样例，不生成提交记录。</span></div></div>' +
      '<div class="settings-card"><div class="settings-title">测试点（正式判题；为空则使用样例）</div>' +
      '<div id="testsBox" class="test-rows"></div>' +
      '<div class="actions-row"><button class="btn small" id="addTest">添加测试点</button>' +
      '<button class="btn small" id="importSamples">从样例导入</button>' +
      '<span class="small muted">分值用于考试「按测试点计分」模式；留空则自动平分 100 分。</span></div></div>'
    );

    App.$('#pf_title').value = base.title || '';
    App.$('#pf_source').value = base.source || '';
    App.$('#pf_difficulty').value = base.difficulty || '';
    App.$('#pf_stars').value = String(Math.max(0, Math.min(5, Math.round(Number(base.difficultyStars) || 0))));
    App.$('#pf_time').value = base.timeLimit || 1000;
    App.$('#pf_mem').value = base.memoryLimit || 256;
    App.$('#pf_code').value = base.codeLimitKB || 600;
    App.$('#pf_stack').value = base.stackLimitKB || 0;
    App.$('#pf_tags').value = (base.tags || []).join(', ');
    function attachProblemTagChoice(cb) {
      cb.addEventListener('change', function () {
        const picked = App.$$('#pf_tag_picker input[type="checkbox"]')
          .filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
        App.$('#pf_tags').value = picked.join(', ');
      });
    }
    App.$$('#pf_tag_picker input[type="checkbox"]').forEach(attachProblemTagChoice);
    const pfTagSearch = App.$('#pf_tag_search');
    function filterProblemEditorTags() {
      const kw = String((pfTagSearch || {}).value || '').trim().toLowerCase();
      App.$$('#pf_tag_picker .tag-choice').forEach(function (label) {
        label.style.display = (!kw || label.textContent.toLowerCase().indexOf(kw) >= 0) ? '' : 'none';
      });
    }
    if (pfTagSearch) pfTagSearch.addEventListener('input', filterProblemEditorTags);
    const problemTagAdd = App.$('#pf_tag_add_inline');
    if (problemTagAdd) problemTagAdd.addEventListener('click', function () {
      const raw = window.prompt('新增标签名称（最多 40 字）：');
      if (raw == null) return;
      const tag = String(raw).trim().slice(0, 40);
      if (!tag) { App.toast('标签名不能为空', 'err'); return; }
      const exists = App.$$('#pf_tag_picker input[type="checkbox"]').find(function (x) { return x.value === tag; });
      if (exists) { exists.checked = true; exists.dispatchEvent(new Event('change')); return; }
      App.addCustomTag(tag);
      const picker = App.$('#pf_tag_picker');
      const label = document.createElement('label');
      label.className = 'tag-choice';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.value = tag;
      cb.checked = true;
      label.appendChild(cb);
      label.appendChild(document.createTextNode(' #' + tag));
      picker.insertBefore(label, problemTagAdd);
      attachProblemTagChoice(cb);
      cb.dispatchEvent(new Event('change'));
      filterProblemEditorTags();
    });
    App.$('#pf_knowledge').value = (base.knowledge || []).join(', ');
    App.$('#pf_strict').checked = !!base.strictOutput;
    App.$('#pf_balloon').value = base.balloonColor || '';
    const specInit = base.specialJudge || {};
    App.$('#pf_judgeType').value = base.judgeType === 'special' ? 'special' : 'normal';
    App.$('#pf_specMode').value = specInit.mode === 'code' ? 'code' : 'float';
    App.$('#pf_eps').value = specInit.eps != null ? specInit.eps : '1e-6';
    App.$('#pf_specLang').value = ['c', 'cpp', 'python'].indexOf(specInit.lang) >= 0 ? specInit.lang : 'cpp';
    App.$('#pf_specCode').value = specInit.code || '';
    App.$('#pf_desc').value = base.description || '';
    App.$('#pf_input').value = base.inputFormat || '';
    App.$('#pf_output').value = base.outputFormat || '';
    App.$('#pf_hint').value = base.hint || '';

    function updatePreview() {
      const v = App.$('#pf_desc').value;
      App.$('#pf_preview').innerHTML = App.md(v) || '<span class="muted small">Markdown 预览</span>';
    }
    updatePreview();
    App.$('#pf_desc').addEventListener('input', App.debounce(updatePreview, 150));

    /* ---- 题面图片上传 ---- */
    const imgBtn = App.$('#insertImgBtn');
    const imgInput = App.$('#imgFileInput');
    if (imgBtn && imgInput) {
      imgBtn.addEventListener('click', function () {
        if (!S.online) { App.toast('离线单文件版不支持图片上传', 'err'); return; }
        imgInput.click();
      });
      imgInput.addEventListener('change', async function () {
        const file = imgInput.files && imgInput.files[0];
        imgInput.value = '';
        if (!file) return;
        if (file.size > 8 * 1024 * 1024) { App.toast('图片过大（上限 8 MB）', 'err'); return; }
        imgBtn.disabled = true;
        imgBtn.textContent = '上传中…';
        try {
          const dataUrl = await App.shrinkImage(file);
          const r = await App.uploadImage(dataUrl);
          const ta = App.$('#pf_desc');
          const start = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
          const end = ta.selectionEnd != null ? ta.selectionEnd : start;
          const snippet = '![](' + r.url + ')';
          ta.value = ta.value.slice(0, start) + snippet + ta.value.slice(end);
          ta.focus();
          ta.selectionStart = ta.selectionEnd = start + snippet.length;
          updatePreview();
          App.toast('图片已插入题面', 'ok');
        } catch (e) { App.toast('上传失败：' + e.message, 'err'); }
        imgBtn.disabled = false;
        imgBtn.textContent = '插入图片';
      });
    }

    const SPJ_TEMPLATES = {
      cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main(int argc, char** argv) {\n    if (argc < 4) return 2;\n    ifstream fin(argv[1]), fans(argv[2]), fout(argv[3]);\n    // 示例：逐整数比较，允许 ±1 误差；换行与空格不敏感\n    long long a, b;\n    while (fans >> a) {\n        if (!(fout >> b)) { cerr << "输出项不足" << endl; return 1; }\n        if (llabs(a - b) > 1) { cerr << "答案不一致：" << b << "（期望 " << a << "）" << endl; return 1; }\n    }\n    string extra;\n    if (fout >> extra) { cerr << "输出有多余内容：" << extra << endl; return 1; }\n    return 0;\n}\n',
      c: '#include <stdio.h>\n#include <stdlib.h>\n\nint main(int argc, char** argv) {\n    if (argc < 4) return 2;\n    FILE* fans = fopen(argv[2], "r");\n    FILE* fout = fopen(argv[3], "r");\n    if (!fans || !fout) return 2;\n    long long a, b;\n    while (fscanf(fans, "%lld", &a) == 1) {\n        if (fscanf(fout, "%lld", &b) != 1) { fprintf(stderr, "输出项不足\\n"); return 1; }\n        if (llabs(a - b) > 1) { fprintf(stderr, "答案不一致：%lld（期望 %lld）\\n", b, a); return 1; }\n    }\n    return 0;\n}\n',
      python: 'import sys\n\n\ndef main():\n    if len(sys.argv) < 4:\n        return 2\n    with open(sys.argv[2], encoding="utf-8") as f:\n        expected = f.read().split()\n    with open(sys.argv[3], encoding="utf-8") as f:\n        actual = f.read().split()\n    if len(actual) != len(expected):\n        print("输出项数不一致：期望 %d 项，实际 %d 项" % (len(expected), len(actual)), file=sys.stderr)\n        return 1\n    for i, (a, e) in enumerate(zip(expected, actual), 1):\n        if a != e:\n            print("第 %d 项不一致：%s（期望 %s）" % (i, e, a), file=sys.stderr)\n            return 1\n    return 0\n\n\nsys.exit(main())\n'
    };

    function syncJudgeUI() {
      const special = App.$('#pf_judgeType').value === 'special';
      App.$('#pf_spjCard').style.display = special ? '' : 'none';
      const codeMode = App.$('#pf_specMode').value === 'code';
      App.$('#pf_epsField').style.display = codeMode ? 'none' : '';
      App.$('#pf_langField').style.display = codeMode ? '' : 'none';
      App.$('#pf_codeField').style.display = codeMode ? '' : 'none';
    }
    syncJudgeUI();
    App.$('#pf_judgeType').addEventListener('change', syncJudgeUI);
    App.$('#pf_specMode').addEventListener('change', syncJudgeUI);
    App.$('#fillSpjTemplate').addEventListener('click', function () {
      const lang = App.$('#pf_specLang').value;
      App.$('#pf_specCode').value = SPJ_TEMPLATES[lang] || SPJ_TEMPLATES.cpp;
      App.toast('已填入 ' + App.langName(lang) + ' 校验器模板', 'ok');
    });

    const samplesBox = App.$('#samplesBox');
    const testsBox = App.$('#testsBox');
    function renderSamples() {
      if (!samples.length) {
        samplesBox.innerHTML = '<div class="muted small">暂无样例，可点击下方按钮添加。</div>';
        return;
      }
      samplesBox.innerHTML = samples.map(function (s, i) {
        return '<div class="test-row"><div class="test-head"><b>样例 ' + (i + 1) + '</b>' +
          '<span class="spacer"></span><button class="iconbtn" data-act="del-sample" data-i="' + i + '" title="删除">×</button></div>' +
          '<div class="cases-grid"><div><div class="small muted">输入</div><textarea data-kind="sample" data-i="' + i + '" data-f="input">' + esc(s.input) + '</textarea></div>' +
          '<div><div class="small muted">输出</div><textarea data-kind="sample" data-i="' + i + '" data-f="output">' + esc(s.output) + '</textarea></div></div></div>';
      }).join('');
    }
    function renderTests() {
      if (!tests.length) {
        testsBox.innerHTML = '<div class="muted small">暂无测试点。留空时判题将自动使用样例。</div>';
        return;
      }
      testsBox.innerHTML = tests.map(function (t, i) {
        return '<div class="test-row"><div class="test-head"><b>测试点 ' + (i + 1) + '</b>' +
          '<label class="small muted">分值 <input class="input points-input" type="number" min="0" data-kind="test" data-i="' + i + '" data-f="points" value="' + (t.points == null ? '' : esc(t.points)) + '" placeholder="自动"></label>' +
          '<span class="spacer"></span><button class="iconbtn" data-act="del-test" data-i="' + i + '" title="删除">×</button></div>' +
          '<div class="cases-grid"><div><div class="small muted">输入</div><textarea data-kind="test" data-i="' + i + '" data-f="input">' + esc(t.input) + '</textarea></div>' +
          '<div><div class="small muted">输出</div><textarea data-kind="test" data-i="' + i + '" data-f="output">' + esc(t.output) + '</textarea></div></div></div>';
      }).join('');
    }
    renderSamples();
    renderTests();

    if (canAi && App.$('#aiProblemBtn')) {
      App.$('#aiProblemBtn').addEventListener('click', function () {
        App.modal({
          title: 'AI 编题',
          wide: true,
          body: '<div class="notice-box">AI 会生成题面、样例和 20 个测试点，并用参考程序实际验证；验证通过后才能填入表单。</div>' +
            '<div class="form-grid">' +
            '<div class="field"><label>出题方向</label><select id="aiDirection" class="select">' +
            ['基础语法','数据结构','基础算法','图论','动态规划','字符串','数学','搜索','高级数据结构','综合','自定义'].map(function (x) { return '<option>' + x + '</option>'; }).join('') +
            '</select></div>' +
            '<div class="field"><label>自定义方向（可选）</label><input id="aiCustomDirection" class="input" maxlength="100" placeholder="例如：带修莫队 / 树上问题"></div>' +
            '<div class="field"><label>难度</label><select id="aiStars" class="select">' +
            [0,1,2,3,4,5].map(function (n) { return '<option value="' + n + '"' + (n === 3 ? ' selected' : '') + '>' + (n ? '★'.repeat(n) + '（' + n + ' 星）' : '0 星（最简单）') + '</option>'; }).join('') +
            '</select></div></div>' +
            '<div id="aiGenStatus" class="muted small" style="margin-top:10px;">选择方向和难度后点击「生成并验证」。</div>' +
            '<div id="aiGenPreview" style="margin-top:10px;"></div>',
          footer: [
            { text: '取消', cls: 'ghost', onClick: function (close) { close(); } },
            { text: '生成并验证', cls: 'primary', onClick: async function (close) {
              const status = App.$('#aiGenStatus');
              const preview = App.$('#aiGenPreview');
              const btn = document.querySelector('#modal-root .modal-foot button.primary');
              if (btn) btn.disabled = true;
              status.textContent = '正在调用模型并运行参考程序验证 20 个测试点，请稍候…';
              preview.innerHTML = '';
              try {
                const res = await App.api('/api/ai/generate', {
                  method: 'POST', body: JSON.stringify({
                    direction: App.$('#aiDirection').value,
                    customDirection: App.$('#aiCustomDirection').value,
                    difficultyStars: Number(App.$('#aiStars').value) || 0
                  })
                });
                const p = res.problem;
                status.innerHTML = '<span style="color:var(--ok)">验证通过：' + esc(String(res.verification.count)) + ' 个测试点 · ' + esc(res.provider) + ' / ' + esc(res.model) + '</span>';
                preview.innerHTML = '<div class="test-row"><b>' + esc(p.title) + '</b>' +
                  '<div class="small" style="margin-top:6px;">' + App.md(p.description || '') + '</div>' +
                  '<div class="muted small" style="margin-top:6px;">测试点：' + p.tests.length + ' 个，每个 5 分；样例 2 个</div>' +
                  '<div class="actions-row"><button class="btn small primary" id="aiApplyBtn">确认并填入表单</button></div></div>';
                App.$('#aiApplyBtn').addEventListener('click', function () {
                  App.$('#pf_title').value = p.title || '';
                  if (!App.$('#pf_source').value.trim()) App.$('#pf_source').value = 'AI 编题';
                  App.$('#pf_difficulty').value = String(p.difficultyStars || 0);
                  App.$('#pf_stars').value = String(p.difficultyStars || 0);
                  App.$('#pf_tags').value = (p.tags || []).join(', ');
                  App.$('#pf_knowledge').value = (p.knowledge || []).join(', ');
                  App.$('#pf_desc').value = p.description || '';
                  App.$('#pf_input').value = p.inputFormat || '';
                  App.$('#pf_output').value = p.outputFormat || '';
                  App.$('#pf_hint').value = p.hint || '';
                  samples.length = 0; (p.samples || []).forEach(function (s) { samples.push({ input: s.input || '', output: s.output || '' }); });
                  tests.length = 0; (p.tests || []).forEach(function (t) { tests.push({ input: t.input || '', output: t.output || '', points: 5 }); });
                  renderSamples(); renderTests(); updatePreview(); close(); App.toast('AI 题目已填入表单，请核对后保存', 'ok');
                });
              } catch (e) {
                status.textContent = '生成失败：' + e.message;
                status.style.color = 'var(--bad)';
              } finally { if (btn) btn.disabled = false; }
            }}
          ]
        });
      });
    }

    if (canAi && App.$('#aiTestsBtn')) {
      App.$('#aiTestsBtn').addEventListener('click', function () {
        const problem = {
          title: App.$('#pf_title').value,
          description: App.$('#pf_desc').value,
          inputFormat: App.$('#pf_input').value,
          outputFormat: App.$('#pf_output').value,
          samples: samples.slice()
        };
        openAiTests(problem, function (newTests) {
          tests.length = 0;
          newTests.forEach(function (t) { tests.push({ input: t.input, output: t.output, points: t.points || 5 }); });
          renderTests();
        });
      });
    }

    function bindRows(box) {
      box.addEventListener('input', function (e) {
        const t = e.target;
        const kind = t.getAttribute('data-kind');
        if (!kind) return;
        const i = +t.getAttribute('data-i');
        const f = t.getAttribute('data-f');
        if (kind === 'sample') {
          if (samples[i]) samples[i][f] = t.value;
        } else if (tests[i]) {
          if (f === 'points') {
            const v = t.value.trim();
            tests[i].points = v === '' ? null : Math.max(0, Number(v) || 0);
          } else {
            tests[i][f] = t.value;
          }
        }
      });
      box.addEventListener('click', function (e) {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const i = +b.getAttribute('data-i');
        if (b.getAttribute('data-act') === 'del-sample') samples.splice(i, 1);
        else tests.splice(i, 1);
        renderSamples();
        renderTests();
      });
    }
    bindRows(samplesBox);
    bindRows(testsBox);

    App.$('#addSample').addEventListener('click', function () {
      samples.push({ input: '', output: '' });
      renderSamples();
    });
    App.$('#addTest').addEventListener('click', function () {
      tests.push({ input: '', output: '', points: null });
      renderTests();
    });
    App.$('#importSamples').addEventListener('click', function () {
      const valid = samples.filter(function (s) { return s.input !== '' || s.output !== ''; });
      if (!valid.length) { App.toast('没有可导入的样例', 'err'); return; }
      valid.forEach(function (s) { tests.push({ input: s.input, output: s.output, points: null }); });
      renderTests();
      App.toast('已从样例导入 ' + valid.length + ' 个测试点', 'ok');
    });

    function splitList(v) {
      return v.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean);
    }

    App.$('#saveProblem').addEventListener('click', async function () {
      const title = App.$('#pf_title').value.trim();
      if (!title) { App.toast('标题不能为空', 'err'); App.$('#pf_title').focus(); return; }
      const payload = {
        title: title,
        source: App.$('#pf_source').value.trim() || '本地题库',
        difficulty: App.$('#pf_difficulty').value.trim(),
        difficultyStars: Math.max(0, Math.min(5, Math.round(Number(App.$('#pf_stars').value) || 0))),
        tags: splitList(App.$('#pf_tags').value),
        knowledge: splitList(App.$('#pf_knowledge').value),
        description: App.$('#pf_desc').value,
        inputFormat: App.$('#pf_input').value,
        outputFormat: App.$('#pf_output').value,
        hint: App.$('#pf_hint').value,
        samples: samples.filter(function (s) { return s.input !== '' || s.output !== ''; }),
        tests: tests.filter(function (t) { return t.input !== '' || t.output !== ''; }).map(function (t) {
          const o = { input: t.input, output: t.output };
          if (t.points != null && isFinite(t.points)) o.points = Number(t.points);
          return o;
        }),
        timeLimit: Math.max(100, Math.min(20000, Number(App.$('#pf_time').value) || 1000)),
        memoryLimit: Math.max(16, Math.min(4096, Number(App.$('#pf_mem').value) || 256)),
        codeLimitKB: Math.max(1, Math.min(1024, Number(App.$('#pf_code').value) || 600)),
        stackLimitKB: Math.max(0, Math.min(65536, Number(App.$('#pf_stack').value) || 0)),
        strictOutput: App.$('#pf_strict').checked,
        balloonColor: App.$('#pf_balloon').value.trim(),
        judgeType: App.$('#pf_judgeType').value === 'special' ? 'special' : 'normal',
        specialJudge: {
          mode: App.$('#pf_specMode').value === 'code' ? 'code' : 'float',
          eps: Number(App.$('#pf_eps').value) || 1e-6,
          lang: App.$('#pf_specLang').value,
          code: App.$('#pf_specCode').value
        },
        origin: base.origin || 'local',
        externalId: base.externalId || '',
        officialId: base.officialId || ''
      };
      this.disabled = true;
      try {
        const saved = await App.saveProblem(payload, id);
        App.toast('题目已保存：' + saved.id, 'ok');
        location.hash = '#/problem/' + saved.id;
      } catch (e) {
        App.toast('保存失败：' + e.message, 'err');
        this.disabled = false;
      }
    });
    App.$('#cancelEdit').addEventListener('click', function () {
      location.hash = id ? '#/problem/' + id : '#/problems';
    });
  }

  App.route('new-problem', async function () {
    return viewEditProblem(null);
  });
})();
