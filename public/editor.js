// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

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

  const GO_KEYWORDS = [
    'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough',
    'for', 'func', 'go', 'goto', 'if', 'import', 'interface', 'map', 'package', 'range',
    'return', 'select', 'struct', 'switch', 'type', 'var',
    'bool', 'byte', 'complex64', 'complex128', 'error', 'float32', 'float64', 'int', 'int8',
    'int16', 'int32', 'int64', 'rune', 'string', 'uint', 'uint8', 'uint16', 'uint32', 'uint64',
    'uintptr', 'true', 'false', 'nil', 'iota', 'make', 'new', 'len', 'cap', 'append', 'copy',
    'delete', 'panic', 'recover', 'print', 'println'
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
    'size_t', 'ssize_t', 'ptrdiff_t', 'intptr_t', 'uintptr_t', 'time_t', 'clock_t', 'va_list',
    '_Bool', 'wchar_t', 'FILE'
  ]);
  const C_TYPES_EXTRA = [
    'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t',
    'size_t', 'ssize_t', 'ptrdiff_t', 'intptr_t', 'uintptr_t', 'time_t', 'clock_t', 'FILE'
  ];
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

  const CPP_SNIPPETS = [
    ['#include <bits/stdc++.h>', '万能头文件（GNU）', 'snippet'],
    ['using namespace std;', '引入标准命名空间', 'snippet'],
    ['ios::sync_with_stdio(false);', '关闭 iostream 同步', 'snippet'],
    ['cin.tie(nullptr);', '解除 cin 与 cout 绑定', 'snippet']
  ];

  const PY_METHODS = [
    ['split', '按分隔符切分字符串'], ['join', '连接字符串序列'], ['strip', '去掉首尾空白'],
    ['lstrip', '去掉左侧空白'], ['rstrip', '去掉右侧空白'], ['replace', '替换子串'],
    ['find', '查找子串位置'], ['rfind', '从右侧查找子串'], ['startswith', '是否以某串开头'],
    ['endswith', '是否以某串结尾'], ['lower', '转小写'], ['upper', '转大写'],
    ['isdigit', '是否全为数字'], ['isalpha', '是否全为字母'], ['append', '追加元素'],
    ['extend', '追加多个元素'], ['insert', '插入元素'], ['pop', '删除并返回元素'],
    ['remove', '删除指定值'], ['sort', '原地排序'], ['reverse', '原地反转'],
    ['items', '字典键值对'], ['keys', '字典键'], ['values', '字典值'], ['get', '读取字典值'],
    ['setdefault', '读取或设置默认值'], ['count', '统计出现次数'], ['index', '查找索引'],
    ['format', '格式化字符串'], ['encode', '编码为字节'], ['decode', '解码为字符串']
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

  /* 五种语言的补全补充库：不只放关键字，也覆盖竞赛常用标准库、容器方法、算法和常用模板。 */
  const C_FUNCS_EXTRA = [
    ['fprintf', '格式化输出到文件'], ['fscanf', '从文件读取格式化数据'], ['fopen', '打开文件'],
    ['fclose', '关闭文件'], ['fread', '读取二进制数据'], ['fwrite', '写入二进制数据'],
    ['fseek', '移动文件位置'], ['ftell', '获取文件位置'], ['fflush', '刷新输出缓冲'],
    ['feof', '是否到达文件末尾'], ['ferror', '文件错误状态'], ['perror', '输出错误信息'],
    ['remove', '删除文件'], ['rename', '重命名文件'], ['getline', '读取一行（POSIX）'],
    ['strchr', '查找字符首次出现'], ['strrchr', '查找字符最后出现'], ['strstr', '查找子串'],
    ['strtok', '按分隔符切分字符串'], ['strncat', '拼接前 n 个字符'], ['strncpy', '复制前 n 个字符'],
    ['strspn', '匹配字符集合长度'], ['strcspn', '不匹配字符集合长度'], ['strpbrk', '查找字符集合中任一字符'],
    ['memmove', '可重叠内存复制'], ['memcmp', '比较内存块'], ['strerror', '错误码转字符串'],
    ['atol', '字符串转 long'], ['atoll', '字符串转 long long'], ['strtol', '字符串转长整数'],
    ['strtoul', '字符串转无符号长整数'], ['strtoll', '字符串转 long long'], ['strtod', '字符串转浮点数'],
    ['rand', '伪随机整数'], ['srand', '设置随机种子'], ['labs', 'long 绝对值'],
    ['llabs', 'long long 绝对值'], ['div', '整数商与余数'], ['ldiv', 'long 商与余数'],
    ['system', '执行系统命令'], ['getenv', '读取环境变量'],
    ['sin', '正弦'], ['cos', '余弦'], ['tan', '正切'], ['asin', '反正弦'], ['acos', '反余弦'],
    ['atan', '反正切'], ['atan2', '四象限反正切'], ['sinh', '双曲正弦'], ['cosh', '双曲余弦'],
    ['tanh', '双曲正切'], ['exp', '指数函数'], ['log', '自然对数'], ['log10', '常用对数'],
    ['log2', '以 2 为底对数'], ['round', '四舍五入'], ['trunc', '截断小数'], ['hypot', '欧氏距离'],
    ['fmin', '浮点最小值'], ['fmax', '浮点最大值'], ['isfinite', '是否有限值'],
    ['isinf', '是否无穷'], ['isnan', '是否 NaN'], ['isalnum', '是否字母或数字'],
    ['iscntrl', '是否控制字符'], ['isgraph', '是否可打印非空白'], ['islower', '是否小写'],
    ['isprint', '是否可打印'], ['ispunct', '是否标点'], ['isspace', '是否空白'],
    ['isupper', '是否大写'], ['isxdigit', '是否十六进制字符'],
    ['time', '当前时间'], ['clock', 'CPU 时间'], ['difftime', '时间差'],
    ['mktime', '分解时间转时间戳'], ['localtime', '时间戳转本地时间'],
    ['strftime', '格式化时间'], ['assert', '断言检查']
  ];

  const C_CONSTANTS = [
    ['NULL', '空指针常量'], ['EOF', '文件结束标志'], ['true', '布尔真'], ['false', '布尔假'],
    ['INT_MAX', 'int 最大值'], ['INT_MIN', 'int 最小值'], ['UINT_MAX', 'unsigned 最大值'],
    ['LONG_MAX', 'long 最大值'], ['LONG_MIN', 'long 最小值'], ['LLONG_MAX', 'long long 最大值'],
    ['LLONG_MIN', 'long long 最小值'], ['SIZE_MAX', 'size_t 最大值'], ['CHAR_BIT', '每字节位数'],
    ['CLOCKS_PER_SEC', '每秒时钟数'], ['EXIT_SUCCESS', '成功退出码'], ['EXIT_FAILURE', '失败退出码']
  ];

  const CPP_STL_EXTRA = [
    ['list', '双向链表'], ['forward_list', '单向链表'], ['multimap', '可重有序映射'],
    ['unordered_multimap', '可重哈希映射'], ['unordered_multiset', '可重哈希集合'],
    ['array', '固定长度数组'], ['span', '连续内存视图'], ['string_view', '只读字符串视图'],
    ['optional', '可选值'], ['variant', '类型安全的联合体'], ['any', '任意类型容器'],
    ['function', '可调用对象包装'], ['complex', '复数'], ['valarray', '数值数组'],
    ['chrono', '时间库'], ['thread', '线程'], ['mutex', '互斥量'], ['atomic', '原子类型'],
    ['regex', '正则表达式'], ['ifstream', '文件输入流'], ['ofstream', '文件输出流'],
    ['stringstream', '字符串流'], ['istringstream', '字符串输入流'], ['ostringstream', '字符串输出流'],
    ['at', '带边界检查访问'], ['data', '底层数据指针'], ['resize', '调整大小'],
    ['reserve', '预留容量'], ['capacity', '当前容量'], ['clear', '清空容器'],
    ['assign', '重新赋值'], ['emplace', '原地构造'], ['emplace_front', '头部原地构造'],
    ['emplace_back', '尾部原地构造'], ['push_front', '头部插入'], ['pop_front', '删除头部'],
    ['top', '栈顶 / 堆顶'], ['push', '入栈 / 入堆'], ['pop', '出栈 / 出堆'],
    ['merge', '合并有序容器'], ['splice', '链表拼接'], ['remove_if', '按条件删除'],
    ['unique', '去重相邻元素'], ['all_of', '是否全部满足'], ['any_of', '是否存在满足'],
    ['none_of', '是否全部不满足'], ['for_each', '遍历区间'], ['count_if', '条件计数'],
    ['find_if', '条件查找'], ['find_end', '查找最后出现'], ['search', '查找子序列'],
    ['mismatch', '首个不同位置'], ['equal', '区间是否相等'], ['fill', '填充区间'],
    ['fill_n', '填充 n 个元素'], ['generate', '生成区间'], ['transform', '区间变换'],
    ['copy', '复制区间'], ['copy_if', '条件复制'], ['move', '移动元素'], ['replace', '替换值'],
    ['replace_if', '条件替换'], ['rotate', '旋转区间'], ['shuffle', '随机打乱'],
    ['partition', '按条件划分'], ['stable_partition', '稳定划分'], ['inplace_merge', '原地合并'],
    ['includes', '是否包含子序列'], ['set_union', '并集'], ['set_intersection', '交集'],
    ['set_difference', '差集'], ['set_symmetric_difference', '对称差'], ['is_sorted', '是否已排序'],
    ['partial_sort', '部分排序'], ['nth_element', '第 n 位选择'], ['make_heap', '建堆'],
    ['push_heap', '入堆'], ['pop_heap', '出堆'], ['sort_heap', '堆排序'], ['is_heap', '是否堆'],
    ['minmax', '同时取最小最大'], ['clamp', '限制在区间内'], ['exchange', '交换并返回旧值'],
    ['iota', '递增填充'], ['inner_product', '内积'], ['adjacent_difference', '相邻差'],
    ['partial_sum', '前缀和'], ['reduce', '归约'], ['transform_reduce', '变换归约'],
    ['getline', '读取一行'], ['substr', '截取子串'], ['find_first_of', '查找字符集合'],
    ['find_last_of', '反向查找字符集合'], ['find_first_not_of', '查找不在集合中的字符'],
    ['find_last_not_of', '反向查找不在集合中的字符'], ['compare', '字符串比较'],
    ['append', '追加字符串'], ['c_str', 'C 字符串指针'], ['npos', '字符串未找到标记'],
    ['stod', '字符串转 double'], ['stof', '字符串转 float'], ['stold', '字符串转 long double'],
    ['stoul', '字符串转 unsigned long'], ['stoull', '字符串转 unsigned long long'],
    ['to_wstring', '转为宽字符串'], ['setprecision', '设置输出精度'], ['fixed', '定点输出'],
    ['scientific', '科学计数输出'], ['setw', '设置输出宽度'], ['setfill', '设置填充字符'],
    ['left', '左对齐'], ['right', '右对齐'], ['boolalpha', '布尔输出为 true/false'],
    ['noskipws', '不跳过空白'], ['ignore', '忽略输入字符'], ['eof', '是否到达输入末尾'],
    ['fail', '输入是否失败'], ['make_tuple', '构造 tuple'], ['tie', '绑定 tuple 元素'],
    ['get', '读取 tuple 元素'], ['nullopt', '空 optional'], ['ref', '引用包装'],
    ['cref', '常引用包装'], ['duration_cast', '时间单位转换'], ['random_device', '随机种子源'],
    ['mt19937', '梅森旋转随机数'], ['uniform_int_distribution', '均匀整数分布']
  ];

  const CPP_SNIPPETS_EXTRA = [
    ['#include <iostream>', '标准输入输出头文件', 'snippet'],
    ['#include <vector>', '动态数组头文件', 'snippet'],
    ['#include <algorithm>', '算法头文件', 'snippet'],
    ['#include <queue>', '队列头文件', 'snippet'],
    ['#include <map>', '映射头文件', 'snippet'],
    ['int main() {', '主函数模板', 'snippet'],
    ['for (int i = 0; i < n; ++i) {', '计数循环模板', 'snippet'],
    ['while (cin >> x) {', '循环读入直到 EOF', 'snippet'],
    ['sort(v.begin(), v.end());', '升序排序 vector', 'snippet'],
    ['sort(v.begin(), v.end(), greater<int>());', '降序排序 vector', 'snippet'],
    ['priority_queue<int, vector<int>, greater<int>> pq;', '小根堆模板', 'snippet'],
    ['vector<int> v(n);', '创建长度为 n 的 vector', 'snippet'],
    ['unordered_map<int, int> mp;', '创建哈希映射', 'snippet'],
    ['auto it = lower_bound(v.begin(), v.end(), x);', '二分查找下界', 'snippet'],
    ['long long ans = 0;', '64 位答案变量', 'snippet'],
    ['const int MOD = 1e9 + 7;', '常用模数常量', 'snippet'],
    ['ios::sync_with_stdio(false); cin.tie(nullptr);', '加速输入输出', 'snippet'],
    ['std::cin', '标准输入流'], ['std::cout', '标准输出流'], ['std::cerr', '标准错误流'],
    ['std::endl', '换行并刷新'], ['std::vector', '动态数组'], ['std::string', '字符串'],
    ['std::sort', '排序'], ['std::pair', '二元组'], ['std::map', '有序映射'],
    ['std::unordered_map', '哈希映射'], ['std::set', '有序集合'], ['std::priority_queue', '优先队列']
  ];

  const PY_BUILTINS_EXTRA = [
    ['bytes', '字节串'], ['bytearray', '可变字节串'], ['memoryview', '内存视图'],
    ['complex', '复数'], ['frozenset', '不可变集合'], ['slice', '切片对象'],
    ['property', '属性装饰器'], ['staticmethod', '静态方法装饰器'], ['classmethod', '类方法装饰器'],
    ['super', '调用父类'], ['vars', '对象属性字典'], ['dir', '列出属性'],
    ['globals', '全局命名空间'], ['locals', '局部命名空间'], ['eval', '执行表达式'],
    ['exec', '执行代码'], ['compile', '编译代码'], ['help', '查看帮助'],
    ['breakpoint', '进入调试器'], ['callable', '是否可调用'], ['delattr', '删除属性'],
    ['getattr', '读取属性'], ['setattr', '设置属性'], ['hasattr', '是否有属性'],
    ['issubclass', '是否为子类'], ['ascii', 'ASCII 表示'], ['complex', '构造复数'],
    ['sys.stdin', '标准输入文件对象'], ['sys.stdout', '标准输出文件对象'], ['sys.stderr', '标准错误文件对象'],
    ['sys.argv', '命令行参数'], ['sys.exit', '退出程序'], ['sys.setrecursionlimit', '设置递归深度'],
    ['sys.maxsize', '平台最大整数'], ['math.inf', '正无穷'], ['math.pi', '圆周率'],
    ['math.e', '自然常数'], ['math.gcd', '最大公约数'], ['math.lcm', '最小公倍数'],
    ['math.isqrt', '整数平方根'], ['math.comb', '组合数'], ['math.perm', '排列数'],
    ['math.factorial', '阶乘'], ['math.log2', '以 2 为底对数'], ['math.floor', '向下取整'],
    ['math.ceil', '向上取整'], ['math.sqrt', '平方根'], ['math.fabs', '浮点绝对值'],
    ['collections.deque', '双端队列'], ['collections.Counter', '计数器'], ['collections.defaultdict', '默认字典'],
    ['collections.OrderedDict', '有序字典'], ['collections.namedtuple', '命名元组'],
    ['heapq.heappush', '堆插入'], ['heapq.heappop', '堆弹出'], ['heapq.heapify', '建堆'],
    ['heapq.nlargest', '前 n 个最大'], ['heapq.nsmallest', '前 n 个最小'],
    ['bisect.bisect_left', '左边界二分'], ['bisect.bisect_right', '右边界二分'],
    ['bisect.insort', '有序插入'], ['itertools.permutations', '排列'], ['itertools.combinations', '组合'],
    ['itertools.product', '笛卡尔积'], ['itertools.accumulate', '前缀和'], ['itertools.groupby', '分组'],
    ['functools.lru_cache', '记忆化缓存'], ['functools.reduce', '归约'], ['functools.cmp_to_key', '比较函数转 key'],
    ['re.findall', '查找全部匹配'], ['re.sub', '正则替换'], ['re.match', '从头匹配'],
    ['re.search', '搜索匹配'], ['re.compile', '编译正则'], ['re.split', '正则切分'],
    ['random.randint', '随机整数'], ['random.randrange', '范围随机整数'], ['random.shuffle', '随机打乱'],
    ['random.choice', '随机选择'], ['time.time', '当前时间戳'], ['time.perf_counter', '高精度计时'],
    ['datetime.datetime', '日期时间类型'], ['os.getenv', '读取环境变量'], ['os.listdir', '列出目录']
  ];

  const PY_METHODS_EXTRA = [
    ['capitalize', '首字母大写'], ['casefold', '大小写折叠'], ['center', '居中填充'],
    ['expandtabs', '展开制表符'], ['isalnum', '是否字母数字'], ['isdecimal', '是否十进制数字'],
    ['isidentifier', '是否合法标识符'], ['islower', '是否小写'], ['isnumeric', '是否数值字符'],
    ['isprintable', '是否可打印'], ['isspace', '是否空白'], ['istitle', '是否标题格式'],
    ['isupper', '是否大写'], ['ljust', '左对齐填充'], ['rjust', '右对齐填充'],
    ['partition', '按分隔符三段切分'], ['rpartition', '从右侧三段切分'], ['removeprefix', '删除前缀'],
    ['removesuffix', '删除后缀'], ['rindex', '从右侧查找索引'], ['rsplit', '从右侧切分'],
    ['splitlines', '按行切分'], ['swapcase', '交换大小写'], ['title', '标题格式'],
    ['translate', '字符映射'], ['zfill', '左侧补零'], ['maketrans', '构造字符映射表'],
    ['clear', '清空容器'], ['copy', '浅拷贝'], ['fromkeys', '从键构造字典'],
    ['popitem', '弹出键值对'], ['update', '更新字典 / 集合'], ['add', '添加元素'],
    ['discard', '删除元素（不存在不报错）'], ['difference', '差集'], ['difference_update', '原地差集'],
    ['intersection', '交集'], ['intersection_update', '原地交集'], ['isdisjoint', '是否无交集'],
    ['issubset', '是否为子集'], ['issuperset', '是否为超集'], ['symmetric_difference', '对称差'],
    ['union', '并集'], ['bit_length', '整数位长度'], ['conjugate', '共轭复数'],
    ['real', '实部'], ['imag', '虚部'], ['denominator', '分母'], ['numerator', '分子'],
    ['hex', '十六进制表示'], ['oct', '八进制表示'], ['casefold', '忽略大小写比较']
  ];

  const JAVA_COMPLETE_EXTRA = [
    ['LinkedHashMap', '保持插入顺序的映射'], ['LinkedHashSet', '保持插入顺序的集合'],
    ['EnumMap', '枚举键映射'], ['EnumSet', '枚举集合'], ['BitSet', '位集合'],
    ['Random', '伪随机数生成器'], ['Thread', '线程'], ['StringJoiner', '字符串拼接器'],
    ['Pattern', '正则表达式模式'], ['Matcher', '正则匹配器'], ['Optional', '可选值容器'],
    ['Stream', '流式操作'], ['Collectors', '流收集器'], ['IntStream', 'Int 流'],
    ['LongStream', 'Long 流'], ['DoubleStream', 'Double 流'],
    ['hasNextInt', '是否还有 int'], ['hasNextLong', '是否还有 long'], ['hasNextDouble', '是否还有 double'],
    ['hasNextLine', '是否还有一行'], ['nextBoolean', '读取布尔值'], ['nextByte', '读取 byte'],
    ['nextShort', '读取 short'], ['nextFloat', '读取 float'], ['useDelimiter', '设置输入分隔符'],
    ['close', '关闭资源'], ['lastIndexOf', '最后一次出现位置'], ['contains', '是否包含'],
    ['startsWith', '是否以某串开头'], ['endsWith', '是否以某串结尾'], ['replaceAll', '正则替换全部'],
    ['toLowerCase', '转小写'], ['toUpperCase', '转大写'], ['strip', '去除首尾空白'],
    ['join', '连接字符串'], ['chars', '字符流'], ['getBytes', '转为字节数组'],
    ['delete', '删除区间'], ['deleteCharAt', '删除指定字符'], ['setLength', '设置长度'],
    ['capacity', '容量'], ['sort', '排序'], ['binarySearch', '二分查找'],
    ['fill', '填充数组'], ['copyOf', '复制数组'], ['copyOfRange', '复制数组区间'],
    ['toString', '转为字符串'], ['deepToString', '多维数组转字符串'], ['equals', '比较相等'],
    ['asList', '数组转列表'], ['stream', '转为流'], ['filter', '过滤'], ['map', '映射'],
    ['collect', '收集结果'], ['forEach', '遍历'], ['reduce', '归约'], ['sorted', '排序流'],
    ['distinct', '去重'], ['limit', '限制数量'], ['skip', '跳过元素'], ['count', '计数'],
    ['sum', '求和'], ['toArray', '转为数组'], ['boxed', '装箱'], ['addExact', '精确加法'],
    ['subtractExact', '精确减法'], ['multiplyExact', '精确乘法'], ['floorDiv', '向下取整除法'],
    ['floorMod', '向下取整取模'], ['cbrt', '立方根'], ['hypot', '欧氏距离'],
    ['log', '自然对数'], ['log10', '常用对数'], ['sin', '正弦'], ['cos', '余弦'],
    ['tan', '正切'], ['random', '随机浮点数'], ['PI', '圆周率'], ['E', '自然常数'],
    ['arraycopy', '数组复制'], ['currentTimeMillis', '当前毫秒时间'], ['nanoTime', '纳秒计时'],
    ['getenv', '读取环境变量'], ['modPow', '模幂'], ['mod', '取模'], ['gcd', '最大公约数'],
    ['ZERO', '大整数零'], ['ONE', '大整数一'],
    ['System.out', '标准输出流'], ['System.err', '标准错误流'], ['System.in', '标准输入流']
  ];

  const GO_COMPLETE = [
    ['fmt', '格式化输入输出包'], ['bufio', '带缓冲输入输出包'], ['os', '操作系统接口'],
    ['strings', '字符串处理包'], ['strconv', '字符串与数字转换'], ['sort', '排序包'],
    ['math', '数学函数包'], ['time', '时间包'], ['bytes', '字节切片包'],
    ['io', '输入输出接口'], ['errors', '错误处理包'], ['sync', '同步原语包'],
    ['heap', '堆算法包（container/heap）'], ['list', '链表包（container/list）'],
    ['ring', '环形链表包（container/ring）'], ['json', 'JSON 编解码包（encoding/json）'],
    ['unicode', 'Unicode 工具包'], ['utf8', 'UTF-8 编解码包'],
    ['Scan', '读取空白分隔值'], ['Scanf', '格式化读取'], ['Scanln', '按行读取'],
    ['Print', '输出'], ['Printf', '格式化输出'], ['Println', '输出并换行'],
    ['Sprint', '格式化为字符串'], ['Sprintf', '格式化字符串'], ['Sprintln', '格式化并换行'],
    ['Errorf', '构造格式化错误'], ['NewReader', '创建缓冲读取器'], ['NewWriter', '创建缓冲写入器'],
    ['NewScanner', '创建扫描器'], ['ReadString', '读取到分隔符'], ['ReadLine', '读取一行'],
    ['ReadRune', '读取一个字符'], ['WriteString', '写入字符串'], ['Flush', '刷新缓冲'],
    ['Text', '扫描器当前文本'], ['Bytes', '扫描器当前字节'], ['Split', '切分字符串'],
    ['SplitN', '限定次数切分'], ['Fields', '按空白切分'], ['Join', '连接字符串'],
    ['Contains', '是否包含子串'], ['ContainsAny', '是否包含任一字符'], ['HasPrefix', '是否有前缀'],
    ['HasSuffix', '是否有后缀'], ['Index', '子串位置'], ['LastIndex', '最后位置'],
    ['Replace', '替换前 n 次'], ['ReplaceAll', '替换全部'], ['ToLower', '转小写'],
    ['ToUpper', '转大写'], ['TrimSpace', '去除首尾空白'], ['Trim', '删除指定字符'],
    ['TrimPrefix', '删除前缀'], ['TrimSuffix', '删除后缀'], ['Repeat', '重复字符串'],
    ['Count', '统计子串次数'], ['Builder', '高效字符串构造器'], ['Atoi', '字符串转整数'],
    ['Itoa', '整数转字符串'], ['ParseInt', '解析整数'], ['ParseUint', '解析无符号整数'],
    ['ParseFloat', '解析浮点数'], ['FormatInt', '格式化整数'], ['FormatFloat', '格式化浮点数'],
    ['Quote', '加引号字符串'], ['Ints', '整数切片排序'], ['Float64s', '浮点切片排序'],
    ['Strings', '字符串切片排序'], ['Slice', '自定义比较排序'], ['SliceStable', '稳定自定义排序'],
    ['SearchInts', '整数切片二分查找'], ['SearchStrings', '字符串切片二分查找'],
    ['Abs', '绝对值'], ['Sqrt', '平方根'], ['Pow', '幂运算'], ['Floor', '向下取整'],
    ['Ceil', '向上取整'], ['Max', '最大值'], ['Min', '最小值'], ['Inf', '无穷大'],
    ['NaN', '非数字'], ['Pi', '圆周率'], ['MaxInt', '最大 int'], ['MinInt', '最小 int'],
    ['Now', '当前时间'], ['Since', '经过时长'], ['Sleep', '休眠'], ['Duration', '时间间隔类型'],
    ['Second', '秒'], ['Millisecond', '毫秒'], ['New', '创建错误 / 容器'],
    ['Is', '判断错误类型'], ['As', '转换错误类型'], ['Init', '初始化堆'], ['Push', '入堆'],
    ['Pop', '出堆'], ['Fix', '修复堆'], ['Front', '首元素'], ['Back', '末元素'],
    ['Remove', '删除元素'], ['Mutex', '互斥锁'], ['RWMutex', '读写锁'], ['WaitGroup', '等待组'],
    ['make', '创建切片 / 映射 / 通道'], ['new', '分配零值内存'], ['len', '长度'],
    ['cap', '容量'], ['append', '追加元素'], ['copy', '复制切片'], ['delete', '删除映射键'],
    ['close', '关闭通道'], ['panic', '触发 panic'], ['recover', '恢复 panic'],
    ['real', '复数实部'], ['imag', '复数虚部'], ['complex', '构造复数'],
    ['package main', '主包声明', 'snippet'], ['func main() {', '主函数模板', 'snippet'],
    ['fmt.Println()', '输出并换行', 'snippet'], ['fmt.Printf("%v\\n", x)', '格式化输出', 'snippet'],
    ['fmt.Scan(&x)', '读取一个值', 'snippet'], ['for i := 0; i < n; i++ {', '计数循环', 'snippet'],
    ['for _, v := range xs {', '遍历切片 / 映射', 'snippet'], ['if err != nil {', '错误处理模板', 'snippet'],
    ['defer f.Close()', '延迟关闭资源', 'snippet'], ['go func() {', '启动 goroutine', 'snippet'],
    ['switch x {', 'switch 模板', 'snippet'], ['var ans int64', '64 位答案变量', 'snippet'],
    ['fmt.Scan', '读取空白分隔值'], ['fmt.Scanf', '格式化读取'], ['fmt.Scanln', '按行读取'],
    ['fmt.Print', '输出'], ['fmt.Printf', '格式化输出'], ['fmt.Println', '输出并换行'],
    ['fmt.Sprintf', '格式化为字符串'], ['fmt.Errorf', '构造格式化错误'],
    ['bufio.NewReader', '创建缓冲读取器'], ['bufio.NewWriter', '创建缓冲写入器'], ['bufio.NewScanner', '创建扫描器'],
    ['strings.Split', '切分字符串'], ['strings.Join', '连接字符串'], ['strings.Contains', '是否包含子串'],
    ['strings.HasPrefix', '是否有前缀'], ['strings.HasSuffix', '是否有后缀'],
    ['strings.TrimSpace', '去除首尾空白'], ['strings.Fields', '按空白切分'],
    ['strconv.Atoi', '字符串转整数'], ['strconv.Itoa', '整数转字符串'],
    ['strconv.ParseInt', '解析整数'], ['strconv.ParseFloat', '解析浮点数'],
    ['sort.Ints', '整数切片排序'], ['sort.Strings', '字符串切片排序'],
    ['sort.Slice', '自定义比较排序'], ['sort.SliceStable', '稳定自定义排序'], ['sort.SearchInts', '整数二分查找'],
    ['math.Abs', '绝对值'], ['math.Sqrt', '平方根'], ['math.Pow', '幂运算'],
    ['math.Max', '最大值'], ['math.Min', '最小值'], ['math.Inf', '无穷大'],
    ['os.Stdin', '标准输入'], ['os.Stdout', '标准输出'], ['os.Exit', '退出程序'],
    ['time.Now', '当前时间'], ['time.Since', '经过时长'], ['time.Sleep', '休眠'],
    ['heap.Init', '初始化堆'], ['heap.Push', '入堆'], ['heap.Pop', '出堆'],
    ['list.New', '创建链表'], ['errors.New', '创建错误'], ['sync.Mutex', '互斥锁'],
    ['sync.WaitGroup', '等待组']
  ];

  const C_HEADERS = [
    ['assert.h', '断言'], ['ctype.h', '字符分类'], ['errno.h', '错误码'], ['float.h', '浮点限制'],
    ['limits.h', '整数限制'], ['locale.h', '本地化'], ['math.h', '数学函数'], ['setjmp.h', '非局部跳转'],
    ['signal.h', '信号'], ['stdarg.h', '可变参数'], ['stddef.h', '标准定义'], ['stdio.h', '标准输入输出'],
    ['stdlib.h', '通用工具'], ['string.h', '字符串'], ['time.h', '时间'], ['stdint.h', '定宽整数'],
    ['inttypes.h', '整数格式'], ['stdbool.h', '布尔类型'], ['stdalign.h', '对齐'], ['stdatomic.h', '原子操作'],
    ['threads.h', '线程'], ['uchar.h', 'Unicode 字符'], ['wchar.h', '宽字符'], ['wctype.h', '宽字符分类'],
    ['unistd.h', 'POSIX 系统调用'], ['fcntl.h', '文件控制'], ['sys/types.h', '系统类型'], ['sys/stat.h', '文件状态'],
    ['sys/time.h', '时间'], ['dirent.h', '目录'], ['pthread.h', '线程'], ['sys/socket.h', '套接字'],
    ['netinet/in.h', '网络地址'], ['arpa/inet.h', '网络字节序']
  ];
  const CPP_HEADERS = [
    ['iostream', '输入输出流'], ['iomanip', '格式化输出'], ['fstream', '文件流'], ['sstream', '字符串流'],
    ['string', '字符串'], ['string_view', '只读字符串视图'], ['vector', '动态数组'], ['array', '固定数组'],
    ['deque', '双端队列'], ['list', '双向链表'], ['forward_list', '单向链表'], ['stack', '栈'],
    ['queue', '队列'], ['set', '有序集合'], ['multiset', '可重集合'], ['map', '有序映射'],
    ['multimap', '可重映射'], ['unordered_set', '哈希集合'], ['unordered_map', '哈希映射'],
    ['unordered_multiset', '可重哈希集合'], ['unordered_multimap', '可重哈希映射'], ['bitset', '位集'],
    ['algorithm', '算法'], ['numeric', '数值算法'], ['functional', '函数对象'], ['utility', '工具'],
    ['tuple', '多元组'], ['memory', '智能指针与内存'], ['cmath', 'C++ 数学'], ['cstdio', 'C 输入输出'],
    ['cstdlib', 'C 通用工具'], ['cstring', 'C 字符串'], ['cctype', 'C 字符分类'], ['climits', '整数限制'],
    ['cstdint', '定宽整数'], ['chrono', '时间'], ['random', '随机数'], ['thread', '线程'],
    ['mutex', '互斥量'], ['atomic', '原子类型'], ['regex', '正则表达式'], ['complex', '复数'],
    ['valarray', '数值数组'], ['type_traits', '类型特征'], ['limits', '数值限制'], ['stdexcept', '异常'],
    ['cassert', '断言'], ['optional', '可选值'], ['variant', '类型安全联合体'], ['any', '任意类型'],
    ['span', '连续视图'], ['ranges', '范围库'], ['bit', '位操作'], ['concepts', '概念']
  ];
  const OBJC_HEADERS = [
    ['Foundation/Foundation.h', 'Foundation 基础框架'], ['UIKit/UIKit.h', 'iOS UI 框架'],
    ['AppKit/AppKit.h', 'macOS UI 框架'], ['Cocoa/Cocoa.h', 'macOS Cocoa 框架'],
    ['objc/objc.h', 'Objective-C 基础类型'], ['objc/runtime.h', 'Objective-C 运行时'],
    ['objc/message.h', '消息发送'], ['stdio.h', '标准输入输出'], ['stdlib.h', '通用工具'],
    ['string.h', '字符串'], ['math.h', '数学'], ['stdint.h', '定宽整数'], ['stdbool.h', '布尔类型'],
    ['unistd.h', 'POSIX 系统调用'], ['pthread.h', '线程']
  ];
  const CSHARP_KEYWORDS = [
    'abstract', 'as', 'base', 'bool', 'break', 'byte', 'case', 'catch', 'char', 'checked', 'class',
    'const', 'continue', 'decimal', 'default', 'delegate', 'do', 'double', 'else', 'enum', 'event',
    'explicit', 'extern', 'false', 'finally', 'fixed', 'float', 'for', 'foreach', 'goto', 'if',
    'implicit', 'in', 'int', 'interface', 'internal', 'is', 'lock', 'long', 'namespace', 'new',
    'null', 'object', 'operator', 'out', 'override', 'params', 'private', 'protected', 'public',
    'readonly', 'ref', 'return', 'sbyte', 'sealed', 'short', 'sizeof', 'stackalloc', 'static',
    'string', 'struct', 'switch', 'this', 'throw', 'true', 'try', 'typeof', 'uint', 'ulong',
    'unchecked', 'unsafe', 'ushort', 'using', 'virtual', 'void', 'volatile', 'while', 'async',
    'await', 'var', 'record', 'init', 'with', 'required'
  ];
  const CSHARP_COMPLETE = [
    ['Console', '控制台输入输出'], ['Math', '数学函数'], ['Array', '数组工具'], ['List', '动态数组'],
    ['Dictionary', '键值映射'], ['HashSet', '哈希集合'], ['Queue', '队列'], ['Stack', '栈'],
    ['StringBuilder', '可变字符串'], ['Convert', '类型转换'], ['Enumerable', 'LINQ 查询'],
    ['Task', '异步任务'], ['String', '字符串'], ['Int32', '32 位整数'], ['Int64', '64 位整数'],
    ['Double', '双精度浮点'], ['Decimal', '高精度小数'], ['Boolean', '布尔'], ['Char', '字符'],
    ['ReadLine', '读取一行'], ['WriteLine', '输出并换行'], ['Write', '输出'], ['Parse', '字符串转值'],
    ['TryParse', '安全转换'], ['ToString', '转为字符串'], ['Length', '长度'], ['Sort', '排序'],
    ['BinarySearch', '二分查找'], ['Range', '范围'], ['Select', '投影'], ['Where', '过滤'],
    ['Any', '是否存在'], ['All', '是否全部'], ['Sum', '求和'], ['Max', '最大值'], ['Min', '最小值'],
    ['OrderBy', '排序'], ['ToList', '转列表'], ['Add', '添加'], ['Remove', '删除'], ['Contains', '包含'],
    ['TryGetValue', '尝试读取'], ['Push', '入栈'], ['Pop', '出栈'], ['Peek', '查看顶部']
  ];
  const RUST_KEYWORDS = [
    'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum', 'extern',
    'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut', 'pub',
    'ref', 'return', 'self', 'Self', 'static', 'struct', 'super', 'trait', 'true', 'type', 'unsafe',
    'use', 'where', 'while', 'yield'
  ];
  const RUST_COMPLETE = [
    ['i32', '32 位有符号整数'], ['i64', '64 位有符号整数'], ['u32', '32 位无符号整数'],
    ['u64', '64 位无符号整数'], ['usize', '指针大小无符号整数'], ['isize', '指针大小有符号整数'],
    ['f32', '单精度浮点'], ['f64', '双精度浮点'], ['bool', '布尔'], ['char', '字符'],
    ['String', '字符串'], ['Vec', '动态数组'], ['HashMap', '哈希映射'], ['HashSet', '哈希集合'],
    ['BTreeMap', '有序映射'], ['BTreeSet', '有序集合'], ['Option', '可选值'], ['Result', '结果'],
    ['Box', '堆分配'], ['Rc', '引用计数'], ['Arc', '原子引用计数'], ['println!', '输出并换行'],
    ['print!', '输出'], ['eprintln!', '错误输出'], ['format!', '格式化字符串'], ['vec!', '创建向量'],
    ['push', '追加元素'], ['pop', '弹出元素'], ['len', '长度'], ['is_empty', '是否为空'],
    ['iter', '迭代器'], ['collect', '收集'], ['map', '映射'], ['filter', '过滤'], ['sum', '求和'],
    ['min', '最小值'], ['max', '最大值'], ['sort', '排序'], ['sort_by', '自定义排序'],
    ['binary_search', '二分查找'], ['contains', '包含'], ['insert', '插入'], ['remove', '删除'],
    ['get', '读取'], ['unwrap', '取出或 panic'], ['expect', '取出或报错'], ['parse', '解析'],
    ['to_string', '转字符串']
  ];
  const JS_KEYWORDS = [
    'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'switch',
    'case', 'break', 'continue', 'class', 'extends', 'new', 'this', 'try', 'catch', 'finally',
    'throw', 'async', 'await', 'import', 'export', 'from', 'default', 'typeof', 'instanceof',
    'in', 'of', 'null', 'undefined', 'true', 'false', 'static', 'yield', 'delete', 'void'
  ];
  const JS_COMPLETE = [
    ['Array', '数组'], ['Object', '对象'], ['String', '字符串'], ['Number', '数字'], ['Boolean', '布尔'],
    ['Map', '映射'], ['Set', '集合'], ['Promise', '异步 Promise'], ['Date', '日期'], ['RegExp', '正则'],
    ['Math', '数学'], ['JSON', 'JSON 编解码'], ['console', '控制台'], ['length', '长度'],
    ['push', '尾部添加'], ['pop', '尾部删除'], ['shift', '头部删除'], ['unshift', '头部添加'],
    ['slice', '截取'], ['splice', '删除/插入'], ['map', '映射'], ['filter', '过滤'], ['reduce', '归约'],
    ['forEach', '遍历'], ['find', '查找'], ['findIndex', '查找索引'], ['includes', '包含'],
    ['indexOf', '索引'], ['join', '连接'], ['split', '切分'], ['sort', '排序'], ['reverse', '反转'],
    ['concat', '拼接'], ['toString', '转字符串'], ['parseInt', '解析整数'], ['parseFloat', '解析浮点'],
    ['isNaN', '是否 NaN'], ['setTimeout', '延时执行'], ['addEventListener', '监听事件'],
    ['querySelector', '查询元素'], ['getElementById', '按 ID 查询']
  ];
  const OBJC_KEYWORDS = [
    '@interface', '@implementation', '@end', '@property', '@synthesize', '@dynamic', '@protocol',
    '@optional', '@required', '@public', '@private', '@protected', '@try', '@catch', '@finally',
    '@throw', '@selector', '@encode', '@synchronize', 'id', 'instancetype', 'BOOL', 'SEL', 'Class',
    'NSInteger', 'NSUInteger', 'CGFloat', 'YES', 'NO', 'nil', 'NULL'
  ];
  const OBJC_COMPLETE = [
    ['NSString', '字符串'], ['NSMutableString', '可变字符串'], ['NSArray', '数组'],
    ['NSMutableArray', '可变数组'], ['NSDictionary', '字典'], ['NSMutableDictionary', '可变字典'],
    ['NSSet', '集合'], ['NSMutableSet', '可变集合'], ['NSNumber', '数字包装'], ['NSObject', '基类'],
    ['NSLog', '日志输出'], ['alloc', '分配对象'], ['init', '初始化对象'], ['new', '创建对象'],
    ['copy', '复制对象'], ['mutableCopy', '可变复制'], ['retain', '增加引用'], ['release', '释放对象'],
    ['autorelease', '自动释放'], ['strong', '强引用'], ['weak', '弱引用'], ['assign', '赋值'],
    ['nonatomic', '非原子'], ['atomic', '原子'], ['readwrite', '可读写'], ['readonly', '只读'],
    ['getter', '读取方法'], ['setter', '设置方法'], ['length', '长度'], ['count', '元素个数'],
    ['objectAtIndex', '按下标读取'], ['addObject', '添加对象'], ['removeObject', '删除对象'],
    ['objectForKey', '按键读取'], ['setObject', '设置键值'], ['containsObject', '是否包含']
  ];
  const KOTLIN_KEYWORDS = [
    'fun', 'val', 'var', 'class', 'object', 'interface', 'data', 'sealed', 'enum', 'companion',
    'init', 'constructor', 'by', 'lazy', 'lateinit', 'open', 'override', 'abstract', 'final',
    'private', 'protected', 'public', 'internal', 'package', 'import', 'return', 'if', 'else',
    'when', 'for', 'while', 'do', 'try', 'catch', 'finally', 'throw', 'is', 'as', 'in', 'out',
    'where', 'typealias', 'this', 'super', 'null', 'true', 'false'
  ];
  const KOTLIN_COMPLETE = [
    ['Int', '整数'], ['Long', '长整数'], ['Short', '短整数'], ['Byte', '字节'], ['Float', '单精度浮点'],
    ['Double', '双精度浮点'], ['Boolean', '布尔'], ['Char', '字符'], ['String', '字符串'],
    ['Array', '数组'], ['List', '列表'], ['MutableList', '可变列表'], ['Set', '集合'],
    ['MutableSet', '可变集合'], ['Map', '映射'], ['MutableMap', '可变映射'], ['Pair', '二元组'],
    ['Triple', '三元组'], ['Sequence', '序列'], ['Result', '结果'], ['println', '输出并换行'],
    ['print', '输出'], ['readLine', '读取一行'], ['listOf', '创建列表'], ['mutableListOf', '创建可变列表'],
    ['mapOf', '创建映射'], ['mutableMapOf', '创建可变映射'], ['setOf', '创建集合'], ['arrayOf', '创建数组'],
    ['forEach', '遍历'], ['map', '映射'], ['filter', '过滤'], ['fold', '折叠'], ['reduce', '归约'],
    ['sorted', '排序'], ['sortedBy', '按字段排序'], ['sum', '求和'], ['minOrNull', '最小值'],
    ['maxOrNull', '最大值'], ['first', '首元素'], ['last', '末元素'], ['contains', '包含'],
    ['indexOf', '索引'], ['joinToString', '连接字符串'], ['toInt', '转整数'], ['toLong', '转长整数'],
    ['toString', '转字符串'], ['let', '作用域函数'], ['also', '附加操作'], ['apply', '配置对象']
  ];
  const C_SNIPPETS = [
    ['#include <stdio.h>', '标准输入输出头文件', 'snippet'],
    ['#include <stdlib.h>', '标准库头文件', 'snippet'],
    ['#include <string.h>', '字符串头文件', 'snippet'],
    ['#include <math.h>', '数学头文件', 'snippet'],
    ['int main(void) {', '主函数模板', 'snippet'],
    ['for (int i = 0; i < n; i++) {', '计数循环模板', 'snippet'],
    ['while (scanf("%d", &x) != EOF) {', '循环读入直到文件结束', 'snippet'],
    ['scanf("%d", &x);', '读取一个整数', 'snippet'],
    ['printf("%d\\n", x);', '输出一个整数', 'snippet'],
    ['long long ans = 0;', '64 位答案变量', 'snippet']
  ];

  const PY_SNIPPETS = [
    ['def main():', '主函数模板', 'snippet'],
    ['if __name__ == "__main__":', '脚本入口判断', 'snippet'],
    ['sys.stdin.read().split()', '一次读入全部输入', 'snippet'],
    ['for i in range(n):', '计数循环模板', 'snippet'],
    ['for i, v in enumerate(a):', '带下标遍历', 'snippet'],
    ['try:', '异常处理模板', 'snippet'],
    ['with open("in.txt", encoding="utf-8") as f:', '文件读取模板', 'snippet'],
    ['ans = 0', '答案变量', 'snippet']
  ];

  const JAVA_SNIPPETS = [
    ['public class Main {', '主类模板', 'snippet'],
    ['public static void main(String[] args) {', '主方法模板', 'snippet'],
    ['Scanner sc = new Scanner(System.in);', '标准输入扫描器', 'snippet'],
    ['System.out.println();', '输出并换行', 'snippet'],
    ['for (int i = 0; i < n; i++) {', '计数循环模板', 'snippet'],
    ['long ans = 0;', '64 位答案变量', 'snippet'],
    ['StringBuilder sb = new StringBuilder();', '可变字符串模板', 'snippet'],
    ['sb.append(x).append("\\n");', '追加内容并换行', 'snippet']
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

  const C_ALL_KEYWORDS = Array.from(new Set([...C_KEYWORDS, ...CPP_EXTRA, ...CPP_TYPES, ...C_TYPES_EXTRA, ...C_CONSTANTS.map((x) => x[0]), 'cin', 'cout', 'cerr', 'endl']));
  const KW_RE_C = alt(C_ALL_KEYWORDS);

  const REGEX_CACHE = {};

  function getHighlightSpec(lang) {
    if (REGEX_CACHE[lang]) return REGEX_CACHE[lang];
    let spec;
    if (lang === 'c' || lang === 'cpp' || lang === 'c_clang' || lang === 'cpp_clang' || lang === 'java') {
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
    } else if (lang === 'go') {
      const parts = [
        { re: '(\\/\\/[^\\n]*)', cls: 'com' },
        { re: '(\\/\\*[\\s\\S]*?\\*\\/)', cls: 'com' },
        { re: '(`[^`]*`|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\')', cls: 'str' },
        { re: '(\\b(?:0[xX][0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b)', cls: 'num' },
        { re: '(\\b(?:' + alt(GO_KEYWORDS) + ')\\b)', cls: 'kw' },
        { re: '(\\b[A-Za-z_]\\w*(?=\\s*\\())', cls: 'fn' }
      ];
      spec = {
        re: new RegExp(parts.map((x) => x.re).join('|'), 'gm'),
        classes: parts.map((x) => x.cls),
        typeSet: new Set(GO_KEYWORDS.filter((x) => /^(bool|byte|complex|error|float|int|rune|string|uint)/.test(x))),
        ctlSet: new Set(['break', 'case', 'continue', 'default', 'defer', 'else', 'fallthrough', 'for', 'go', 'goto', 'if', 'range', 'return', 'select', 'switch'])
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
    if (lang === 'c' || lang === 'c_clang') {
      for (const w of C_KEYWORDS) add(w, HINTS[w] || '关键字', 'kw');
      for (const [n, h] of C_FUNCS) add(n, h, 'fn');
      for (const [n, h] of C_FUNCS_EXTRA) add(n, h, 'fn');
      for (const n of C_TYPES) add(n, 'C 类型', 'type');
      for (const n of C_TYPES_EXTRA) add(n, 'C 标准整数 / 库类型', 'type');
      for (const [n, h] of C_CONSTANTS) add(n, h, 'type');
      for (const [n, h, k] of C_SNIPPETS) add(n, h, k || 'snippet');
      for (const [n, h] of C_HEADERS) add('#include <' + n + '>', h + ' 头文件', 'snippet');
      add('main', '程序入口函数', 'fn');
    } else if (lang === 'cpp' || lang === 'cpp_clang') {
      for (const w of C_ALL_KEYWORDS) add(w, HINTS[w] || '关键字 / 类型', 'kw');
      for (const n of C_TYPES) add(n, 'C 类型', 'type');
      for (const n of C_TYPES_EXTRA) add(n, 'C 标准整数 / 库类型', 'type');
      for (const [n, h] of C_FUNCS) add(n, h, 'fn');
      for (const [n, h] of C_FUNCS_EXTRA) add(n, h, 'fn');
      for (const [n, h] of C_CONSTANTS) add(n, h, 'type');
      for (const [n, h] of CPP_STL) add(n, h, 'fn');
      for (const [n, h] of CPP_STL_EXTRA) add(n, h, 'fn');
      for (const [n, h, k] of CPP_SNIPPETS) add(n, h, k || 'snippet');
      for (const [n, h, k] of CPP_SNIPPETS_EXTRA) add(n, h, k || 'snippet');
      for (const [n, h] of C_HEADERS) add('#include <' + n + '>', h + ' 头文件', 'snippet');
      for (const [n, h] of CPP_HEADERS) add('#include <' + n + '>', h + ' 头文件', 'snippet');
      add('main', '程序入口函数', 'fn');
    } else if (lang === 'python' || lang === 'pypy3') {
      for (const w of PY_KEYWORDS) add(w, HINTS[w] || '关键字', 'kw');
      for (const [n, h] of PY_BUILTINS) add(n, h, 'fn');
      for (const [n, h] of PY_BUILTINS_EXTRA) add(n, h, 'fn');
      for (const [n, h] of PY_METHODS) add(n, h, 'fn');
      for (const [n, h] of PY_METHODS_EXTRA) add(n, h, 'fn');
      for (const [n, h, k] of PY_SNIPPETS) add(n, h, k || 'snippet');
      add('self', '实例自身引用', 'var');
      add('__name__', '模块名', 'var');
    } else if (lang === 'java') {
      for (const w of JAVA_KEYWORDS) add(w, HINTS[w] || '关键字', 'kw');
      for (const w of JAVA_TYPES) add(w, 'Java 类型', 'type');
      for (const [n, h] of JAVA_COMPLETE) add(n, h, 'fn');
      for (const [n, h] of JAVA_COMPLETE_EXTRA) add(n, h, 'fn');
      for (const [n, h, k] of JAVA_SNIPPETS) add(n, h, k || 'snippet');
      add('main', '程序入口方法', 'fn');
    } else if (lang === 'go') {
      for (const w of GO_KEYWORDS) add(w, HINTS[w] || '关键字 / 预定义标识符', 'kw');
      for (const [n, h, k] of GO_COMPLETE) add(n, h, k || 'fn');
      add('main', '程序入口函数', 'fn');
    } else if (lang === 'csharp') {
      for (const w of CSHARP_KEYWORDS) add(w, 'C# 关键字', 'kw');
      for (const [n, h] of CSHARP_COMPLETE) add(n, h, 'fn');
      add('Main', '程序入口方法', 'fn');
      add('Console.ReadLine()', '读取一行', 'snippet');
      add('Console.WriteLine()', '输出并换行', 'snippet');
    } else if (lang === 'rust') {
      for (const w of RUST_KEYWORDS) add(w, 'Rust 关键字', 'kw');
      for (const [n, h] of RUST_COMPLETE) add(n, h, 'fn');
      add('fn main() {', '主函数模板', 'snippet');
      add('let mut ', '可变变量声明', 'snippet');
      add('match ', '模式匹配', 'snippet');
    } else if (lang === 'javascript') {
      for (const w of JS_KEYWORDS) add(w, 'JavaScript 关键字', 'kw');
      for (const [n, h] of JS_COMPLETE) add(n, h, 'fn');
      add('function ', '函数声明', 'snippet');
      add('console.log()', '输出到控制台', 'snippet');
      add('const ', '常量声明', 'snippet');
      add('let ', '块级变量声明', 'snippet');
    } else if (lang === 'objc') {
      for (const w of OBJC_KEYWORDS) add(w, 'Objective-C 关键字 / 类型', 'kw');
      for (const [n, h] of OBJC_COMPLETE) add(n, h, 'fn');
      for (const [n, h] of C_HEADERS) add('#include <' + n + '>', h + ' 头文件', 'snippet');
      for (const [n, h] of OBJC_HEADERS) add('#import <' + n + '>', h, 'snippet');
      add('@interface ', '声明类', 'snippet');
      add('@implementation ', '实现类', 'snippet');
      add('@end', '结束声明 / 实现', 'snippet');
      add('int main(int argc, const char * argv[]) {', '主函数模板', 'snippet');
    } else if (lang === 'kotlin') {
      for (const w of KOTLIN_KEYWORDS) add(w, 'Kotlin 关键字', 'kw');
      for (const [n, h] of KOTLIN_COMPLETE) add(n, h, 'fn');
      add('fun main() {', '主函数模板', 'snippet');
      add('val ', '只读变量', 'snippet');
      add('var ', '可变变量', 'snippet');
      add('println()', '输出并换行', 'snippet');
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
  const BASE_PRIO = { snippet: 0, fn: 4, type: 5, var: 4, kw: 6 };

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
      return out.slice(0, 80);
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
    return out.slice(0, 80);
  }

  /* ---------------- 编辑器 ---------------- */

  function create(container, opts) {
    opts = opts || {};
    const state = {
      lang: opts.lang || 'cpp',
      fontSize: Math.max(11, Math.min(24, Math.round(Number(opts.fontSize) || 13))),
      tabSize: Math.max(1, Math.min(8, Math.round(Number(opts.tabSize) || 4))),
      mode: ['default', 'vim', 'emacs'].indexOf(opts.mode) >= 0 ? opts.mode : 'default',
      vimInsert: true,
      vimLast: '',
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
    root.style.setProperty('--ed-tab-size', state.tabSize);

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

    function setTabSize(size) {
      state.tabSize = Math.max(1, Math.min(8, Math.round(Number(size) || 4)));
      root.style.setProperty('--ed-tab-size', state.tabSize);
      sync();
    }

    function setEditMode(mode) {
      state.mode = ['default', 'vim', 'emacs'].indexOf(mode) >= 0 ? mode : 'default';
      state.vimInsert = true;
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
      const hash = explicit && (state.lang === 'cpp' || state.lang === 'cpp_clang') && /#$/.test(before);
      const wm = /[A-Za-z_$][\w$]*$/.exec(before);
      const word = hash ? '#' : (wm ? wm[0] : '');
      const index = buildIndex(ta.value, state.lang);
      const ctx = hash ? null : memberContext(before);
      let members = ctx ? membersOf(index, ctx.receiver) : null;
      const base = completionBase(state.lang);
      // 命名空间 / 模块的点号补全：sys.、fmt.、std::、System. 等从完整候选名
      // 中拆出成员，避免把 sys.stdin 再次拼成 sys.sys.stdin。
      if (ctx && (!members || !members.length)) {
        const prefix = ctx.receiver + (ctx.op === '::' ? '::' : '.');
        const derived = base
          .filter((x) => x.label.startsWith(prefix) && x.label.length > prefix.length)
          .map((x) => ({ label: x.label.slice(prefix.length), hint: x.hint, kind: x.kind || 'fn' }));
        if (derived.length) members = derived;
      }
      if (!word && !members && !explicit) { closePopup(); return; }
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
      if (/[{(]\s*$/.test(trimmed)) extra = ' '.repeat(state.tabSize);
      else if (state.lang === 'python' && /:\s*$/.test(trimmed) && !/^\s*#/.test(before)) extra = ' '.repeat(state.tabSize);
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
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const lineEnd = val.indexOf('\n', start);
        const line = val.slice(lineStart, lineEnd < 0 ? val.length : lineEnd);
        const lead = (/^[ \t]*/.exec(line) || [''])[0];
        // 行首按 Tab：直接跳到本行第一个非空白字符（JetBrains / VS Code 行为）
        if (start === lineStart && lead.length) {
          ta.setSelectionRange(lineStart + lead.length, lineStart + lead.length);
          closePopup();
          return;
        }
        // 在行首缩进区内按 Tab：对齐到下一个 4 空格制表位，而不是无脑插 4 个
        if (start > lineStart && /^[ \t]+$/.test(line.slice(0, start - lineStart))) {
          const col = start - lineStart;
          const next = Math.floor(col / state.tabSize + 1) * state.tabSize;
          replaceRange(start, start, ' '.repeat(next - col));
          return;
        }
        replaceRange(start, start, ' '.repeat(state.tabSize));
        return;
      }
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      let lineEnd = val.indexOf('\n', end);
      if (lineEnd === -1) lineEnd = val.length;
      const block = val.slice(lineStart, lineEnd);
      let newBlock;
      if (!outdent) {
        newBlock = block.split('\n').map((l) => ' '.repeat(state.tabSize) + l).join('\n');
        replaceRange(lineStart, lineEnd, newBlock);
        ta.setSelectionRange(start + state.tabSize, end + state.tabSize);
      } else {
        newBlock = block.split('\n').map((l) => l.replace(new RegExp('^ {1,' + state.tabSize + '}'), '')).join('\n');
        replaceRange(lineStart, lineEnd, newBlock);
        ta.setSelectionRange(Math.max(lineStart, start - state.tabSize), Math.max(lineStart, end - state.tabSize));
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

    function lineBounds(pos) {
      const start = ta.value.lastIndexOf('\n', pos - 1) + 1;
      let end = ta.value.indexOf('\n', pos);
      if (end < 0) end = ta.value.length;
      return { start: start, end: end };
    }

    function vimNormal(e) {
      const k = e.key;
      const pos = ta.selectionStart;
      const b = lineBounds(pos);
      if (k === 'i') { state.vimInsert = true; e.preventDefault(); return; }
      if (k === 'a') { state.vimInsert = true; ta.setSelectionRange(Math.min(pos + 1, ta.value.length), Math.min(pos + 1, ta.value.length)); e.preventDefault(); return; }
      if (k === 'h' || k === 'l' || k === 'j' || k === 'k') {
        e.preventDefault();
        let next = pos;
        if (k === 'h') next = Math.max(0, pos - 1);
        if (k === 'l') next = Math.min(ta.value.length, pos + 1);
        if (k === 'j') next = Math.min(ta.value.length, b.end + 1 + Math.min(pos - b.start, ta.value.length - b.end - 1));
        if (k === 'k') { const prev = ta.value.lastIndexOf('\n', b.start - 2) + 1; const prevEnd = b.start - 1; next = Math.max(prev, prev + Math.min(pos - b.start, prevEnd - prev)); }
        ta.setSelectionRange(next, next); return;
      }
      if (k === '0') { e.preventDefault(); ta.setSelectionRange(b.start, b.start); return; }
      if (k === '$') { e.preventDefault(); ta.setSelectionRange(b.end, b.end); return; }
      if (k === 'x') { e.preventDefault(); if (pos < ta.value.length) replaceRange(pos, pos + 1, ''); return; }
      if (k === 'd' && state.vimLast === 'd') { e.preventDefault(); const end = Math.min(ta.value.length, b.end + 1); replaceRange(b.start, end, ''); ta.setSelectionRange(b.start, b.start); state.vimLast = ''; return; }
      if (k === 'd') { e.preventDefault(); state.vimLast = 'd'; return; }
      if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) e.preventDefault();
    }

    function emacsKey(e) {
      if (!e.ctrlKey || e.metaKey || e.altKey) return false;
      const pos = ta.selectionStart;
      const b = lineBounds(pos);
      const k = String(e.key).toLowerCase();
      if (k === 'a') { e.preventDefault(); ta.setSelectionRange(b.start, b.start); return true; }
      if (k === 'e') { e.preventDefault(); ta.setSelectionRange(b.end, b.end); return true; }
      if (k === 'f') { e.preventDefault(); ta.setSelectionRange(Math.min(ta.value.length, pos + 1), Math.min(ta.value.length, pos + 1)); return true; }
      if (k === 'b') { e.preventDefault(); ta.setSelectionRange(Math.max(0, pos - 1), Math.max(0, pos - 1)); return true; }
      if (k === 'n') { e.preventDefault(); const next = Math.min(ta.value.length, b.end + 1); ta.setSelectionRange(next, next); return true; }
      if (k === 'p') { e.preventDefault(); const prev = Math.max(0, b.start - 1); ta.setSelectionRange(prev, prev); return true; }
      if (k === 'd' && pos < ta.value.length) { e.preventDefault(); replaceRange(pos, pos + 1, ''); return true; }
      if (k === 'k') { e.preventDefault(); replaceRange(pos, b.end, ''); return true; }
      return false;
    }

    ta.addEventListener('keydown', (e) => {
      if (state.mode === 'emacs' && emacsKey(e)) return;
      if (state.mode === 'vim') {
        if (e.key === 'Escape') { e.preventDefault(); state.vimInsert = false; closePopup(); return; }
        if (!state.vimInsert) { vimNormal(e); return; }
      }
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
        const lineStart = ta.value.lastIndexOf('\n', pos - 1) + 1;
        const lead = ta.value.slice(lineStart, pos);
        // 只删缩进时按 4 空格对齐删除，避免把一个大括号层级拆成 3 空格
        if (lead.length && /^ +$/.test(lead)) {
          e.preventDefault();
          const remove = lead.length % state.tabSize === 0 ? Math.min(state.tabSize, lead.length) : lead.length % state.tabSize;
          ta.setSelectionRange(pos - remove, pos);
          try { document.execCommand('delete'); } catch (err) { /* ignore */ }
          sync();
          closePopup();
          return;
        }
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
      if (e.data === '#' && (state.lang === 'cpp' || state.lang === 'cpp_clang')) {
        maybeComplete(true);
      } else if (e.data && /^[A-Za-z_$]$/.test(e.data)) {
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

    /* ---- 大纲（VS Code / JetBrains 风格） ---- */
    function outline() {
      const lines = ta.value.split('\n');
      const items = [];
      function add(name, kind, line, depth, detail) {
        items.push({ name: name, kind: kind, line: line, depth: depth, detail: detail || '' });
      }
      function braceDelta(line) {
        let n = 0, quote = '', esc = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (quote) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === quote) quote = '';
            continue;
          }
          if (ch === '"' || ch === "'") { quote = ch; continue; }
          if (ch === '/' && line[i + 1] === '/') break;
          if (ch === '{') n++;
          else if (ch === '}') n--;
        }
        return n;
      }
      const skipLine = /^\s*(?:\/\/|\/\*|\*|#|using\b|typedef\b|return\b|if\b|else\b|for\b|while\b|switch\b|case\b|default\s*:|do\b|try\b|catch\b|break\b|continue\b|goto\b|throw\b|delete\b|new\b|sizeof\b|decltype\b|static_assert\b|public\s*:|private\s*:|protected\s*:|@)/;
      if (state.lang === 'python') {
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const indent = (/^[ \t]*/.exec(line) || [''])[0].replace(/\t/g, '    ').length;
          let m = /^(\s*)class\s+([A-Za-z_]\w*)/.exec(line);
          if (m) { add(m[2], 'class', i + 1, Math.floor(indent / 4), 'class'); continue; }
          m = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(line);
          if (m) { add(m[2], 'function', i + 1, Math.floor(indent / 4), '(' + m[3].replace(/\s+/g, ' ').trim() + ')'); continue; }
          m = /^([A-Za-z_]\w*)\s*=\s*/.exec(line);
          if (m && indent === 0) add(m[1], 'variable', i + 1, 0, '');
        }
        return items;
      }
      if (state.lang === 'go') {
        let depth = 0;
        const scopes = [];
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          while (scopes.length && scopes[scopes.length - 1] > depth) scopes.pop();
          let m = /^\s*type\s+([A-Za-z_]\w*)\s+(struct|interface)\s*\{/.exec(line);
          if (m) {
            add(m[1], m[2] === 'interface' ? 'interface' : 'struct', i + 1, scopes.length, m[2]);
            scopes.push(depth + 1); depth += braceDelta(line); continue;
          }
          m = /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(([^)]*)\)/.exec(line);
          if (m) {
            add(m[1], 'function', i + 1, scopes.length, '(' + m[2].trim() + ')');
            if (line.indexOf('{') >= 0) { scopes.push(depth + 1); }
            depth += braceDelta(line); continue;
          }
          m = /^\s*(var|const)\s+([A-Za-z_]\w*)\s+([\w.*\[\]]+)/.exec(line);
          if (m) { add(m[2], 'variable', i + 1, scopes.length, m[3]); depth += braceDelta(line); continue; }
          if (scopes.length) {
            m = /^\s*([A-Za-z_]\w*)\s+([\w.*\[\]]+)/.exec(line);
            if (m && !/^\s*(?:\/\/|#)/.test(line)) add(m[1], 'field', i + 1, scopes.length, m[2]);
          }
          depth += braceDelta(line);
        }
        return items;
      }
      const scopes = [];
      let braceDepth = 0;
      const ctl = new Set(['if', 'for', 'while', 'switch', 'catch', 'do', 'else', 'return', 'sizeof', 'new', 'delete']);
      const containerRe = /^\s*(namespace|class|struct|union|enum(?:\s+class)?)\s+([A-Za-z_]\w*)\b[^;{]*\{/;
      const funcRe = /^\s*(?:[\w:<>~*&\[\],\s]+\s+)?([~A-Za-z_]\w*(?:::[~A-Za-z_]\w*)?)\s*\(([^;{}]*)\)\s*(?:const\b|noexcept\b|override\b|final\b|mutable\b|throws\b[^;{]*|->\s*[^;{]+)*\s*\{?\s*$/;
      const varRe = /^\s*(?:(?:const|static|volatile|mutable|final|public|private|protected|readonly|transient|synchronized|unsigned|signed|long|short|extern)\s+)*([A-Za-z_]\w*(?:::\w+)*(?:<[^;=(){}]*>)?(?:\s*[*&])?)\s+([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*(?:=[^;]*)?;/;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        while (scopes.length && scopes[scopes.length - 1].contentDepth > braceDepth) scopes.pop();
        const current = scopes[scopes.length - 1] || null;
        const inFunction = scopes.some(function (s) { return s.kind === 'function'; });
        const base = scopes.length;
        if (!skipLine.test(line)) {
          let m = containerRe.exec(line);
          if (m) {
            const kind = m[1].indexOf('namespace') === 0 ? 'namespace' : m[1].indexOf('enum') === 0 ? 'enum' : m[1] === 'union' ? 'union' : m[1] === 'struct' ? 'struct' : 'class';
            add(m[2], kind, i + 1, base, m[1]);
            scopes.push({ kind: 'container', type: kind, name: m[2], contentDepth: braceDepth + 1 });
          } else {
            m = funcRe.exec(line);
            if (m && !ctl.has(m[1]) && !/^\s*(?:return|if|for|while|switch|catch|throw|sizeof|decltype)\b/.test(line)) {
              add(m[1], 'function', i + 1, base, '(' + m[2].replace(/\s+/g, ' ').trim() + ')');
              if (line.indexOf('{') >= 0) scopes.push({ kind: 'function', contentDepth: braceDepth + 1 });
            } else if (!inFunction) {
              m = varRe.exec(line);
              if (m) {
                const isField = current && current.kind === 'container' && ['class', 'struct', 'union', 'enum'].indexOf(current.type) >= 0;
                add(m[2], isField ? 'field' : 'variable', i + 1, base, m[1].trim());
              }
            }
          }
        }
        braceDepth += braceDelta(line);
      }
      return items;
    }

    function jumpToLine(lineNumber) {
      const n = Math.max(1, Math.min(lineCount(), Math.floor(Number(lineNumber) || 1)));
      let offset = 0;
      let cur = 1;
      while (cur < n) {
        const idx = ta.value.indexOf('\n', offset);
        if (idx < 0) break;
        offset = idx + 1;
        cur++;
      }
      const end = ta.value.indexOf('\n', offset);
      const lineText = ta.value.slice(offset, end < 0 ? ta.value.length : end);
      const lead = (/^[ \t]*/.exec(lineText) || [''])[0].length;
      const pos = offset + lead;
      ta.focus();
      ta.setSelectionRange(pos, pos);
      sync();
      closePopup();
    }

    sync();

    return {
      root,
      getValue,
      setValue,
      setLang,
      setFontSize,
      setTabSize,
      setEditMode,
      focus,
      closePopup,
      element: ta,
      outline,
      jumpToLine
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
