package impl_test

import (
	content "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service/impl"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestCatalogValidation(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	root := filepath.Join(filepath.Dir(file), "../../../../../..", "content")
	manifest, err := os.ReadFile(filepath.Join(root, "books.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	note, err := os.ReadFile(filepath.Join(root, "oltp-vs-olap.md"))
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, old, replacement string
		note                   bool
	}{
		{"unknown field", "coverColor:", "colour:", false}, {"duplicate book", "slug: sql", "slug: foundations", false},
		{"global duplicate chapter", "slug: de-lifecycle", "slug: oltp-vs-olap", false}, {"path traversal", "slug: oltp-vs-olap", "slug: ../secret", false},
		{"bad dimensions", "height: 360", "height: 999", false}, {"bad level", "level: beginner", "level: expert", true},
		{"bad date", "updated: 2026-11-25", "updated: yesterday", true}, {"bad status", "status: published", "status: nope", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := t.TempDir()
			m, n := string(manifest), string(note)
			if tc.note {
				n = strings.Replace(n, tc.old, tc.replacement, 1)
			} else {
				m = strings.Replace(m, tc.old, tc.replacement, 1)
			}
			for file, data := range map[string]string{"books.yaml": m, "oltp-vs-olap.md": n} {
				if err := os.WriteFile(filepath.Join(dir, file), []byte(data), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if _, err := content.ParseCatalog(dir); err == nil {
				t.Fatal("invalid input accepted")
			}
		})
	}
}
