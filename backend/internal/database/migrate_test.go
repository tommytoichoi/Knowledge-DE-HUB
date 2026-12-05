package database

import (
	"context"
	"database/sql"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/pressly/goose/v3"
)

// These tests need a real, disposable Postgres database:
//
//	TEST_DATABASE_URL=postgres://dehub:dehub@localhost:5432/dehub_test?sslmode=disable go test ./...
//
// They are skipped when TEST_DATABASE_URL is not set. Because they drop every table, they refuse
// to run unless the database name ends in "_test" — so they can never wipe your dev data.
func testDatabaseURL(t *testing.T) string {
	t.Helper()
	raw := os.Getenv("TEST_DATABASE_URL")
	if raw == "" {
		t.Skip("TEST_DATABASE_URL not set — skipping database tests")
	}
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatalf("parse TEST_DATABASE_URL: %v", err)
	}
	if !strings.HasSuffix(strings.TrimPrefix(u.Path, "/"), "_test") {
		t.Fatalf("refusing to run destructive tests: database %q does not end in _test", u.Path)
	}
	return raw
}

func TestMigrationsUpDownUp(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	m, err := NewMigrator(ctx, testDatabaseURL(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { m.Close() })

	// Start from an empty schema, go all the way up, all the way down, and up again:
	// proves every Down section really undoes its Up.
	if _, err := m.DownTo(ctx, 0); err != nil {
		t.Fatalf("reset to version 0: %v", err)
	}
	if _, err := m.Up(ctx); err != nil {
		t.Fatalf("up: %v", err)
	}
	statuses, err := m.Status(ctx)
	if err != nil {
		t.Fatalf("status: %v", err)
	}
	for _, s := range statuses {
		if s.State != goose.StateApplied {
			t.Errorf("migration %d (%s) is %s, want applied", s.Source.Version, s.Source.Path, s.State)
		}
	}
	if _, err := m.DownTo(ctx, 0); err != nil {
		t.Fatalf("down to 0: %v", err)
	}
	if _, err := m.Up(ctx); err != nil {
		t.Fatalf("up again: %v", err)
	}
}

func TestSchemaConstraints(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	dsn := testDatabaseURL(t)
	m, err := NewMigrator(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { m.Close() })
	if _, err := m.Up(ctx); err != nil {
		t.Fatalf("up: %v", err)
	}

	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })

	// Each statement runs in its own transaction that is always rolled back,
	// so the tests leave no rows behind.
	exec := func(queries []string) error {
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback()
		// deferred constraints are normally checked at COMMIT — force the check now
		for _, q := range append(queries, "SET CONSTRAINTS ALL IMMEDIATE") {
			if _, err := tx.ExecContext(ctx, q); err != nil {
				return err
			}
		}
		return nil
	}
	one := func(q string) []string { return []string{q} }

	tests := []struct {
		name    string
		queries []string
		wantErr bool
	}{
		{"valid user", one(`INSERT INTO users (email, name, role) VALUES ('an@example.com', 'An', 'user')`), false},
		{"role must be admin|user", one(`INSERT INTO users (email, name, role) VALUES ('b@example.com', 'B', 'owner')`), true},
		{"email must look like an email", one(`INSERT INTO users (email, name) VALUES ('not-an-email', 'C')`), true},
		{"email unique, case-insensitive", one(`INSERT INTO users (email, name) VALUES ('d@example.com', 'D'), ('D@EXAMPLE.COM', 'D2')`), true},
		{"book slug must be kebab-case", one(`INSERT INTO books (slug, title, position) VALUES ('Bad Slug', 'X', 1)`), true},
		{"cover colour must be #RRGGBB", one(`INSERT INTO books (slug, title, position, cover_color) VALUES ('sql', 'SQL', 1, 'blue')`), true},
		{"book positions unique", one(`INSERT INTO books (slug, title, position) VALUES ('a', 'A', 1), ('b', 'B', 1)`), true},
		{"positions can be swapped in one tx", []string{
			`INSERT INTO books (slug, title, position) VALUES ('a', 'A', 1), ('b', 'B', 2)`,
			`UPDATE books SET position = 3 - position WHERE slug IN ('a', 'b')`, // 1↔2, legal thanks to DEFERRABLE
		}, false},
		{"chapter needs an existing book", one(`INSERT INTO chapters (book_id, slug, title, position) VALUES (gen_random_uuid(), 'x', 'X', 1)`), true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			err := exec(tc.queries)
			if tc.wantErr && err == nil {
				t.Errorf("expected the database to reject this, but it was accepted")
			}
			if !tc.wantErr && err != nil {
				t.Errorf("expected success, got: %v", err)
			}
		})
	}
}
