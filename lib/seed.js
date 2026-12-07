'use strict';

const DEFAULT_TEMPLATES = {
  c: [
    '#include <stdio.h>',
    '',
    'int main(void) {',
    '    ',
    '    return 0;',
    '}',
    ''
  ].join('\n'),
  cpp: [
    '#include <bits/stdc++.h>',
    'using namespace std;',
    '',
    'int main() {',
    '    ios::sync_with_stdio(false);',
    '    cin.tie(nullptr);',
    '    ',
    '    return 0;',
    '}',
    ''
  ].join('\n'),
  python: [
    'import sys',
    '',
    'def main():',
    '    data = sys.stdin.read().split()',
    '    ',
    '',
    'if __name__ == "__main__":',
    '    main()',
    ''
  ].join('\n'),
  java: [
    'import java.util.*;',
    '',
    'public class Main {',
    '    public static void main(String[] args) {',
    '        Scanner sc = new Scanner(System.in);',
    '        ',
    '    }',
    '}',
    ''
  ].join('\n')
};

const SEED_PROBLEMS = [
  {
    id: 'L0001',
    title: 'A+B Problem',
    source: '本地题库',
    difficulty: '入门',
    tags: ['基础', '模拟'],
    knowledge: ['输入输出', '整数运算'],
    description: [
      '# 题目描述',
      '',
      '输入两个整数 a 和 b，输出它们的和。',
      '',
      '> 这是 OJqACM 的示例题目，用于验证本地编译与判题环境是否正常。'
    ].join('\n'),
    inputFormat: '一行两个整数 a 和 b（-10^9 <= a, b <= 10^9），以空格分隔。',
    outputFormat: '一个整数，表示 a + b 的值。',
    hint: [
      '使用 scanf / cin / input() / Scanner 读取两个整数并输出它们的和。',
      '',
      '默认情况下，每行末尾多余的空格不影响判题结果，除非题目开启「严格比对」。'
    ].join('\n'),
    samples: [
      { input: '1 2', output: '3' },
      { input: '-5 7', output: '2' }
    ],
    tests: [
      { input: '1 2', output: '3', points: 25 },
      { input: '-5 7', output: '2', points: 25 },
      { input: '0 0', output: '0', points: 25 },
      { input: '1000000000 -1000000000', output: '0', points: 25 }
    ],
    timeLimit: 1000,
    memoryLimit: 256,
    strictOutput: false,
    origin: 'local'
  },
  {
    id: 'L0002',
    title: '数字反转',
    source: '本地题库',
    difficulty: '入门',
    tags: ['字符串', '数学'],
    knowledge: ['字符串处理', '数学'],
    description: [
      '# 题目描述',
      '',
      '给定一个整数 n，将它各位数字反转后输出。',
      '',
      '- 反转后需要去掉前导零，例如 1200 反转后为 21。',
      '- 如果 n 是负数，负号保留在最前面，例如 -120 反转后为 -21。',
      '- 0 反转后仍然是 0。'
    ].join('\n'),
    inputFormat: '一行一个整数 n（-10^9 <= n <= 10^9）。',
    outputFormat: '一个整数，表示反转后的结果。',
    hint: '可以先把数字当作字符串处理，或不断取模取出末位数字。',
    samples: [
      { input: '1200', output: '21' },
      { input: '-120', output: '-21' }
    ],
    tests: [
      { input: '1200', output: '21', points: 20 },
      { input: '-120', output: '-21', points: 20 },
      { input: '0', output: '0', points: 20 },
      { input: '1000000000', output: '1', points: 20 },
      { input: '-909', output: '-909', points: 20 }
    ],
    timeLimit: 1000,
    memoryLimit: 256,
    strictOutput: false,
    origin: 'local'
  },
  {
    id: 'L0003',
    title: '区间和',
    source: '本地题库',
    difficulty: '简单',
    tags: ['前缀和', '数组'],
    knowledge: ['前缀和', '数组', '算法优化'],
    description: [
      '# 题目描述',
      '',
      '给定长度为 n 的整数序列 a1, a2, ..., an，以及 q 次询问。',
      '',
      '每次询问给出 l 和 r（1 <= l <= r <= n），请输出 sum(ai) 对于 i = l..r 的值。',
      '',
      '## 数据范围',
      '',
      '- 1 <= n, q <= 100000',
      '- |ai| <= 10^9',
      '- 答案保证在 64 位整数范围内'
    ].join('\n'),
    inputFormat: [
      '第一行两个整数 n 和 q。',
      '第二行 n 个整数 a1 ... an。',
      '接下来 q 行，每行两个整数 l 和 r。'
    ].join('\n'),
    outputFormat: '共 q 行，每行一个整数表示对应区间和。',
    hint: '使用前缀和数组 pre[i] = pre[i-1] + ai，区间和为 pre[r] - pre[l-1]。',
    samples: [
      {
        input: ['5 3', '1 2 3 4 5', '1 5', '2 4', '3 3'].join('\n'),
        output: ['15', '9', '3'].join('\n')
      }
    ],
    tests: [
      {
        input: ['5 3', '1 2 3 4 5', '1 5', '2 4', '3 3'].join('\n'),
        output: ['15', '9', '3'].join('\n'),
        points: 40
      },
      {
        input: ['1 1', '-1000000000', '1 1'].join('\n'),
        output: '-1000000000',
        points: 30
      },
      {
        input: ['4 2', '10 -5 20 -30', '1 4', '2 3'].join('\n'),
        output: ['-5', '15'].join('\n'),
        points: 30
      }
    ],
    timeLimit: 1500,
    memoryLimit: 256,
    strictOutput: false,
    origin: 'local'
  },
  {
    id: 'L0004',
    title: '单词排序',
    source: '本地题库',
    difficulty: '简单',
    tags: ['排序', '字符串'],
    knowledge: ['排序', '字符串处理'],
    description: [
      '# 题目描述',
      '',
      '给定 n 个只由小写字母组成的单词，请按字典序升序输出它们，每行一个。',
      '',
      '相同的单词不需要去重。'
    ].join('\n'),
    inputFormat: '第一行一个整数 n（1 <= n <= 100000），接下来 n 行每行一个单词（长度不超过 20）。',
    outputFormat: '按字典序升序输出 n 行，每行一个单词。',
    hint: '直接使用语言内置的字符串排序即可。',
    samples: [
      {
        input: ['5', 'banana', 'apple', 'orange', 'apple', 'grape'].join('\n'),
        output: ['apple', 'apple', 'banana', 'grape', 'orange'].join('\n')
      }
    ],
    tests: [
      {
        input: ['5', 'banana', 'apple', 'orange', 'apple', 'grape'].join('\n'),
        output: ['apple', 'apple', 'banana', 'grape', 'orange'].join('\n'),
        points: 50
      },
      {
        input: ['3', 'z', 'a', 'm'].join('\n'),
        output: ['a', 'm', 'z'].join('\n'),
        points: 50
      }
    ],
    timeLimit: 1500,
    memoryLimit: 256,
    strictOutput: false,
    origin: 'local'
  },
  {
    id: 'L0005',
    title: 'Hello, OJqACM!',
    source: '本地题库',
    difficulty: '入门',
    tags: ['基础', '输出'],
    knowledge: ['输入输出'],
    description: [
      '# 题目描述',
      '',
      '这是一个最简单的输出题：输出一行文本。',
      '',
      '## 说明',
      '',
      'OJqACM 默认会忽略每行末尾多余的空格与行末多余的换行（除非题目开启严格比对），因此这道题可以用来观察判题对行末空格的宽容行为。'
    ].join('\n'),
    inputFormat: '没有输入。',
    outputFormat: '输出一行：Hello, OJqACM!',
    hint: '注意标点符号与大小写。',
    samples: [
      { input: '', output: 'Hello, OJqACM!' }
    ],
    tests: [
      { input: '', output: 'Hello, OJqACM!', points: 100 }
    ],
    timeLimit: 1000,
    memoryLimit: 128,
    strictOutput: false,
    origin: 'local'
  }
];

module.exports = { DEFAULT_TEMPLATES, SEED_PROBLEMS };
