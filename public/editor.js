/* ============================================================
   OJEditor — 轻量自研代码编辑器内核
   - 语法高亮（VS Code 主题变量）
   - 自建补全（关键字 / 内置函数 / 代码内标识符，附精简提示）
   - 括号自动补全 / 智能缩进 / Tab 缩进
   - 代码格式化：KR / Allman
   ============================================================ */
(function () {
  'use strict';

  const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };

  /* ---------------- 语言数据 ---------------- */

  const C_KEYWORDS = [
    'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double', 'else',
    'enum', 'extern', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long', 'register',
    'restrict', 'return', 'short', 'signed', 'sizeof', 'static', 'struct', 'switch',
    'typedef', 'union', 'unsigned', 'void', 'volatile', 'while',
    '_Bool', '_Complex', '_Atomic', '_Static_assert', '_Thread_local', '_Alignas', '_Alignof',
    'bool', 'true', 'false', 'nullptr', 'constexpr', 'static_assert', 'thread_local',
    'alignas', 'alignof', 'typeof', 'typeof_unqual'
  ];

  const CPP_EXTRA = [
    'and', 'and_eq', 'asm', 'bitand', 'bitor', 'catch', 'class', 'compl', 'concept',
    'const_cast', 'consteval', 'constinit', 'co_await', 'co_return', 'co_yield', 'decltype',
    'delete', 'dynamic_cast', 'explicit', 'export', 'friend', 'mutable', 'namespace', 'new',
    'noexcept', 'not', 'not_eq', 'operator', 'or', 'or_eq', 'override', 'private', 'protected',
    'public', 'reinterpret_cast', 'requires', 'static_cast', 'template', 'this', 'throw',
    'try', 'typeid', 'typename', 'using', 'virtual', 'wchar_t', 'xor', 'xor_eq', 'final',
    'import', 'module', 'char8_t', 'char16_t', 'char32_t'
  ];

  const CPP_TYPES = [
    'string', 'vector', 'map', 'set', 'unordered_map', 'unordered_set', 'multimap', 'multiset',
    'pair', 'tuple', 'queue', 'priority_queue', 'stack', 'deque', 'bitset', 'array',
    'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint32_t', 'uint64_t'
  ];

  const PY_KEYWORDS = [
    'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
    'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global',
    'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
    'try', 'while', 'with', 'yield', 'match', 'case'
  ];

  const JAVA_KEYWORDS = [
    'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const',
    'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float',
    'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long',
    'native', 'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static',
    'strictfp', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try',
    'void', 'volatile', 'while', 'true', 'false', 'null', 'var', 'record', 'sealed', 'permits', 'yield'
  ];

  const JAVA_TYPES = [
    'String', 'Integer', 'Long', 'Double', 'Float', 'Boolean', 'Character', 'Byte', 'Short',
    'Object', 'List', 'ArrayList', 'LinkedList', 'Map', 'HashMap', 'TreeMap', 'Set', 'HashSet',
    'TreeSet', 'Queue', 'Deque', 'ArrayDeque', 'PriorityQueue', 'Scanner', 'StringBuilder',
    'StringBuffer', 'Arrays', 'Collections', 'Math', 'System', 'Stack', 'BigInteger', 'BigDecimal',
    'Comparator', 'Iterator', 'BufferedReader', 'InputStreamReader', 'StringTokenizer'
  ];

  const C_TYPES = new Set([
    'char', 'double', 'float', 'int', 'long', 'short', 'signed', 'unsigned', 'void', 'bool',
    'size_t', '_Bool', 'wchar_t', 'FILE'
  ]);
  const C_CTL = new Set([
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'return', 'break',
    'continue', 'goto', 'sizeof'
  ]);
  const PY_CTL = new Set([
    'if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'return', 'pass', 'try',
    'except', 'finally', 'raise', 'with', 'as', 'yield', 'match', 'case', 'lambda'
  ]);
  const PY_TYPES = new Set(['True', 'False', 'None']);
  const JAVA_CTL = new Set([
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'return', 'break',
    'continue', 'throw', 'try', 'catch', 'finally', 'synchronized', 'assert'
  ]);
  const JAVA_TYPE_SET = new Set(JAVA_TYPES);
  const CPP_TYPE_SET = new Set([...C_TYPES, ...CPP_TYPES, 'auto']);

  const C_FUNCS = [
    ['printf', '格式化输出到标准输出'], ['scanf', '从标准输入读取格式化数据'],
    ['puts', '输出字符串并换行'], ['putchar', '输出单个字符'], ['getchar', '读取单个字符'],
    ['fgets', '读取一行字符串'], ['strlen', '字符串长度'], ['strcmp', '比较字符串'],
    ['strncmp', '比较前 n 个字符'], ['strcpy', '复制字符串'], ['strcat', '拼接字符串'],
    ['memset', '填充内存块'], ['memcpy', '复制内存块'], ['malloc', '申请堆内存'],
    ['calloc', '申请并清零堆内存'], ['realloc', '调整堆内存大小'], ['free', '释放堆内存'],
    ['qsort', '标准库快速排序'], ['bsearch', '二分查找'], ['abs', '整数绝对值'],
    ['fabs', '浮点绝对值'], ['sqrt', '平方根'], ['pow', '幂运算'], ['floor', '向下取整'],
    ['ceil', '向上取整'], ['fmod', '浮点取余'], ['sprintf', '格式化到字符串'],
    ['sscanf', '从字符串格式化读取'], ['atoi', '字符串转整数'], ['atof', '字符串转浮点'],
    ['toupper', '转大写'], ['tolower', '转小写'], ['isalpha', '是否字母'],
    ['isdigit', '是否数字'], ['exit', '退出程序']
  ];

  const CPP_STL = [
    ['cin', '标准输入流'], ['cout', '标准输出流'], ['cerr', '标准错误流'], ['endl', '换行并刷新输出'],
    ['vector', '动态数组容器'], ['map', '有序映射'], ['unordered_map', '哈希映射'],
    ['set', '有序集合'], ['unordered_set', '哈希集合'], ['multiset', '可重集合'],
    ['queue', '队列容器'], ['priority_queue', '优先队列'], ['stack', '栈容器'],
    ['deque', '双端队列'], ['pair', '二元组'], ['tuple', '多元组'], ['string', '字符串类型'],
    ['sort', '排序区间'], ['stable_sort', '稳定排序'], ['reverse', '反转区间'],
    ['lower_bound', '第一个不小于 x 的位置'], ['upper_bound', '第一个大于 x 的位置'],
    ['binary_search', '二分查找是否存在'], ['unique', '去除相邻重复元素'],
    ['max_element', '区间最大值位置'], ['min_element', '区间最小值位置'],
    ['accumulate', '区间求和'], ['push_back', '容器尾部追加'], ['pop_back', '删除尾部元素'],
    ['emplace_back', '原地构造并追加'], ['insert', '插入元素'], ['erase', '删除元素'],
    ['find', '查找元素'], ['count', '统计元素次数'], ['size', '元素个数'], ['empty', '是否为空'],
    ['begin', '起始迭代器'], ['end', '结束迭代器'], ['front', '首元素'], ['back', '末元素'],
    ['first', 'pair 的第一个元素'], ['second', 'pair 的第二个元素'], ['make_pair', '构造 pair'],
    ['to_string', '转换为字符串'], ['stoi', '字符串转 int'], ['stoll', '字符串转 long long'],
    ['max', '较大值'], ['min', '较小值'], ['swap', '交换两个值'], ['__gcd', '最大公约数'],
    ['gcd', '最大公约数（C++17）'], ['lcm', '最小公倍数（C++17）'],
    ['ios', '输入输出流命名空间成员'], ['sync_with_stdio', '关闭同步以加速 IO'],
    ['tie', '解除输入流绑定']
  ];

  const PY_BUILTINS = [
    ['print', '输出到标准输出'], ['input', '读取一行输入'], ['len', '长度'],
    ['range', '生成整数序列'], ['int', '转为整数'], ['float', '转为浮点数'],
    ['str', '转为字符串'], ['bool', '转为布尔值'], ['list', '构造列表'],
    ['dict', '构造字典'], ['set', '构造集合'], ['tuple', '构造元组'],
    ['sorted', '排序并返回新列表'], ['reversed', '逆序迭代'], ['enumerate', '带下标枚举'],
    ['zip', '并行迭代'], ['map', '映射'], ['filter', '过滤'], ['sum', '求和'],
    ['max', '最大值'], ['min', '最小值'], ['abs', '绝对值'], ['pow', '幂运算'],
    ['round', '四舍五入'], ['divmod', '商与余数'], ['all', '是否全为真'],
    ['any', '是否存在真值'], ['chr', '码点转字符'], ['ord', '字符转码点'],
    ['open', '打开文件'], ['isinstance', '类型判断'], ['type', '对象类型'],
    ['repr', '可打印表示'], ['format', '格式化'], ['bin', '二进制字符串'],
    ['hex', '十六进制字符串'], ['oct', '八进制字符串'], ['iter', '获取迭代器'],
    ['next', '取下一个元素'], ['id', '对象标识'], ['hash', '哈希值'],
    ['collections', 'collections 标准库'], ['heapq', 'heapq 堆库'],
    ['itertools', 'itertools 迭代工具'], ['math', '数学库'], ['sys', '系统库'],
    ['bisect', '二分库'], ['deque', '双端队列（collections）'],
    ['Counter', '计数器（collections）'], ['defaultdict', '带默认值的字典（collections）'],
    ['heappush', '堆插入（heapq）'], ['heappop', '堆弹出（heapq）'],
    ['permutations', '排列（itertools）'], ['combinations', '组合（itertools）'],
    ['setrecursionlimit', '调整递归深度（sys）']
  ];

  const JAVA_COMPLETE = [
    ['Scanner', '控制台输入扫描器'], ['System', '系统类'], ['Math', '数学工具类'],
    ['Arrays', '数组工具类'], ['Collections', '集合工具类'], ['String', '字符串类'],
    ['StringBuilder', '可变字符串'], ['ArrayList', '动态数组'], ['LinkedList', '链表'],
    ['HashMap', '哈希映射'], ['TreeMap', '有序映射'], ['HashSet', '哈希集合'],
    ['TreeSet', '有序集合'], ['ArrayDeque', '双端队列'], ['PriorityQueue', '优先队列'],
    ['BufferedReader', '缓冲读取器'], ['InputStreamReader', '输入流读取器'],
    ['StringTokenizer', '字符串分词器'], ['Integer', 'int 包装类'], ['Long', 'long 包装类'],
    ['Double', 'double 包装类'], ['BigInteger', '大整数'], ['BigDecimal', '高精度小数'],
    ['nextInt', '读取一个 int'], ['nextLong', '读取一个 long'], ['nextDouble', '读取一个 double'],
    ['nextLine', '读取一行'], ['next', '读取一个单词'], ['hasNext', '是否还有输入'],
    ['println', '输出并换行'], ['print', '输出'], ['printf', '格式化输出'],
    ['push', '入栈 / 尾部添加'], ['pop', '出栈 / 弹出'], ['peek', '查看队首 / 栈顶'],
    ['poll', '弹出队首'], ['offer', '入队'], ['add', '添加元素'], ['get', '获取元素'],
    ['set', '设置元素'], ['remove', '删除元素'], ['containsKey', '是否包含键'],
    ['contains', '是否包含元素'], ['put', '写入键值对'], ['size', '元素个数'],
    ['isEmpty', '是否为空'], ['sort', '排序'], ['asList', '数组转列表'],
    ['toString', '转为字符串'], ['parseInt', '字符串转 int'], ['parseLong', '字符串转 long'],
    ['valueOf', '转换为包装类 / 字符串'], ['abs', '绝对值'], ['max', '最大值'], ['min', '最小值'],
    ['sqrt', '平方根'], ['pow', '幂运算'], ['gcd', '最大公约数（Java 9+）'],
    ['append', '追加内容'], ['charAt', '取指定位置字符'], ['length', '长度'],
    ['substring', '截取子串'], ['indexOf', '查找子串位置'], ['split', '按分隔符切分'],
    ['trim', '去除首尾空白'], ['equals', '字符串比较'], ['compareTo', '字典序比较'],
    ['reverse', '反转内容']
  ];

  const HINTS = {
    for: '循环语句', while: '当型循环', do: 'do-while 循环', if: '条件判断', else: '否则分支',
    switch: '多分支选择', case: '分支标签', default: '默认分支', break: '跳出循环 / switch',
    continue: '进入下一次循环', return: '从函数返回', goto: '跳转标签', sizeof: '对象大小',
    int: '32 位整数', long: '长整型', short: '短整型', char: '字符类型', float: '单精度浮点',
    double: '双精度浮点', void: '无返回值 / 空类型', bool: '布尔类型', unsigned: '无符号修饰',
    signed: '有符号修饰', const: '只读修饰符', static: '静态存储 / 文件作用域',
    struct: '结构体', class: '类', enum: '枚举', typedef: '类型别名', namespace: '命名空间',
    using: '引入名称 / 类型别名', template: '模板声明', typename: '模板类型参数',
    public: '公有访问', private: '私有访问', protected: '受保护访问', virtual: '虚函数',
    override: '重写标记', new: '创建对象 / 分配内存', delete: '释放对象', this: '当前对象',
    nullptr: '空指针常量', NULL: '空指针宏', true: '布尔真', false: '布尔假',
    auto: '自动类型推导 / 存储类', constexpr: '编译期常量', explicit: '禁止隐式转换',
    friend: '友元声明', mutable: '可修改成员', noexcept: '不抛异常',
    def: '定义函数', import: '导入模块', from: '从模块导入', as: '设置别名',
    lambda: '匿名函数', yield: '生成器产出', global: '声明全局变量', nonlocal: '声明外层变量',
    try: '异常处理开始', except: '捕获异常', finally: '收尾执行', raise: '抛出异常',
    with: '上下文管理器', pass: '空语句占位', assert: '断言', del: '删除名称',
    None: '空值', True: '布尔真', False: '布尔假', match: '模式匹配', case: '模式分支',
    async: '异步定义', await: '等待异步操作', in: '成员测试', is: '身份比较',
    not: '逻辑非', and: '逻辑与', or: '逻辑或',
    abstract: '抽象声明', extends: '继承父类', implements: '实现接口', interface: '接口',
    instanceof: '类型判断', package: '包声明', super: '父类引用', throws: '声明抛出异常',
    throw: '抛出异常', synchronized: '同步锁', transient: '不参与序列化', volatile: '内存可见性'
  };

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function alt(words) {
    return words.slice().sort((a, b) => b.length - a.length).map((w) => w.replace(/[$]/g, '\\$&')).join('|');
  }

  const C_ALL_KEYWORDS = Array.from(new Set([...C_KEYWORDS, ...CPP_EXTRA, ...CPP_TYPES, 'cin', 'cout', 'cerr', 'endl']));
  const KW_RE_C = alt(C_ALL_KEYWORDS);

  const REGEX_CACHE = {};

  function getHighlightSpec(lang) {
    if (REGEX_CACHE[lang]) return REGEX_CACHE[lang];
    let spec;
    if (lang === 'c' || lang === 'cpp' || lang === 'java') {
      const kwAlt = lang === 'java' ? alt([...JAVA_KEYWORDS, ...JAVA_TYPES]) : KW_RE_C;
      const parts = [
        { re: '(^[ \\t]*#[^\\n]*)', cls: 'pp' },
        { re: '(\\/\\/[^\\n]*)', cls: 'com' },
        { re: '(\\/\\*[\\s\\S]*?\\*\\/)', cls: 'com' },
        { re: '("(?:\\\\.|[^"\\\\\\n])*")', cls: 'str' },
        { re: "('(?:\\\\.|[^'\\\\\\n])*')", cls: 'str' },
        { re: '(\\b(?:0[xX][0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[fFlLuU]*)\\b)', cls: 'num' },
        { re: '(\\b(?:' + kwAlt + ')\\b)', cls: 'kw' },
        { re: '(@[A-Za-z_][\\w]*)', cls: 'ann' },
        { re: '(\\b[A-Za-z_$][\\w$]*(?=\\s*\\())', cls: 'fn' }
      ];
      spec = {
        re: new RegExp(parts.map((x) => x.re).join('|'), 'gm'),
        classes: parts.map((x) => x.cls),
        typeSet: lang === 'java' ? JAVA_TYPE_SET : CPP_TYPE_SET,
        ctlSet: lang === 'java' ? JAVA_CTL : C_CTL
      };
    } else if (lang === 'python') {
      const parts = [
        { re: '(#[^\\n]*)', cls: 'com' },
        { re: '([rRbBuUfF]{0,2}"""[\s\S]*?"""|[rRbBuUfF]{0,2}\'\'\'[\s\S]*?\'\'\')', cls: 'str' },
        { re: '([rRbBuUfF]{0,2}"(?:\\\\.|[^"\\\\\\n])*"|[rRbBuUfF]{0,2}\'(?:\\\\.|[^\'\\\\\\n])*\')', cls: 'str' },
        { re: '(\\b(?:0[xX][0-9a-fA-F]+|0[bB][01]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[jJ]?)\\b)', cls: 'num' },
        { re: '(\\b(?:' + alt(PY_KEYWORDS) + ')\\b)', cls: 'kw' },
        { re: '(@[A-Za-z_][\\w.]*)', cls: 'ann' },
        { re: '(\\b[A-Za-z_]\\w*(?=\\s*\\())', cls: 'fn' }
      ];
      spec = {
        re: new RegExp(parts.map((x) => x.re).join('|'), 'gm'),
        classes: parts.map((x) => x.cls),
        typeSet: PY_TYPES,
        ctlSet: PY_CTL
      };
    } else {
      spec = { re: null, classes: [] };
    }
    REGEX_CACHE[lang] = spec;
    return spec;
  }

  function highlight(code, lang) {
    const spec = getHighlightSpec(lang);
    if (!spec.re) return esc(code);
    let out = '';
    let last = 0;
    let m;
    spec.re.lastIndex = 0;
    let guard = 0;
    while ((m = spec.re.exec(code)) && guard < 200000) {
      guard++;
      out += esc(code.slice(last, m.index));
      let cls = null;
      for (let g = 1; g <= spec.classes.length; g++) {
        if (m[g] !== undefined) {
          cls = spec.classes[g - 1];
          if (cls === 'kw') {
            const token = m[g];
            if (spec.typeSet.has(token)) cls = 'type';
            else if (spec.ctlSet.has(token)) cls = 'ctl';
            else cls = 'kw';
          }
          break;
        }
      }
      out += '<span class="tok-' + cls + '">' + esc(m[0]) + '</span>';
      last = m.index + m[0].length;
      if (m[0].length === 0) spec.re.lastIndex++;
    }
    out += esc(code.slice(last));
    return out;
  }

  /* ---------------- 补全数据库 ---------------- */

  const COMP_CACHE = {};
  function completionBase(lang) {
    if (COMP_CACHE[lang]) return COMP_CACHE[lang];
    const items = [];
    const seen = new Set();
    function add(label, hint, kind) {
      if (!label || seen.has(label)) return;
      seen.add(label);
      items.push({ label, hint: hint || '标识符', kind });
    }
    if (lang === 'c') {
      for (const w of C_KEYWORDS) add(w, HINTS[w] || '关键字', 'kw');
      for (const [n, h] of C_FUNCS) add(n, h, 'fn');
      add('main', '程序入口函数', 'fn');
    } else if (lang === 'cpp') {
      for (const w of C_ALL_KEYWORDS) add(w, HINTS[w] || '关键字 / 类型', 'kw');
      for (const [n, h] of C_FUNCS) add(n, h, 'fn');
      for (const [n, h] of CPP_STL) add(n, h, 'fn');
      add('main', '程序入口函数', 'fn');
    } else if (lang === 'python') {
      for (const w of PY_KEYWORDS) add(w, HINTS[w] || '关键字', 'kw');
      for (const [n, h] of PY_BUILTINS) add(n, h, 'fn');
      add('self', '实例自身引用', 'var');
    } else if (lang === 'java') {
      for (const w of JAVA_KEYWORDS) add(w, HINTS[w] || '关键字', 'kw');
      for (const [n, h] of JAVA_COMPLETE) add(n, h, 'fn');
      add('main', '程序入口方法', 'fn');
    }
    COMP_CACHE[lang] = items;
    return items;
  }

/* ---------------- 代码内标识符索引 ---------------- */
  /* 目的：把用户在代码里声明的名字（基础变量、静态数组、动态数组、指针、结构体 / 类、函数、形参）
     真正识别出来，供补全优先使用，而不是把它们当作普通单词排到关键字后面。 */

  const DECL_TYPES = new Set([
    'int', 'char', 'short', 'long', 'float', 'double', 'void', 'bool', 'unsigned', 'signed',
    'auto', 'size_t', 'ssize_t', 'wchar_t', 'FILE', 'string', 'wstring', 'var',
    'byte', 'boolean', 'Object', 'Integer', 'Long', 'Short', 'Double', 'Float',
    'Character', 'String', 'StringBuilder', 'StringBuffer', 'BigInteger', 'BigDecimal',
    'List', 'ArrayList', 'LinkedList', 'Map', 'HashMap', 'TreeMap', 'Set', 'HashSet',
    'TreeSet', 'Queue', 'Deque', 'ArrayDeque', 'PriorityQueue', 'Stack', 'Scanner',
    'Comparator', 'Iterator', 'BufferedReader', 'InputStreamReader', 'StringTokenizer',
    'vector', 'map', 'set', 'unordered_map', 'unordered_set', 'multimap', 'multiset',
    'pair', 'tuple', 'priority_queue', 'deque', 'bitset', 'array',
    'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t'
  ]);

  const DECL_QUALIFIERS = new Set([
    'const', 'constexpr', 'consteval', 'constinit', 'volatile', 'register', 'mutable',
    'extern', 'inline', 'virtual', 'override', 'final', 'explicit', 'friend', 'public',
    'private', 'protected', 'abstract', 'synchronized', 'native', 'transient', 'strictfp',
    'static', 'typename', 'unsigned', 'signed', 'long', 'short'
  ]);

  const NOT_NAMES = new Set([
    ...C_ALL_KEYWORDS, ...JAVA_KEYWORDS, ...PY_KEYWORDS, ...CPP_TYPES, ...JAVA_TYPES,
    'NULL', 'nullptr', 'main', 'self', 'this', 'super', 'std', 'ios', 'sync_with_stdio'
  ]);

  const KIND_PRIO = { var: 1, array: 1, field: 1, param: 1, fn: 2, func: 2, type: 2, class: 2, ref: 3 };
  const BASE_PRIO = { fn: 4, type: 5, var: 4, kw: 6 };

  function matchPair(toks, i, to, open, close) {
    let depth = 0;
    for (let j = i; j < to; j++) {
      const v = toks[j].v;
      if (v === open) depth++;
      else if (v === close) {
        depth--;
        if (!depth) return j;
      }
    }
    return -1;
  }

  function tokenizeCFamily(code) {
    const out = [];
    const n = code.length;
    let i = 0;
    while (i < n) {
      const c = code[i];
      if (c === '/' && code[i + 1] === '/') {
        const e = code.indexOf('\n', i);
        i = e < 0 ? n : e;
        continue;
      }
      if (c === '/' && code[i + 1] === '*') {
        const e = code.indexOf('*/', i + 2);
        i = e < 0 ? n : e + 2;
        continue;
      }
      if (c === '"' || c === "'") {
        const q = c;
        i++;
        while (i < n) {
          if (code[i] === '\\') { i += 2; continue; }
          if (code[i] === q) { i++; break; }
          i++;
        }
        continue;
      }
      if (c === '#') {
        const e = code.indexOf('\n', i);
        const line = code.slice(i, e < 0 ? n : e);
        const m = /^#\s*define\s+([A-Za-z_]\w*)/.exec(line);
        if (m && m[1].length > 1) out.push({ v: m[1], t: 'macro' });
        i = e < 0 ? n : e + 1;
        continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        const s = i;
        while (i < n && /[A-Za-z0-9_$]/.test(code[i])) i++;
        out.push({ v: code.slice(s, i), t: 'id' });
        continue;
      }
      if (/[0-9]/.test(c)) {
        const s = i;
        while (i < n && /[0-9A-Za-z_.]/.test(code[i])) i++;
        out.push({ v: code.slice(s, i), t: 'num' });
        continue;
      }
      if (/\s/.test(c)) { i++; continue; }
      const two = code.substr(i, 2);
      if (['->', '::', '==', '!=', '&&', '||', '<=', '>=', '++', '--', '<<'].includes(two)) {
        out.push({ v: two, t: 'p' });
        i += 2;
        continue;
      }
      out.push({ v: c, t: 'p' });
      i++;
    }
    return out;
  }

  function stripPythonNoise(code) {
    let out = '';
    let i = 0;
    const n = code.length;
    while (i < n) {
      const c = code[i];
      if (c === '#') {
        const e = code.indexOf('\n', i);
        i = e < 0 ? n : e;
        continue;
      }
      if (c === '"' || c === "'") {
        const triple = code.substr(i, 3);
        if (triple === '"""' || triple === "'''") {
          const e = code.indexOf(triple, i + 3);
          i = e < 0 ? n : e + 3;
          continue;
        }
        i++;
        while (i < n) {
          if (code[i] === '\\') { i += 2; continue; }
          if (code[i] === c) { i++; break; }
          i++;
        }
        continue;
      }
      out += c;
      i++;
    }
    return out;
  }

  function addItem(index, label, hint, kind) {
    if (!label || NOT_NAMES.has(label)) return null;
    const exist = index.byLabel.get(label);
    if (exist) {
      if (exist.kind === 'ref' && kind !== 'ref') {
        exist.kind = kind;
        exist.hint = hint;
      }
      return exist;
    }
    const item = { label, hint: hint || '标识符', kind: kind || 'var' };
    index.byLabel.set(label, item);
    index.items.push(item);
    return item;
  }

  function setVarType(index, label, type) {
    if (!label || !type) return;
    if (!index.varType.has(label)) index.varType.set(label, type);
  }

  function joinType(parts) {
    return parts.join(' ').replace(/\s*([*&<>,:])\s*/g, '$1').replace(/\s+/g, ' ').trim();
  }

  /* C / C++ / Java 的声明扫描 */
  function collectCFamilyIndex(toks, lang, index) {
    const localTypes = new Set();
    const structs = index.structs;

    function isTypeTok(tk) {
      if (tk.t !== 'id') return false;
      return DECL_TYPES.has(tk.v) || localTypes.has(tk.v);
    }

    function recordMember(typeName, item) {
      if (!typeName || !item) return;
      let list = structs.get(typeName);
      if (!list) { list = []; structs.set(typeName, list); }
      if (list.some((m) => m.label === item.label)) return;
      list.push(item);
    }

    function scanDecls(from, to, sink, ownerType) {
      let i = from;
      while (i < to) {
        const tk = toks[i];

        if (tk.t === 'id' && (tk.v === 'struct' || tk.v === 'class' || tk.v === 'union' || tk.v === 'enum')) {
          let j = i + 1;
          let name = '';
          if (j < to && toks[j].t === 'id' && !DECL_QUALIFIERS.has(toks[j].v) && !NOT_NAMES.has(toks[j].v)) {
            name = toks[j].v;
            j++;
          }
          while (j < to && toks[j].v !== '{' && toks[j].v !== ';') j++;
          if (j < to && toks[j].v === '{') {
            const close = matchPair(toks, j, to, '{', '}');
            if (close > 0) {
              if (name && tk.v !== 'enum') {
                localTypes.add(name);
                if (!structs.has(name)) structs.set(name, []);
                addItem(index, name, '结构体 / 类 · 同文件定义', 'type');
                scanDecls(j + 1, close, (item) => recordMember(name, item), name);
              }
              i = close + 1;
              // struct X { ... } a, *p; 末尾的声明符
              let k = i;
              while (k < to && toks[k].v !== ';' && toks[k].v !== '{') {
                const t2 = toks[k];
                if (t2.t === 'id' && !DECL_QUALIFIERS.has(t2.v) && !NOT_NAMES.has(t2.v)) {
                  const it = addItem(index, t2.v, (name || '结构体') + ' 对象', 'var');
                  if (it) { setVarType(index, t2.v, name); sink(it); }
                  k++;
                  continue;
                }
                k++;
              }
              i = k + 1;
              continue;
            }
          }
          i = j;
          continue;
        }

        // 类型 + 声明符（支持逗号分隔的多个名字、数组、函数、指针）
        const decl = tryDeclaration(toks, i, to, sink);
        if (decl) { i = decl; continue; }
        i++;
      }
    }

    function tryDeclaration(toks, i, to, sink) {
      let j = i;
      const typeParts = [];
      const consumption = [];

      // 说明符 + 类型
      let sawType = false;
      while (j < to) {
        const tk = toks[j];
        if (tk.t === 'id' && (isTypeTok(tk) || DECL_QUALIFIERS.has(tk.v))) {
          if (isTypeTok(tk)) sawType = true;
          typeParts.push(tk.v);
          consumption.push(tk.v);
          j++;
          if (tk.v === 'class' || tk.v === 'struct' || tk.v === 'union' || tk.v === 'enum') {
            if (j < to && toks[j].t === 'id') {
              typeParts.push(toks[j].v);
              consumption.push(toks[j].v);
              j++;
            }
          }
          continue;
        }
        if (tk.v === '<') {
          const close = matchPair(toks, j, to, '<', '>');
          if (close > 0) {
            typeParts.push(toks.slice(j, close + 1).map((x) => x.v).join(''));
            j = close + 1;
            continue;
          }
          break;
        }
        if (tk.v === '::') { typeParts.push('::'); j++; continue; }
        if (tk.v === '*' || tk.v === '&') { typeParts.push(tk.v); j++; continue; }
        break;
      }
      if (!sawType || !typeParts.length) return 0;
      const typeName = joinType(typeParts);
      if (!typeName) return 0;

      let produced = false;
      // 逐个声明符
      let loopGuard = 0;
      while (j < to && loopGuard++ < 200) {
        while (j < to && (toks[j].v === '*' || toks[j].v === '&' || (toks[j].t === 'id' && DECL_QUALIFIERS.has(toks[j].v)))) j++;
        let dims = 0;
        // Java 风格 int[] a
        while (j + 1 < to && toks[j].v === '[' && toks[j + 1].v === ']') { dims++; j += 2; }
        if (j >= to || toks[j].t !== 'id' || NOT_NAMES.has(toks[j].v) || DECL_QUALIFIERS.has(toks[j].v)) break;
        const name = toks[j].v;
        j++;
        while (j + 1 < to && toks[j].v === '[') {
          const close = matchPair(toks, j, to, '[', ']');
          if (close < 0) break;
          dims++;
          j = close + 1;
        }
        // 函数声明 / 定义
        let isFn = false;
        let params = null;
        if (j < to && toks[j].v === '(') {
          const close = matchPair(toks, j, to, '(', ')');
          if (close > 0) {
            isFn = true;
            params = collectParams(j + 1, close);
            j = close + 1;
          }
        }

        const item = isFn
          ? addItem(index, name, '函数 · 返回 ' + typeName, 'fn')
          : (dims > 0
            ? addItem(index, name, '数组 · ' + typeName + '[…]', 'array')
            : addItem(index, name, '变量 · ' + typeName, 'var'));
        if (item) {
          if (!isFn) setVarType(index, name, typeName);
          produced = true;
          sink(item);
        }
        if (params) for (const p of params) {
          const pit = addItem(index, p, '形参 · ' + typeName, 'param');
          if (pit) { produced = true; sink(pit); }
        }
        if (isFn) break;

        // 跳过初始化表达式，找同一条语句里的下一个声明符
        let k = j;
        let depth = 0;
        while (k < to) {
          const v = toks[k].v;
          if (depth === 0 && (v === ';' || v === ')' || v === '}' || v === ',')) break;
          if (v === '(' || v === '[' || v === '{' || v === '<') depth++;
          else if (v === ')' || v === ']' || v === '}' || v === '>') depth = Math.max(0, depth - 1);
          k++;
        }
        if (k < to && toks[k].v === ',') { j = k + 1; continue; }
        j = k;
        break;
      }
      return produced ? j : 0;
    }

    function collectParams(from, to) {
      const names = [];
      let i = from;
      while (i < to) {
        // 单个形参：类型 + 名字
        let j = i;
        let last = '';
        let depth = 0;
        while (j < to) {
          const v = toks[j].v;
          if (v === '(' || v === '<' || v === '[') depth++;
          else if (v === ')' || v === '>' || v === ']') depth = Math.max(0, depth - 1);
          else if (depth === 0 && v === ',') break;
          if (toks[j].t === 'id' && !DECL_QUALIFIERS.has(toks[j].v) && !DECL_TYPES.has(toks[j].v)
            && !NOT_NAMES.has(toks[j].v)) last = toks[j].v;
          j++;
        }
        if (last) names.push(last);
        i = j + 1;
      }
      return names;
    }

    scanDecls(0, toks.length, () => {}, '');
  }

  /* Python 的赋值 / 循环 / 函数 / 类扫描 */
  function collectPythonIndex(src, index) {
    let curClass = '';
    const lines = src.split('\n');
    for (const line of lines) {
      let m = /^\s*class\s+([A-Za-z_]\w*)/.exec(line);
      if (m) {
        curClass = m[1];
        if (!index.structs.has(curClass)) index.structs.set(curClass, []);
        addItem(index, curClass, '类 · 同文件定义', 'type');
        continue;
      }
      m = /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(line);
      if (m) {
        addItem(index, m[1], '函数 · 同文件定义', 'fn');
        for (const p of m[2].split(',')) {
          const t = p.trim().replace(/^\*+/, '');
          if (/^[A-Za-z_]\w*$/.test(t) && t !== 'self') addItem(index, t, '形参 · 同文件定义', 'param');
        }
        continue;
      }
      m = /^\s*for\s+([^:]+?)\s+in\s+/.exec(line);
      if (m) {
        for (const part of m[1].split(',')) {
          const t = part.trim();
          if (/^[A-Za-z_]\w*$/.test(t)) addItem(index, t, '循环变量', 'var');
        }
        continue;
      }
      m = /^\s*with\s+.*\bas\s+([A-Za-z_]\w*)/.exec(line);
      if (m) { addItem(index, m[1], '上下文变量', 'var'); continue; }
      m = /^\s*except\b.*\bas\s+([A-Za-z_]\w*)/.exec(line);
      if (m) { addItem(index, m[1], '异常变量', 'var'); continue; }
      m = /^\s*import\s+([A-Za-z_][\w.]*)(?:\s+as\s+([A-Za-z_]\w*))?/.exec(line);
      if (m) { addItem(index, m[2] || m[1].split('.')[0], '模块', 'type'); continue; }
      m = /^\s*from\s+[A-Za-z_][\w.]*\s+import\s+(.+)$/.exec(line);
      if (m) {
        for (const part of m[1].split(',')) {
          const mm = /^([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?$/.exec(part.trim());
          if (mm) addItem(index, mm[2] || mm[1], '导入名称', 'type');
        }
        continue;
      }
      m = /^\s*self\.([A-Za-z_]\w*)\s*=[^=]/.exec(line);
      if (m && curClass) {
        const list = index.structs.get(curClass) || [];
        if (!list.some((x) => x.label === m[1])) list.push({ label: m[1], hint: curClass + ' 的成员', kind: 'field' });
        index.structs.set(curClass, list);
        continue;
      }
      // 赋值 / 元组解包：a = ...，a, b = ...
      m = /^\s*([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*(?::[^=]+)?=(?!=)/.exec(line);
      if (m) {
        for (const part of m[1].split(',')) {
          const t = part.trim();
          if (/^[A-Za-z_]\w*$/.test(t)) addItem(index, t, '变量 · 同文件赋值', 'var');
        }
      }
    }
    // 类方法里的 self 成员补全
    if (curClass && index.structs.get(curClass)) {
      index.structs.set('self', index.structs.get(curClass).slice());
    }
  }

  /* 兜底：代码中出现过的其它标识符（覆盖推导式、解包、成员名等扫描不到的写法） */
  function collectFallbackFromTokens(toks, lang, index) {
    const base = completionBase(lang);
    const baseNames = new Set(base.map((x) => x.label));
    for (const t of toks) {
      if (t.t !== 'id' && t.t !== 'macro') continue;
      const name = t.v;
      if (!name || NOT_NAMES.has(name) || baseNames.has(name) || index.byLabel.has(name)) continue;
      addItem(index, name, '代码中出现的标识符', 'ref');
    }
  }

  function collectFallbackFromText(text, lang, index) {
    const base = completionBase(lang);
    const baseNames = new Set(base.map((x) => x.label));
    const re = /\b[A-Za-z_$][A-Za-z0-9_$]{0,40}\b/g;
    let m;
    let guard = 0;
    while ((m = re.exec(text)) && guard < 20000) {
      guard++;
      const name = m[0];
      if (!name || NOT_NAMES.has(name) || baseNames.has(name) || index.byLabel.has(name)) continue;
      addItem(index, name, '代码中出现的标识符', 'ref');
    }
  }

  let INDEX_CACHE = { code: null, lang: '', index: null };

  function buildIndex(code, lang) {
    if (INDEX_CACHE.code === code && INDEX_CACHE.lang === lang) return INDEX_CACHE.index;
    const index = { items: [], byLabel: new Map(), structs: new Map(), varType: new Map() };
    try {
      if (lang === 'python') {
        const clean = stripPythonNoise(code);
        collectPythonIndex(clean, index);
        collectFallbackFromText(clean, lang, index);
      } else {
        const toks = tokenizeCFamily(code);
        collectCFamilyIndex(toks, lang, index);
        collectFallbackFromTokens(toks, lang, index);
      }
    } catch (e) {
      /* 解析失败不影响编辑 */
    }
    INDEX_CACHE = { code, lang, index };
    return index;
  }

  function normalizeTypeName(type) {
    let s = String(type || '');
    s = s.replace(/\b(?:const|volatile|static|struct|class|final|typename)\b/g, ' ');
    s = s.replace(/<[^<>]*>/g, ' ');
    s = s.replace(/\[\s*\d*\s*\]/g, ' ');
    s = s.replace(/[*&]/g, ' ');
    s = s.replace(/^\s*(?:[A-Za-z_]\w*::)+/, '');
    s = s.trim().split(/\s+/).pop() || '';
    return s;
  }

  function membersOf(index, receiver) {
    if (!receiver) return null;
    const type = index.varType.get(receiver);
    if (type) {
      const list = index.structs.get(normalizeTypeName(type));
      if (list && list.length) return list;
    }
    const direct = index.structs.get(receiver);
    if (direct && direct.length) return direct;
    if (receiver === 'self') {
      const selfList = index.structs.get('self');
      if (selfList && selfList.length) return selfList;
    }
    return null;
  }

  /**
   * 候选选择与排序（纯函数，便于单测）。
   * 规则：完整匹配 → 用户声明（变量 / 数组 / 形参 / 成员）→ 用户函数与类型 → 代码中出现过的标识符
   *      → 内置函数 → 内置类型 → 关键字；同优先级下先短名后字典序。
   */
  function selectCompletions(base, index, word, members) {
    const lower = String(word || '').toLowerCase();
    const out = [];
    const seen = new Set();
    const match = (label) => !lower || label.toLowerCase().startsWith(lower);
    const push = (item, prio) => {
      if (!item || !item.label || seen.has(item.label) || !match(item.label)) return;
      // 正在输入中的半截词会被兜底扫描识别成「代码中出现的标识符」，不应当作候选
      if (lower && item.kind === 'ref' && item.label.toLowerCase() === lower) return;
      seen.add(item.label);
      out.push({
        label: item.label,
        hint: item.hint || '标识符',
        kind: item.kind || 'var',
        _p: prio,
        _exact: lower && item.label.toLowerCase() === lower ? 1 : 0
      });
    };

    if (members && members.length) {
      for (const m of members) push(m, KIND_PRIO[m.kind] || 1);
      out.sort((a, b) => (b._exact - a._exact) || (a._p - b._p) ||
        (a.label.length - b.label.length) || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
      return out.slice(0, 20);
    }

    const localDeclared = new Set();
    for (const it of index.items) if (KIND_PRIO[it.kind] === 1) localDeclared.add(it.label);

    for (const it of base) {
      if (localDeclared.has(it.label)) continue; // 用户声明同名时以本地为准
      push(it, BASE_PRIO[it.kind] || 4);
    }
    const baseNames = new Set(base.map((x) => x.label));
    for (const it of index.items) {
      if (baseNames.has(it.label) && !localDeclared.has(it.label)) continue;
      push(it, KIND_PRIO[it.kind] || 2);
    }
    out.sort((a, b) => (b._exact - a._exact) || (a._p - b._p) ||
      (a.label.length - b.label.length) || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
    return out.slice(0, 20);
  }

  /* ---------------- 编辑器 ---------------- */

  function create(container, opts) {
    opts = opts || {};
    const state = {
      lang: opts.lang || 'cpp',
      fontSize: Math.max(11, Math.min(24, Math.round(Number(opts.fontSize) || 13))),
      completions: [],
      compIndex: 0,
      compStart: 0,
      compEnd: 0,
      suppress: false
    };

    container.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'editor';
    root.style.setProperty('--ed-font-size', state.fontSize + 'px');
    root.style.setProperty('--ed-line-height', Math.round(state.fontSize * 1.55) + 'px');

    const gutter = document.createElement('div');
    gutter.className = 'ed-gutter';
    const gpre = document.createElement('pre');
    gutter.appendChild(gpre);

    const body = document.createElement('div');
    body.className = 'ed-body';

    const hl = document.createElement('pre');
    hl.className = 'ed-highlight';
    hl.setAttribute('aria-hidden', 'true');
    const hlcode = document.createElement('code');
    hl.appendChild(hlcode);

    const ta = document.createElement('textarea');
    ta.className = 'ed-input';
    ta.spellcheck = false;
    ta.setAttribute('wrap', 'off');
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('autocorrect', 'off');

    const pop = document.createElement('div');
    pop.className = 'ed-complete';
    pop.hidden = true;

    body.append(hl, ta, pop);
    root.append(gutter, body);
    container.appendChild(root);

    if (opts.value) ta.value = opts.value;
    if (opts.height) root.style.height = typeof opts.height === 'number' ? opts.height + 'px' : opts.height;

    function lineCount() {
      let n = 1;
      for (let i = 0; i < ta.value.length; i++) if (ta.value.charCodeAt(i) === 10) n++;
      return n;
    }

    function sync() {
      hlcode.innerHTML = highlight(ta.value, state.lang) + '\n';
      const n = lineCount();
      const nums = [];
      for (let i = 1; i <= n; i++) nums.push(String(i));
      gpre.textContent = nums.join('\n');
      const digits = String(n).length;
      gutter.style.minWidth = Math.max(46, digits * Math.round(state.fontSize * 0.62) + 24) + 'px';
      hl.scrollTop = ta.scrollTop;
      hl.scrollLeft = ta.scrollLeft;
      gutter.scrollTop = ta.scrollTop;
    }

    function setFontSize(size) {
      state.fontSize = Math.max(11, Math.min(24, Math.round(Number(size) || 13)));
      root.style.setProperty('--ed-font-size', state.fontSize + 'px');
      root.style.setProperty('--ed-line-height', Math.round(state.fontSize * 1.55) + 'px');
      sync();
    }

    function focus() { ta.focus(); }

    function setValue(v) {
      state.suppress = true;
      ta.value = v == null ? '' : String(v);
      ta.scrollTop = 0;
      ta.scrollLeft = 0;
      closePopup();
      sync();
      state.suppress = false;
    }

    function getValue() { return ta.value; }

    function setLang(lang) {
      state.lang = lang || 'cpp';
      sync();
      closePopup();
    }

    function replaceRange(start, end, text) {
      ta.setSelectionRange(start, end);
      let ok = false;
      try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
      if (!ok) {
        const v = ta.value;
        ta.value = v.slice(0, start) + text + v.slice(end);
        ta.setSelectionRange(start + text.length, start + text.length);
      }
      sync();
      return ok;
    }

    /* ---- 补全 ---- */

    function closePopup() {
      pop.hidden = true;
      state.completions = [];
    }

    function caretCoords() {
      const css = getComputedStyle(ta);
      const mirror = document.createElement('div');
      mirror.style.position = 'absolute';
      mirror.style.visibility = 'hidden';
      mirror.style.whiteSpace = 'pre';
      mirror.style.overflow = 'hidden';
      mirror.style.font = css.font;
      mirror.style.padding = css.padding;
      mirror.style.tabSize = css.tabSize;
      mirror.style.lineHeight = css.lineHeight;
      mirror.style.width = ta.clientWidth + 'px';
      mirror.style.boxSizing = 'border-box';
      mirror.textContent = ta.value.slice(0, ta.selectionStart);
      const span = document.createElement('span');
      span.textContent = '\u200b';
      mirror.appendChild(span);
      document.body.appendChild(mirror);
      const top = span.offsetTop;
      const left = span.offsetLeft;
      mirror.remove();
      return { top: top - ta.scrollTop, left: left - ta.scrollLeft };
    }

    function renderPopup() {
      const list = state.completions;
      if (!list.length) { pop.hidden = true; return; }
      const before = ta.value.slice(0, ta.selectionStart);
      const wm = /[A-Za-z_$][\w$]*$/.exec(before);
      const word = wm ? wm[0] : '';
      pop.innerHTML = '';
      list.forEach((item, idx) => {
        const row = document.createElement('div');
        row.className = 'ed-item' + (idx === state.compIndex ? ' sel' : '');
        const label = document.createElement('span');
        label.className = 'ed-label';
        if (word && item.label.toLowerCase().startsWith(word.toLowerCase())) {
          label.innerHTML = '<b>' + esc(item.label.slice(0, word.length)) + '</b>' + esc(item.label.slice(word.length));
        } else {
          label.textContent = item.label;
        }
        const hint = document.createElement('span');
        hint.className = 'ed-hint';
        hint.textContent = item.hint;
        row.append(label, hint);
        row.addEventListener('mousedown', (e) => {
          e.preventDefault();
          applyCompletion(idx);
        });
        pop.appendChild(row);
      });
      pop.hidden = false;
      const pos = caretCoords();
      const popW = 310;
      const left = Math.max(4, Math.min(pos.left, body.clientWidth - popW - 8));
      let top = pos.top + 22;
      const estimated = Math.min(list.length, 8) * 24 + 10;
      if (top + estimated > body.clientHeight && pos.top > estimated + 20) {
        top = pos.top - estimated - 6;
      }
      pop.style.left = Math.max(4, left) + 'px';
      pop.style.top = Math.max(4, top) + 'px';
      const sel = pop.children[state.compIndex];
      if (sel && sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
    }

    /** 识别 obj. / ptr-> / Class:: 上下文，返回接收者与运算符。 */
    function memberContext(before) {
      const m = /([A-Za-z_$][\w$]*)\s*(\.|->|::)\s*([A-Za-z_$][\w$]*)?$/.exec(before);
      if (!m) return null;
      return { receiver: m[1], op: m[2] };
    }

    function maybeComplete(explicit) {
      if (state.suppress) return;
      if (explicit && ta.selectionStart !== ta.selectionEnd) { closePopup(); return; }
      const before = ta.value.slice(0, ta.selectionStart);
      const wm = /[A-Za-z_$][\w$]*$/.exec(before);
      const word = wm ? wm[0] : '';
      const index = buildIndex(ta.value, state.lang);
      const ctx = memberContext(before);
      const members = ctx ? membersOf(index, ctx.receiver) : null;
      if (!word && !members) { closePopup(); return; }
      const base = completionBase(state.lang);
      const list = selectCompletions(base, index, word, members);
      if (!list.length) { closePopup(); return; }
      state.completions = list;
      state.compIndex = 0;
      state.compStart = ta.selectionStart - word.length;
      state.compEnd = ta.selectionStart;
      renderPopup();
    }

    function applyCompletion(idx) {
      const item = state.completions[idx];
      if (!item) { closePopup(); return; }
      state.suppress = true;
      const start = state.compStart;
      const end = state.compEnd;
      ta.focus();
      replaceRange(start, end, item.label);
      ta.setSelectionRange(start + item.label.length, start + item.label.length);
      closePopup();
      state.suppress = false;
      sync();
    }

    function moveCompletion(delta) {
      const n = state.completions.length;
      if (!n) return;
      state.compIndex = (state.compIndex + delta + n) % n;
      renderPopup();
    }

    /* ---- 按键处理 ---- */

    function autoIndentNewline(e) {
      const val = ta.value;
      const pos = ta.selectionStart;
      if (pos !== ta.selectionEnd) return;
      const lineStart = val.lastIndexOf('\n', pos - 1) + 1;
      const before = val.slice(lineStart, pos);
      const indent = (/^[ \t]*/.exec(before) || [''])[0];
      let extra = '';
      const trimmed = before.replace(/[ \t]+$/, '');
      if (/[{(]\s*$/.test(trimmed)) extra = '    ';
      else if (state.lang === 'python' && /:\s*$/.test(trimmed) && !/^\s*#/.test(before)) extra = '    ';
      e.preventDefault();
      const nextChar = val[pos];
      if (nextChar === '}' || nextChar === ')' || nextChar === ']') {
        replaceRange(pos, pos, '\n' + indent + extra + '\n' + indent);
        const mid = pos + 1 + indent.length + extra.length;
        ta.setSelectionRange(mid, mid);
      } else {
        replaceRange(pos, pos, '\n' + indent + extra);
      }
    }

    function handleTab(e, outdent) {
      e.preventDefault();
      const val = ta.value;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (start === end) {
        if (outdent) return;
        replaceRange(start, start, '    ');
        return;
      }
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      let lineEnd = val.indexOf('\n', end);
      if (lineEnd === -1) lineEnd = val.length;
      const block = val.slice(lineStart, lineEnd);
      let newBlock;
      if (!outdent) {
        newBlock = block.split('\n').map((l) => '    ' + l).join('\n');
        replaceRange(lineStart, lineEnd, newBlock);
        ta.setSelectionRange(start + 4, end + 4);
      } else {
        newBlock = block.split('\n').map((l) => l.replace(/^ {1,4}/, '')).join('\n');
        replaceRange(lineStart, lineEnd, newBlock);
        ta.setSelectionRange(Math.max(lineStart, start - 4), Math.max(lineStart, end - 4));
      }
    }

    function toggleComment() {
      const val = ta.value;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      let lineEnd = val.indexOf('\n', end);
      if (lineEnd === -1) lineEnd = val.length;
      const block = val.slice(lineStart, lineEnd);
      const lines = block.split('\n');
      const marker = state.lang === 'python' ? '# ' : '// ';
      const allCommented = lines.every((l) => l.trim() === '' || l.trimStart().startsWith(marker.trim()));
      const newBlock = lines.map((l) => {
        if (l.trim() === '') return l;
        if (allCommented) {
          const idx = l.indexOf(state.lang === 'python' ? '#' : '//');
          if (idx === -1) return l;
          let out2 = l.slice(0, idx);
          let rest = l.slice(idx);
          if (rest.startsWith('// ')) rest = rest.slice(3);
          else if (rest.startsWith('//')) rest = rest.slice(2);
          else if (rest.startsWith('# ')) rest = rest.slice(2);
          else if (rest.startsWith('#')) rest = rest.slice(1);
          return out2 + rest;
        }
        const ind = (/^\s*/.exec(l) || [''])[0];
        return ind + marker + l.slice(ind.length);
      }).join('\n');
      const oldStart = start;
      replaceRange(lineStart, lineEnd, newBlock);
      ta.setSelectionRange(Math.min(lineStart + (newBlock.length - block.length > 0 ? marker.length : 0), newBlock.length + lineStart), end);
    }

    ta.addEventListener('keydown', (e) => {
      if (!pop.hidden) {
        if (e.key === 'ArrowDown') { e.preventDefault(); moveCompletion(1); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); moveCompletion(-1); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); applyCompletion(state.compIndex); return; }
        if (e.key === 'Escape') { e.preventDefault(); closePopup(); return; }
      }
      if (e.key === 'Tab') { handleTab(e, e.shiftKey); return; }
      if (e.key === 'Enter') { autoIndentNewline(e); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === ' ') {
        e.preventDefault();
        maybeComplete(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        toggleComment();
        return;
      }
      if (e.key === 'Backspace' && ta.selectionStart === ta.selectionEnd) {
        const pos = ta.selectionStart;
        const a = ta.value[pos - 1];
        const b = ta.value[pos];
        if (a && b && PAIRS[a] === b) {
          e.preventDefault();
          ta.setSelectionRange(pos - 1, pos + 1);
          try { document.execCommand('delete'); } catch (err) { /* ignore */ }
          sync();
          closePopup();
          return;
        }
      }
      const closing = ')]}';
      if (closing.includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const pos = ta.selectionStart;
        if (pos === ta.selectionEnd && ta.value[pos] === e.key) {
          e.preventDefault();
          ta.setSelectionRange(pos + 1, pos + 1);
          closePopup();
          return;
        }
      }
      if (e.key === 'Escape') closePopup();
    });

    ta.addEventListener('beforeinput', (e) => {
      if (e.isComposing) return;
      if (state.suppress) return;
      if (e.inputType === 'insertText' && e.data && e.data.length === 1 && PAIRS[e.data]) {
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        e.preventDefault();
        state.suppress = true;
        if (start === end) {
          replaceRange(start, start, e.data + PAIRS[e.data]);
          ta.setSelectionRange(start + 1, start + 1);
        } else {
          const sel = ta.value.slice(start, end);
          replaceRange(start, end, e.data + sel + PAIRS[e.data]);
          ta.setSelectionRange(start + 1, start + 1 + sel.length);
        }
        state.suppress = false;
        closePopup();
      }
    });

    ta.addEventListener('input', (e) => {
      sync();
      if (state.suppress) return;
      if (e.data && /^[A-Za-z_$]$/.test(e.data)) {
        maybeComplete(false);
      } else if (e.data === '.' || e.data === ':' ||
        (e.data === '>' && ta.value[ta.selectionStart - 2] === '-')) {
        // obj. / Class:: / ptr-> 后立即给出成员候选
        maybeComplete(false);
      } else {
        closePopup();
      }
    });

    ta.addEventListener('scroll', () => {
      hl.scrollTop = ta.scrollTop;
      hl.scrollLeft = ta.scrollLeft;
      gutter.scrollTop = ta.scrollTop;
      closePopup();
    });

    ta.addEventListener('blur', () => {
      setTimeout(() => {
        if (document.activeElement !== ta && !body.contains(document.activeElement)) closePopup();
      }, 120);
    });

    sync();

    return {
      root,
      getValue,
      setValue,
      setLang,
      setFontSize,
      focus,
      closePopup,
      element: ta
    };
  }

  /* ---------------- 格式化 ---------------- */

  const TYPE_WORDS = new Set([
    'int', 'char', 'long', 'short', 'float', 'double', 'void', 'bool', 'unsigned', 'signed',
    'auto', 'const', 'static', 'struct', 'class', 'typename', 'size_t', 'FILE', 'string',
    'vector', 'map', 'set', 'pair', 'queue', 'stack', 'deque'
  ]);

  const CONTROL_PAREN = new Set(['if', 'for', 'while', 'switch', 'catch', 'synchronized', 'else', 'do']);

  function tokenizeC(code) {
    const tokens = [];
    let i = 0;
    let atLineBegin = true;
    while (i < code.length) {
      const c = code[i];
      if (c === '\r') { i++; continue; }
      if (c === '\n') { tokens.push({ t: 'nl' }); i++; atLineBegin = true; continue; }
      if (c === ' ' || c === '\t') { i++; continue; }
      if (atLineBegin && c === '#') {
        let j = i;
        while (j < code.length) {
          if (code[j] === '\\' && code[j + 1] === '\n') { j += 2; continue; }
          if (code[j] === '\n') break;
          j++;
        }
        tokens.push({ t: 'pp', v: code.slice(i, j) });
        i = j;
        atLineBegin = false;
        continue;
      }
      atLineBegin = false;
      if (c === '/' && code[i + 1] === '/') {
        let j = code.indexOf('\n', i);
        if (j < 0) j = code.length;
        tokens.push({ t: 'comment', v: code.slice(i, j), line: true });
        i = j;
        continue;
      }
      if (c === '/' && code[i + 1] === '*') {
        let j = code.indexOf('*/', i + 2);
        j = j < 0 ? code.length : j + 2;
        tokens.push({ t: 'comment', v: code.slice(i, j), line: false });
        i = j;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        const q = c;
        let j = i + 1;
        while (j < code.length) {
          if (code[j] === '\\') { j += 2; continue; }
          if (code[j] === q) { j++; break; }
          if (code[j] === '\n') break;
          j++;
        }
        tokens.push({ t: 'str', v: code.slice(i, j) });
        i = j;
        continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        let j = i + 1;
        while (j < code.length && /[\w$]/.test(code[j])) j++;
        tokens.push({ t: 'word', v: code.slice(i, j) });
        i = j;
        continue;
      }
      if (/[0-9]/.test(c)) {
        let j = i + 1;
        while (j < code.length && /[0-9a-zA-Z_.]/.test(code[j])) j++;
        tokens.push({ t: 'num', v: code.slice(i, j) });
        i = j;
        continue;
      }
      const three = code.substr(i, 3);
      const two = code.substr(i, 2);
      if (['<<=', '>>=', '...'].includes(three)) { tokens.push({ t: 'op', v: three }); i += 3; continue; }
      if (['->', '::', '++', '--', '<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^='].includes(two)) {
        tokens.push({ t: 'op', v: two });
        i += 2;
        continue;
      }
      tokens.push({ t: 'punct', v: c });
      i++;
    }
    return tokens;
  }

  function formatCFamily(code, style) {
    const tokens = tokenizeC(code);
    const out = [];
    let line = '';
    let indent = 0;
    let paren = 0;
    const stack = [];
    let last = null;
    let sawCase = false;

    function ensureIndent() {
      if (line === '') line = '    '.repeat(Math.max(0, indent));
    }
    function addSpace() {
      if (line && !/[ \t]$/.test(line)) line += ' ';
    }
    function flushLine() {
      const trimmed = line.replace(/[ \t]+$/, '');
      if (trimmed.trim() !== '') out.push(trimmed);
      line = '';
    }
    function nextSig(k) {
      for (let j = k + 1; j < tokens.length; j++) {
        if (tokens[j].t !== 'nl') return tokens[j];
      }
      return null;
    }

    for (let k = 0; k < tokens.length; k++) {
      const tok = tokens[k];
      if (tok.t === 'nl') continue;

      if (tok.t === 'pp') {
        flushLine();
        out.push(tok.v.replace(/[ \t]+$/, ''));
        last = { t: 'pp', v: '#' };
        continue;
      }

      if (tok.t === 'comment') {
        if (tok.line) {
          if (line.trim() !== '') addSpace();
          ensureIndent();
          line += tok.v;
          flushLine();
        } else {
          if (line.trim() !== '') addSpace();
          ensureIndent();
          line += tok.v;
          if (tok.v.includes('\n')) flushLine();
          else addSpace();
        }
        last = { t: 'comment', v: tok.v };
        continue;
      }

      if (tok.t === 'word' || tok.t === 'num' || tok.t === 'str') {
        if (line && /[A-Za-z0-9_$)\]]$/.test(line)) addSpace();
        ensureIndent();
        line += tok.v;
        if (tok.t === 'word' && tok.v === 'case') sawCase = true;
        last = tok;
        continue;
      }

      if (tok.t === 'op') {
        const v = tok.v;
        if (['++', '--', '->', '::'].includes(v)) {
          ensureIndent();
          line += v;
          last = tok;
          continue;
        }
        let unary = false;
        if (['-', '+', '*', '&', '!', '~'].includes(v)) {
          if (!last) unary = true;
          else if (last.t === 'op') unary = true;
          else if (last.t === 'punct' && ['(', '[', ',', '='].includes(last.v)) unary = true;
          else if (last.t === 'word' && (last.v === 'return' || last.v === 'case')) unary = true;
          else if ((v === '*' || v === '&') && last.t === 'word' && TYPE_WORDS.has(last.v)) unary = true;
        }
        if (unary) {
          if ((v === '*' || v === '&') && last && last.t === 'word') addSpace();
          ensureIndent();
          line += v;
        } else {
          addSpace();
          ensureIndent();
          line += v;
          addSpace();
        }
        last = tok;
        continue;
      }

      /* punct */
      const ch = tok.v;
      if (ch === '(') {
        const prevWord = last && last.t === 'word' ? last.v : '';
        if (CONTROL_PAREN.has(prevWord)) addSpace();
        ensureIndent();
        line += '(';
        paren++;
        last = tok;
        continue;
      }
      if (ch === ')') {
        ensureIndent();
        line += ')';
        paren = Math.max(0, paren - 1);
        last = tok;
        continue;
      }
      if (ch === '[' || ch === ']') {
        ensureIndent();
        line += ch;
        last = tok;
        continue;
      }
      if (ch === ',') {
        ensureIndent();
        line += ',';
        if (stack.length && stack[stack.length - 1].kind === 'init') line += ' ';
        else addSpace();
        last = tok;
        continue;
      }
      if (ch === ';') {
        ensureIndent();
        line += ';';
        if (paren > 0) addSpace();
        else { flushLine(); sawCase = false; }
        last = tok;
        continue;
      }
      if (ch === '?') {
        addSpace();
        ensureIndent();
        line += '?';
        addSpace();
        last = tok;
        continue;
      }
      if (ch === ':') {
        ensureIndent();
        line += ':';
        const isLabel = sawCase || (last && last.t === 'word' && ['default', 'public', 'private', 'protected'].includes(last.v));
        if (isLabel) { flushLine(); sawCase = false; }
        else addSpace();
        last = tok;
        continue;
      }
      if (ch === '.') {
        ensureIndent();
        line += '.';
        last = tok;
        continue;
      }
      if (ch === '{') {
        let isInit = false;
        const topKind = stack.length ? stack[stack.length - 1].kind : '';
        if (last) {
          if (last.t === 'op' && last.v === '=') isInit = true;
          else if (last.t === 'punct' && ['(', ',', '=', '{'].includes(last.v)) isInit = true;
          else if (last.t === 'word' && last.v === 'return') isInit = true;
          else if (paren > 0 && !(last.t === 'punct' && last.v === ')')) isInit = true;
        }
        if (topKind === 'init') isInit = true;
        if (isInit) {
          addSpace();
          ensureIndent();
          line += '{';
          stack.push({ kind: 'init' });
          last = { t: 'punct', v: '{' };
          continue;
        }
        if (style === 'allman') {
          flushLine();
          ensureIndent();
          line += '{';
          flushLine();
        } else {
          if (line.trim() !== '') addSpace();
          ensureIndent();
          line += '{';
          flushLine();
        }
        indent++;
        stack.push({ kind: 'block' });
        last = { t: 'punct', v: '{' };
        continue;
      }
      if (ch === '}') {
        const top = stack.pop() || { kind: 'block' };
        if (top.kind === 'init') {
          ensureIndent();
          line += '}';
          last = { t: 'punct', v: '}' };
          continue;
        }
        indent = Math.max(0, indent - 1);
        flushLine();
        ensureIndent();
        line += '}';
        const nx = nextSig(k);
        const nxv = nx ? (nx.v || '') : '';
        if ([';', ',', ')', ']'].includes(nxv)) {
          /* 保持同一行 */
        } else if (nxv === 'else' || nxv === 'while' || nxv === 'catch') {
          if (style === 'allman') flushLine();
          else addSpace();
        } else {
          flushLine();
        }
        last = { t: 'punct', v: '}' };
        sawCase = false;
        continue;
      }
      ensureIndent();
      line += ch;
      last = tok;
    }
    flushLine();

    let text = out.join('\n');
    text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\n+$/, '');
    return text + '\n';
  }

  function formatPython(code) {
    const lines = code.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\t/g, '    ').replace(/[ \t]+$/, ''));
    const out = [];
    let blanks = 0;
    for (const l of lines) {
      if (l.trim() === '') {
        blanks++;
        if (blanks <= 2) out.push('');
      } else {
        blanks = 0;
        out.push(l);
      }
    }
    while (out.length && out[0] === '') out.shift();
    while (out.length && out[out.length - 1] === '') out.pop();
    return out.join('\n') + '\n';
  }

  function format(code, lang, style) {
    if (!code || !code.trim()) return code || '';
    if (lang === 'python') return formatPython(code);
    try {
      return formatCFamily(code, style === 'allman' ? 'allman' : 'kr');
    } catch (e) {
      return code;
    }
  }

  window.OJEditor = {
    create,
    highlight,
    format,
    esc,
    /* 供调试与单测使用：代码内标识符索引、候选选择、成员查询 */
    index: buildIndex,
    select: selectCompletions,
    members: membersOf
  };
})();
