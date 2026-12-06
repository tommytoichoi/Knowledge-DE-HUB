// Package testutil provides isolated PostgreSQL databases for integration tests.
package testutil

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

// Postgres creates a database per test and applies the real migrations. Using
// separate databases keeps these tests independent of the migration tests, which
// drop tables and extensions, even when go test runs packages concurrently.
// TEST_DATABASE_URL must point to a disposable _test DB; its role needs CREATEDB.
func Postgres(t *testing.T) *pgxpool.Pool {
	t.Helper()
	raw := os.Getenv("TEST_DATABASE_URL")
	if raw == "" {
		t.Skip("TEST_DATABASE_URL not set — skipping database tests")
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || !strings.HasSuffix(u.Path, "_test") {
		t.Fatal("TEST_DATABASE_URL must be a postgres URL with a database name ending in _test")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	admin, err := pgx.Connect(ctx, raw)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = admin.Close(context.Background()) })
	var suffix [8]byte
	if _, err := rand.Read(suffix[:]); err != nil {
		t.Fatal(err)
	}
	name := "dehub_store_" + hex.EncodeToString(suffix[:]) + "_test"
	identifier := pgx.Identifier{name}.Sanitize()
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+identifier); err != nil {
		t.Fatalf("create isolated test database (role needs CREATEDB): %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cleanupCancel()
		if _, err := admin.Exec(cleanupCtx, "DROP DATABASE "+identifier); err != nil {
			t.Errorf("drop isolated test database: %v", err)
		}
	})
	u.Path = "/" + name
	migrator, err := postgres.NewMigrator(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	_, migrationErr := migrator.Up(ctx)
	closeErr := migrator.Close()
	if migrationErr != nil {
		t.Fatal(migrationErr)
	}
	if closeErr != nil {
		t.Fatal(closeErr)
	}
	pool, err := postgres.NewPostgresPool(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close) // runs before DROP DATABASE
	return pool
}
