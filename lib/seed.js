// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * 仓库内置种子。首次启动、旧默认题库升级以及离线版首次打开时使用。
 * 题库与题单放在独立 JSON 中，避免把大量题面和测试数据塞进逻辑代码。
 */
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

const BASE_PROBLEMS = require('./seed-problems.json');
const BASE_LISTS = require('./seed-lists.json');
const ALGORITHM_PROBLEMS = require('./seed-algorithm-problems.json');
const ALGORITHM_LISTS = require('./seed-algorithm-lists.json');
const SEED_PROBLEMS = BASE_PROBLEMS.concat(ALGORITHM_PROBLEMS);
const SEED_LISTS = BASE_LISTS.concat(ALGORITHM_LISTS);

/** 旧版内置题库的题号；只用于识别可安全替换的旧默认数据。 */
const LEGACY_SEED_IDS = ['L0001', 'L0002', 'L0003', 'L0004', 'L0005'];

/** 种子版本写入 data/config.json，防止每次启动重复合并或恢复已删除题目。 */
const SEED_VERSION = '2026-12-17-algorithm-40';

module.exports = {
  DEFAULT_TEMPLATES,
  SEED_PROBLEMS,
  SEED_LISTS,
  LEGACY_SEED_IDS,
  SEED_VERSION
};