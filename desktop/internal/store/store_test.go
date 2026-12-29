// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) SGAP

package store

import (
	"testing"
)

func TestOpenSeedsAndPersists(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	var probs, lists int
	s.View(func(st *State) {
		probs = len(st.Problems)
		lists = len(st.Lists)
		if strField(st.Config, "seedVersion") != SeedVersion {
			t.Fatalf("seedVersion = %q", strField(st.Config, "seedVersion"))
		}
	})
	if probs != 62 {
		t.Fatalf("problems = %d, want 62 (22 base + 40 algorithm)", probs)
	}
	if lists != 2 {
		t.Fatalf("lists = %d, want 2", lists)
	}
	err = s.Update(func(st *State) error {
		st.Templates["go"] = "package main"
		return st.Save("templates")
	})
	if err != nil {
		t.Fatalf("save templates: %v", err)
	}
	s2, err := Open(dir)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	s2.View(func(st *State) {
		if st.Templates["go"] != "package main" {
			t.Fatalf("templates.go = %v", st.Templates["go"])
		}
	})
	tpl := defaultTemplates()
	if tpl["c"] == "" || tpl["cpp"] == "" || tpl["python"] == "" || tpl["java"] == "" {
		t.Fatalf("default templates incomplete")
	}
}
