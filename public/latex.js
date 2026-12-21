// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

/**
 * OJLatex —— 极简 LaTeX 子集 → MathML 转换器（零依赖，浏览器原生渲染）。
 *
 * 为什么不用 KaTeX：项目要求零依赖、不连外网 CDN；而 Chrome 109+ / Edge / Firefox
 * 都已原生支持 MathML Core，把 LaTeX 转成 MathML 即可获得排版效果，且中文文本不受影响。
 *
 * 支持范围（覆盖 OJ 题面绝大多数写法）：
 *   - 行内 $...$、块级 $$...$$、\(...\)、\[...\]（由 app.js 负责切分）；
 *   - 分数 \frac \dfrac、根号 \sqrt 与 \sqrt[n]{x}；
 *   - 上下标 ^ _，\sum \prod \int \oint 等大运算符的上下限；
 *   - 希腊字母、常用关系/运算符、\text \mathrm \mathbf；
 *   - \left( ... \right)、\overline \underline \hat \bar \vec；
 *   - \begin{cases} / \begin{matrix|pmatrix|bmatrix|vmatrix} 表格；
 *   - 间距 \, \; \: \! \quad \qquad。
 *
 * 不支持：TikZ、\usepackage、自定义宏、复杂对齐环境（align/gather）等排版宏包能力。
 */
(function (root) {
  'use strict';

  var GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε',
    zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
    lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ',
    varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ',
    varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
    Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω'
  };

  var SYMBOLS = {
    times: '×', div: '÷', pm: '±', mp: '∓', cdot: '⋅', ast: '∗', star: '⋆',
    le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈',
    equiv: '≡', sim: '∼', simeq: '≃', propto: '∝', infty: '∞', partial: '∂',
    nabla: '∇', forall: '∀', exists: '∃', nexists: '∄', emptyset: '∅',
    varnothing: '∅', in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆',
    supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖',
    to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
    Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', mapsto: '↦',
    uparrow: '↑', downarrow: '↓', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
    odot: '⊙', oplus: '⊕', otimes: '⊗', perp: '⊥', parallel: '∥', angle: '∠',
    triangle: '△', square: '□', degrees: '°', prime: '′', therefore: '∴',
    because: '∵', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉',
    langle: '⟨', rangle: '⟩', vert: '|', Vert: '‖', mid: '∣',
    sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮'
  };

  var FUNC_NAMES = {
    sin: 'sin', cos: 'cos', tan: 'tan', cot: 'cot', sec: 'sec', csc: 'csc',
    arcsin: 'arcsin', arccos: 'arccos', arctan: 'arctan',
    sinh: 'sinh', cosh: 'cosh', tanh: 'tanh',
    log: 'log', ln: 'ln', lg: 'lg', exp: 'exp',
    max: 'max', min: 'min', sup: 'sup', inf: 'inf', lim: 'lim',
    det: 'det', gcd: 'gcd', lcm: 'lcm', mod: 'mod', bmod: 'mod'
  };

  var LARGE_OPS = { sum: 1, prod: 1, coprod: 1, int: 1, iint: 1, iiint: 1, oint: 1, lim: 1, max: 1, min: 1, sup: 1, inf: 1 };
  var SPACES = { ',': '0.167em', ':': '0.222em', ';': '0.278em', '!': '-0.167em', 'quad': '1em', 'qquad': '2em', ' ': '0.25em' };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function tokenize(src) {
    var toks = [];
    var i = 0;
    var s = String(src || '');
    while (i < s.length) {
      var c = s.charAt(i);
      if (c === '\\') {
        var m = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
        if (!m) { i++; continue; }
        toks.push({ t: 'cmd', v: m[1] });
        i += m[0].length;
        continue;
      }
      if (c === '{' || c === '}' || c === '^' || c === '_' || c === '&') {
        toks.push({ t: c });
        i++;
        continue;
      }
      if (c === ' ' || c === '\n' || c === '\t' || c === '\r') {
        toks.push({ t: 'space' });
        i++;
        continue;
      }
      if (/[0-9]/.test(c)) {
        var num = /^[0-9]+(?:\.[0-9]+)?/.exec(s.slice(i))[0];
        toks.push({ t: 'num', v: num });
        i += num.length;
        continue;
      }
      if (/[A-Za-z]/.test(c)) {
        toks.push({ t: 'var', v: c });
        i++;
        continue;
      }
      toks.push({ t: 'char', v: c });
      i++;
    }
    return toks;
  }

  function Parser(toks) {
    this.toks = toks;
    this.pos = 0;
  }

  Parser.prototype.peek = function (ahead) {
    return this.toks[this.pos + (ahead || 0)];
  };
  Parser.prototype.next = function () {
    return this.toks[this.pos++];
  };
  Parser.prototype.skipSpaces = function () {
    while (this.peek() && this.peek().t === 'space') this.pos++;
  };

  Parser.prototype.parseList = function (stopAtEnd) {
    var out = [];
    while (this.pos < this.toks.length) {
      var tk = this.peek();
      if (!tk) break;
      if (tk.t === '}') { this.pos++; break; }
      if (stopAtEnd && tk.t === 'cmd' && (tk.v === 'end' || tk.v === 'right')) break;
      if (tk.t === 'space') { this.pos++; continue; }
      if (tk.t === '&') { this.pos++; out.push({ type: 'sym', text: '&', kind: 'mo' }); continue; }
      if (tk.t === 'cmd' && tk.v === '\\') { this.pos++; out.push({ type: 'newline' }); continue; }
      var node = this.parseAtom();
      if (node) out.push(node);
    }
    return out;
  };

  Parser.prototype.parseGroup = function () {
    this.skipSpaces();
    var tk = this.peek();
    if (tk && tk.t === '{') {
      this.pos++;
      return this.parseList(false);
    }
    // 取单个元素作为上下标内容时不能再吞掉后续的 ^/_，否则 \int_0^1 会把 ^1 挂到 0 上
    var atom = this.parseAtom(true);
    return atom ? [atom] : [];
  };

  Parser.prototype.parseAtom = function (noScripts) {
    this.skipSpaces();
    var tk = this.next();
    if (!tk) return null;
    var node = null;
    if (tk.t === '{') {
      node = { type: 'group', items: this.parseList(false) };
    } else if (tk.t === 'num') {
      node = { type: 'sym', text: tk.v, kind: 'mn' };
    } else if (tk.t === 'var') {
      node = { type: 'sym', text: tk.v, kind: 'mi' };
    } else if (tk.t === 'char') {
      if (tk.v === '^' || tk.v === '_') return null;
      node = { type: 'sym', text: tk.v, kind: /[A-Za-z]/.test(tk.v) ? 'mi' : (/[0-9]/.test(tk.v) ? 'mn' : 'mo') };
    } else if (tk.t === 'cmd') {
      node = this.parseCommand(tk.v);
    }
    if (!node) return null;
    if (noScripts) return node;
    return this.parseScripts(node);
  };

  Parser.prototype.parseScripts = function (base) {
    var sup = null;
    var sub = null;
    for (;;) {
      this.skipSpaces();
      var tk = this.peek();
      if (!tk) break;
      if (tk.t === '^') {
        this.pos++;
        var s = this.parseGroup();
        sup = s;
        continue;
      }
      if (tk.t === '_') {
        this.pos++;
        var b = this.parseGroup();
        sub = b;
        continue;
      }
      break;
    }
    if (!sup && !sub) return base;
    return { type: 'scripts', base: base, sup: sup, sub: sub };
  };

  Parser.prototype.parseCommand = function (name) {
    if (GREEK[name]) return { type: 'sym', text: GREEK[name], kind: 'mi' };
    if (SYMBOLS[name] !== undefined && !FUNC_NAMES[name]) {
      var large = !!LARGE_OPS[name];
      return { type: 'sym', text: SYMBOLS[name], kind: 'mo', largeOp: large };
    }
    if (FUNC_NAMES[name]) {
      return { type: 'func', text: FUNC_NAMES[name], largeOp: !!LARGE_OPS[name] };
    }
    if (SPACES[name] !== undefined) {
      return { type: 'space', width: SPACES[name] };
    }
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      var num = this.parseGroup();
      var den = this.parseGroup();
      return { type: 'frac', num: num, den: den };
    }
    if (name === 'sqrt') {
      var index = null;
      this.skipSpaces();
      if (this.peek() && this.peek().t === 'char' && this.peek().v === '[') {
        this.pos++;
        var idx = [];
        while (this.pos < this.toks.length) {
          var t2 = this.peek();
          if (t2 && t2.t === 'char' && t2.v === ']') { this.pos++; break; }
          var a = this.parseAtom();
          if (a) idx.push(a);
        }
        index = idx;
      }
      var body = this.parseGroup();
      return { type: 'sqrt', body: body, index: index };
    }
    if (name === 'text' || name === 'mathrm' || name === 'mathbf' || name === 'mathit' || name === 'operatorname') {
      return { type: 'text', variant: name, text: this.readRawText() };
    }
    if (name === 'overline' || name === 'underline' || name === 'hat' || name === 'bar' || name === 'vec' || name === 'tilde') {
      var inner = this.parseGroup();
      return { type: 'accent', accent: name, body: inner };
    }
    if (name === 'left' || name === 'right') {
      this.skipSpaces();
      var d = this.next();
      var sym = '';
      if (d) {
        if (d.t === 'char') sym = d.v === '.' ? '' : d.v;
        else if (d.t === 'cmd' && SYMBOLS[d.v] !== undefined) sym = SYMBOLS[d.v];
      }
      return { type: 'delim', text: sym };
    }
    if (name === 'begin') {
      var env = this.readRawText();
      return this.parseEnvironment(env);
    }
    if (name === 'end') {
      this.readRawText();
      return null;
    }
    if (name === 'displaystyle' || name === 'textstyle' || name === 'limits' || name === 'nolimits') return null;
    return { type: 'text', variant: 'text', text: '\\' + name };
  };

  Parser.prototype.readRawText = function () {
    this.skipSpaces();
    if (!this.peek() || this.peek().t !== '{') {
      var a = this.parseAtom();
      return a && a.text ? a.text : '';
    }
    this.pos++;
    var buf = '';
    for (;;) {
      var tk = this.next();
      if (!tk || tk.t === '}') break;
      if (tk.t === 'space') buf += ' ';
      else if (tk.t === 'cmd') buf += '\\' + tk.v;
      else if (tk.v !== undefined) buf += tk.v;
      else if (tk.t === '&') buf += '&';
      else buf += tk.t;
    }
    return buf;
  };

  Parser.prototype.parseEnvironment = function (env) {
    var rows = [];
    var row = [];
    for (;;) {
      var items = this.parseList(true);
      row.push(items);
      var tk = this.peek();
      if (!tk) break;
      if (tk.t === 'cmd' && (tk.v === '\\' || tk.v === 'cr')) {
        this.pos++;
        rows.push(row);
        row = [];
        continue;
      }
      if (tk.t === 'cmd' && tk.v === 'end') {
        this.pos++;
        this.readRawText();
        break;
      }
      if (tk.t === 'cmd' && tk.v === 'right') break;
      if (tk.t === '&') {
        this.pos++;
        continue;
      }
      this.pos++;
    }
    if (row.length) rows.push(row);
    return { type: 'table', env: env, rows: rows };
  };

  function mlOfList(items, ctx) {
    if (!items || !items.length) return '';
    return items.map(function (n) { return nodeToML(n, ctx); }).join('');
  }

  function wrap(items) {
    if (!items || !items.length) return '<mrow></mrow>';
    if (items.length === 1) return nodeToML(items[0], {});
    return '<mrow>' + mlOfList(items, {}) + '</mrow>';
  }

  function nodeToML(node, ctx) {
    if (!node) return '';
    switch (node.type) {
      case 'sym': {
        var kind = node.kind || 'mo';
        return '<' + kind + '>' + esc(node.text) + '</' + kind + '>';
      }
      case 'func': {
        var tag = node.largeOp ? 'munder' : 'mi';
        var base = '<mi>' + esc(node.text) + '</mi>';
        if (node.largeOp) {
          var s = node.scripts;
          return '<mrow>' + base + '</mrow>';
        }
        return base;
      }
      case 'group':
        return '<mrow>' + mlOfList(node.items, ctx) + '</mrow>';
      case 'frac':
        return '<mfrac>' + wrap(node.num) + wrap(node.den) + '</mfrac>';
      case 'sqrt':
        if (node.index && node.index.length) return '<mroot>' + wrap(node.body) + wrap(node.index) + '</mroot>';
        return '<msqrt>' + wrap(node.body) + '</msqrt>';
      case 'scripts': {
        var b = node.base;
        var large = b && (b.largeOp || (b.type === 'func' && b.largeOp));
        var container = function (items) { return items; };
        if (node.sup && node.sub) {
          if (large) return '<munderover>' + wrap([b]) + wrap(node.sub) + wrap(node.sup) + '</munderover>';
          return '<msubsup>' + wrap([b]) + wrap(node.sub) + wrap(node.sup) + '</msubsup>';
        }
        if (node.sub) {
          if (large) return '<munder>' + wrap([b]) + wrap(node.sub) + '</munder>';
          return '<msub>' + wrap([b]) + wrap(node.sub) + '</msub>';
        }
        if (node.sup) {
          if (large) return '<mover>' + wrap([b]) + wrap(node.sup) + '</mover>';
          return '<msup>' + wrap([b]) + wrap(node.sup) + '</msup>';
        }
        return wrap([b]);
      }
      case 'text':
        if (node.variant === 'mathbf') return '<mstyle mathvariant="bold"><mtext>' + esc(node.text) + '</mtext></mstyle>';
        if (node.variant === 'mathrm' || node.variant === 'operatorname') return '<mtext mathvariant="normal">' + esc(node.text) + '</mtext>';
        return '<mtext>' + esc(node.text) + '</mtext>';
      case 'accent': {
        var accMap = { overline: '¯', underline: '＿', hat: '^', bar: '¯', vec: '→', tilde: '~' };
        if (node.accent === 'underline') return '<munder><mrow>' + wrap(node.body) + '</mrow><mo>＿</mo></munder>';
        return '<mover><mrow>' + wrap(node.body) + '</mrow><mo>' + esc(accMap[node.accent] || '') + '</mo></mover>';
      }
      case 'delim':
        return node.text ? '<mo>' + esc(node.text) + '</mo>' : '<mo></mo>';
      case 'space':
        return '<mspace width="' + node.width + '"></mspace>';
      case 'newline':
        return '<mspace linebreak="newline"></mspace>';
      case 'table': {
        var env = node.env || 'matrix';
        var cell = function (items) { return '<mtd>' + (items.length ? mlOfList(items, ctx) : '') + '</mtd>'; };
        var rows = (node.rows || []).map(function (r) {
          return '<mtr>' + r.map(cell).join('') + '</mtr>';
        }).join('');
        var left = '';
        var right = '';
        if (env === 'pmatrix') { left = '('; right = ')'; }
        else if (env === 'bmatrix') { left = '['; right = ']'; }
        else if (env === 'vmatrix') { left = '|'; right = '|'; }
        else if (env === 'cases') { left = '{'; right = ''; }
        var table = '<mtable>' + rows + '</mtable>';
        if (!left && !right) return table;
        return '<mrow>' + (left ? '<mo>' + left + '</mo>' : '') + table + (right ? '<mo>' + right + '</mo>' : '') + '</mrow>';
      }
      default:
        return '';
    }
  }

  /** 把一段 LaTeX 源码转成 MathML。display=true 生成块级公式。 */
  function convert(tex, display) {
    var source = String(tex == null ? '' : tex).trim();
    if (!source) return '';
    try {
      var parser = new Parser(tokenize(source));
      var items = parser.parseList(false);
      var inner = mlOfList(items, {});
      return '<math xmlns="http://www.w3.org/1998/Math/MathML" display="' + (display ? 'block' : 'inline') + '">' +
        (items.length === 1 ? nodeToML(items[0], {}) : '<mrow>' + inner + '</mrow>') + '</math>';
    } catch (e) {
      return '<code class="latex-error" title="' + esc(e.message) + '">' + esc(source) + '</code>';
    }
  }

  var api = { convert: convert, hasMath: function (s) { return /\$|\\\(|\\\[/.test(String(s || '')); } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.OJLatex = api;
})(typeof window !== 'undefined' ? window : globalThis);