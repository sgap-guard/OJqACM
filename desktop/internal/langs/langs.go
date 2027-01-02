// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

// Package langs 携带与 lib/languages.js 一致的 36 门语言元数据。
package langs

// Language 语言元数据。
type Language struct {
	ID          string
	Name        string
	Ext         string
	Required    bool
	TimeMult    int
	PathKey     string
	Tools       []string
	VersionArgs []string
}

// All 与 languages.js 的 LANGUAGES 顺序、字段保持一致。
var All = []Language{
	{"c", "C(gcc)", "c", true, 1, "gcc", []string{"gcc"}, []string{"--version"}},
	{"cpp", "C++(g++)", "cpp", true, 1, "gpp", []string{"g++"}, []string{"--version"}},
	{"c_clang", "C(clang)", "c", false, 1, "clang", []string{"clang"}, []string{"--version"}},
	{"cpp_clang", "C++(clang++)", "cpp", false, 1, "clangpp", []string{"clang++"}, []string{"--version"}},
	{"java", "Java", "java", false, 2, "javac", []string{"javac"}, []string{"-version"}},
	{"python", "Python", "py", true, 3, "python", []string{"python3", "python"}, []string{"--version"}},
	{"pypy3", "PyPy3", "py", false, 3, "pypy3", []string{"pypy3"}, []string{"--version"}},
	{"csharp", "C#", "cs", false, 2, "dotnet", []string{"dotnet"}, []string{"--version"}},
	{"kotlin", "Kotlin", "kt", false, 2, "kotlinc", []string{"kotlinc"}, []string{"-version"}},
	{"scala", "Scala", "scala", false, 2, "scalac", []string{"scalac"}, []string{"-version"}},
	{"go", "Go", "go", false, 2, "go", []string{"go"}, []string{"version"}},
	{"rust", "Rust", "rs", false, 1, "rustc", []string{"rustc"}, []string{"--version"}},
	{"swift", "Swift", "swift", false, 2, "swiftc", []string{"swiftc"}, []string{"--version"}},
	{"objc", "Objective-C", "m", false, 1, "objc", []string{"gcc", "clang"}, []string{"--version"}},
	{"d", "D", "d", false, 1, "d", []string{"dmd", "ldc2", "gdc"}, []string{"--version"}},
	{"pascal", "Pascal", "pas", false, 1, "fpc", []string{"fpc"}, []string{"-iV"}},
	{"ruby", "Ruby", "rb", false, 3, "ruby", []string{"ruby"}, []string{"--version"}},
	{"php", "PHP", "php", false, 3, "php", []string{"php"}, []string{"--version"}},
	{"javascript", "JavaScript", "js", false, 3, "node", []string{"node"}, []string{"--version"}},
	{"typescript", "TypeScript", "ts", false, 3, "tsc", []string{"tsc"}, []string{"--version"}},
	{"racket", "Racket", "rkt", false, 2, "racket", []string{"racket"}, []string{"--version"}},
	{"commonlisp", "Common Lisp", "lisp", false, 2, "sbcl", []string{"sbcl"}, []string{"--version"}},
	{"haskell", "Haskell", "hs", false, 2, "ghc", []string{"ghc"}, []string{"--version"}},
	{"ocaml", "OCaml", "ml", false, 2, "ocamlc", []string{"ocamlc"}, []string{"-version"}},
	{"lua", "Lua", "lua", false, 3, "lua", []string{"lua"}, []string{"-v"}},
	{"perl", "Perl", "pl", false, 3, "perl", []string{"perl"}, []string{"-v"}},
	{"awk", "AWK", "awk", false, 3, "awk", []string{"awk", "gawk"}, []string{"--version"}},
	{"octave", "Octave", "m", false, 3, "octave", []string{"octave", "octave-cli"}, []string{"--version"}},
	{"r", "R", "R", false, 3, "Rscript", []string{"Rscript"}, []string{"--version"}},
	{"ada", "Ada", "adb", false, 1, "gnatmake", []string{"gnatmake"}, []string{"--version"}},
	{"nim", "Nim", "nim", false, 1, "nim", []string{"nim"}, []string{"--version"}},
	{"prolog", "Prolog", "pl", false, 2, "swipl", []string{"swipl"}, []string{"--version"}},
	{"mono", "Mono", "cs", false, 2, "mcs", []string{"mcs"}, []string{"--version"}},
	{"crystal", "Crystal", "cr", false, 2, "crystal", []string{"crystal"}, []string{"--version"}},
	{"vala", "Vala", "vala", false, 1, "valac", []string{"valac"}, []string{"--version"}},
	{"asm", "汇编", "asm", false, 1, "nasm", []string{"nasm"}, []string{"-v"}},
}

// Order 语言 ID 顺序。
var Order []string

// ByID 语言 ID 到元数据。
var ByID map[string]Language

// PathKeys 与 lib/languages.js 的 PATH_KEYS 一致（设置页可覆盖路径的键）。
var PathKeys []string

func init() {
	Order = make([]string, 0, len(All))
	ByID = make(map[string]Language, len(All))
	for _, l := range All {
		Order = append(Order, l.ID)
		ByID[l.ID] = l
	}
	seen := make(map[string]bool)
	for _, l := range All {
		if !seen[l.PathKey] {
			seen[l.PathKey] = true
			PathKeys = append(PathKeys, l.PathKey)
		}
	}
	for _, extra := range []string{"java", "mono", "node", "ld", "gdb"} {
		if !seen[extra] {
			seen[extra] = true
			PathKeys = append(PathKeys, extra)
		}
	}
}
