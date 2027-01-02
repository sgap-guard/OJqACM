// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

'use strict';

/**
 * OJqACM 支持的编程语言元数据。
 *
 * required=true 的语言只用于界面提示（C/C++/Python 为必装）；
 * 其余语言只检测，不因为未安装而阻止服务启动。
 */
const LANGUAGES = {
  c: { name: 'C(gcc)', ext: 'c', required: true, timeMult: 1, pathKey: 'gcc', tools: ['gcc'], versionArgs: ['--version'] },
  cpp: { name: 'C++(g++)', ext: 'cpp', required: true, timeMult: 1, pathKey: 'gpp', tools: ['g++'], versionArgs: ['--version'] },
  c_clang: { name: 'C(clang)', ext: 'c', required: false, timeMult: 1, pathKey: 'clang', tools: ['clang'], versionArgs: ['--version'] },
  cpp_clang: { name: 'C++(clang++)', ext: 'cpp', required: false, timeMult: 1, pathKey: 'clangpp', tools: ['clang++'], versionArgs: ['--version'] },
  java: { name: 'Java', ext: 'java', required: false, timeMult: 2, pathKey: 'javac', tools: ['javac'], versionArgs: ['-version'] },
  python: { name: 'Python', ext: 'py', required: true, timeMult: 3, pathKey: 'python', tools: ['python3', 'python'], versionArgs: ['--version'] },
  pypy3: { name: 'PyPy3', ext: 'py', required: false, timeMult: 3, pathKey: 'pypy3', tools: ['pypy3'], versionArgs: ['--version'] },
  csharp: { name: 'C#', ext: 'cs', required: false, timeMult: 2, pathKey: 'dotnet', tools: ['dotnet'], versionArgs: ['--version'] },
  kotlin: { name: 'Kotlin', ext: 'kt', required: false, timeMult: 2, pathKey: 'kotlinc', tools: ['kotlinc'], versionArgs: ['-version'] },
  scala: { name: 'Scala', ext: 'scala', required: false, timeMult: 2, pathKey: 'scalac', tools: ['scalac'], versionArgs: ['-version'] },
  go: { name: 'Go', ext: 'go', required: false, timeMult: 2, pathKey: 'go', tools: ['go'], versionArgs: ['version'] },
  rust: { name: 'Rust', ext: 'rs', required: false, timeMult: 1, pathKey: 'rustc', tools: ['rustc'], versionArgs: ['--version'] },
  swift: { name: 'Swift', ext: 'swift', required: false, timeMult: 2, pathKey: 'swiftc', tools: ['swiftc'], versionArgs: ['--version'] },
  objc: { name: 'Objective-C', ext: 'm', required: false, timeMult: 1, pathKey: 'objc', tools: ['gcc', 'clang'], versionArgs: ['--version'] },
  d: { name: 'D', ext: 'd', required: false, timeMult: 1, pathKey: 'd', tools: ['dmd', 'ldc2', 'gdc'], versionArgs: ['--version'] },
  pascal: { name: 'Pascal', ext: 'pas', required: false, timeMult: 1, pathKey: 'fpc', tools: ['fpc'], versionArgs: ['-iV'] },
  ruby: { name: 'Ruby', ext: 'rb', required: false, timeMult: 3, pathKey: 'ruby', tools: ['ruby'], versionArgs: ['--version'] },
  php: { name: 'PHP', ext: 'php', required: false, timeMult: 3, pathKey: 'php', tools: ['php'], versionArgs: ['--version'] },
  javascript: { name: 'JavaScript', ext: 'js', required: false, timeMult: 3, pathKey: 'node', tools: ['node'], versionArgs: ['--version'] },
  typescript: { name: 'TypeScript', ext: 'ts', required: false, timeMult: 3, pathKey: 'tsc', tools: ['tsc'], versionArgs: ['--version'] },
  racket: { name: 'Racket', ext: 'rkt', required: false, timeMult: 2, pathKey: 'racket', tools: ['racket'], versionArgs: ['--version'] },
  commonlisp: { name: 'Common Lisp', ext: 'lisp', required: false, timeMult: 2, pathKey: 'sbcl', tools: ['sbcl'], versionArgs: ['--version'] },
  haskell: { name: 'Haskell', ext: 'hs', required: false, timeMult: 2, pathKey: 'ghc', tools: ['ghc'], versionArgs: ['--version'] },
  ocaml: { name: 'OCaml', ext: 'ml', required: false, timeMult: 2, pathKey: 'ocamlc', tools: ['ocamlc'], versionArgs: ['-version'] },
  lua: { name: 'Lua', ext: 'lua', required: false, timeMult: 3, pathKey: 'lua', tools: ['lua'], versionArgs: ['-v'] },
  perl: { name: 'Perl', ext: 'pl', required: false, timeMult: 3, pathKey: 'perl', tools: ['perl'], versionArgs: ['-v'] },
  awk: { name: 'AWK', ext: 'awk', required: false, timeMult: 3, pathKey: 'awk', tools: ['awk', 'gawk'], versionArgs: ['--version'] },
  octave: { name: 'Octave', ext: 'm', required: false, timeMult: 3, pathKey: 'octave', tools: ['octave', 'octave-cli'], versionArgs: ['--version'] },
  r: { name: 'R', ext: 'R', required: false, timeMult: 3, pathKey: 'Rscript', tools: ['Rscript'], versionArgs: ['--version'] },
  ada: { name: 'Ada', ext: 'adb', required: false, timeMult: 1, pathKey: 'gnatmake', tools: ['gnatmake'], versionArgs: ['--version'] },
  nim: { name: 'Nim', ext: 'nim', required: false, timeMult: 1, pathKey: 'nim', tools: ['nim'], versionArgs: ['--version'] },
  prolog: { name: 'Prolog', ext: 'pl', required: false, timeMult: 2, pathKey: 'swipl', tools: ['swipl'], versionArgs: ['--version'] },
  mono: { name: 'Mono', ext: 'cs', required: false, timeMult: 2, pathKey: 'mcs', tools: ['mcs'], versionArgs: ['--version'] },
  crystal: { name: 'Crystal', ext: 'cr', required: false, timeMult: 2, pathKey: 'crystal', tools: ['crystal'], versionArgs: ['--version'] },
  vala: { name: 'Vala', ext: 'vala', required: false, timeMult: 1, pathKey: 'valac', tools: ['valac'], versionArgs: ['--version'] },
  asm: { name: '汇编', ext: 'asm', required: false, timeMult: 1, pathKey: 'nasm', tools: ['nasm'], versionArgs: ['-v'] }
};

const LANG_ORDER = Object.keys(LANGUAGES);
const PATH_KEYS = Array.from(new Set([...LANG_ORDER.map((k) => LANGUAGES[k].pathKey), 'java', 'mono', 'node', 'ld', 'gdb']));

function isC(id) { return id === 'c' || id === 'c_clang'; }
function isCpp(id) { return id === 'cpp' || id === 'cpp_clang'; }
function isCxx(id) { return isC(id) || isCpp(id); }
function isClang(id) { return id === 'c_clang' || id === 'cpp_clang'; }

module.exports = { LANGUAGES, LANG_ORDER, PATH_KEYS, isC, isCpp, isCxx, isClang };
