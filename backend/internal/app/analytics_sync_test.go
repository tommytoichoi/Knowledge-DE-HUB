package app_test

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app/analyticswire"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/duckdb"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
)

// TestWarehouseSync covers the PostgreSQL → DuckDB sync (ANA-02) against a real
// PostgreSQL database and a real DuckDB file. The subtests share both and run in
// order. The first run downloads DuckDB's postgres extension unless
// DUCKDB_EXTENSION_DIR points at a folder that already has it.
//
// The sync opens the DuckDB file, works and closes it again, so the checks below
// open it themselves (through their own Store) between the runs.
func TestWarehouseSync(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx := context.Background()
	seed := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}
	seed(`INSERT INTO users (email, name, role) VALUES
		('ann@example.com', 'Ann', 'user'), ('bo@example.com', 'Bo', 'user'), ('root@example.com', 'Root', 'admin')`)
	seed(`INSERT INTO books (slug, title, position) VALUES ('book-one', 'Book One', 1), ('book-two', 'Book Two', 2)`)
	seed(`INSERT INTO chapters (book_id, slug, title, position)
		SELECT id, 'one-a', 'Chapter One A', 1 FROM books WHERE slug = 'book-one'
		UNION ALL SELECT id, 'two-a', 'Chapter Two A', 1 FROM books WHERE slug = 'book-two'`)
	// addEvents stores one event per (kind, seconds, time) for a reader in a chapter.
	// email "" makes it a guest event.
	addEvents := func(email, chapter string, events ...[3]any) {
		t.Helper()
		for _, e := range events {
			seed(`INSERT INTO reading_events (user_id, anon_id, book_id, chapter_id, kind, seconds, created_at)
				SELECT (SELECT id FROM users WHERE email = $1), 'anon-0001', c.book_id, c.id, $3, $4, $5::timestamptz
				FROM chapters c WHERE c.slug = $2`, email, chapter, e[0], e[1], e[2])
		}
	}
	// 18:30 UTC on the 10th is already the 11th in Viet Nam (UTC+7).
	addEvents("ann@example.com", "one-a", [3]any{"open", 0, "2026-12-10 18:30:00+00"}, [3]any{"page", 40, "2026-12-10 18:31:00+00"}, [3]any{"complete", 0, "2026-12-10 18:35:00+00"})
	addEvents("bo@example.com", "two-a", [3]any{"open", 0, "2026-12-12 02:00:00+00"}, [3]any{"page", 25, "2026-12-12 02:01:00+00"})
	addEvents("", "one-a", [3]any{"open", 0, "2026-12-12 03:00:00+00"})

	path := filepath.Join(t.TempDir(), "warehouse.duckdb")
	analytics, err := analyticswire.New(analyticswire.Options{DatabaseURL: pool.Config().ConnString(), DuckDBPath: path, ExtensionDir: os.Getenv("DUCKDB_EXTENSION_DIR"), TimeZone: "Asia/Ho_Chi_Minh"})
	if err != nil {
		t.Fatal(err)
	}
	sync := analytics.Sync
	warehouse := duckdb.NewStore(duckdb.Options{Path: path, TimeZone: "Asia/Ho_Chi_Minh"})
	run := func(mode entity.SyncMode) entity.SyncReport {
		t.Helper()
		report, err := sync.Run(ctx, mode)
		if err != nil {
			t.Fatalf("sync %s: %v", mode, err)
		}
		return report
	}
	// one returns the single integer a warehouse query yields.
	one := func(query string, args ...any) int64 {
		t.Helper()
		var n int64
		err := warehouse.Read(ctx, func(db *sql.DB) error { return db.QueryRowContext(ctx, query, args...).Scan(&n) })
		if err != nil {
			t.Fatalf("%s: %v", query, err)
		}
		return n
	}
	counts := func(report entity.SyncReport) map[string][2]int64 {
		out := map[string][2]int64{}
		for _, table := range report.Tables {
			out[table.Table] = [2]int64{table.Source, table.Warehouse}
		}
		return out
	}

	t.Run("before the first run there is no warehouse file", func(t *testing.T) {
		err := warehouse.Read(ctx, func(*sql.DB) error { return nil })
		if !errors.Is(err, duckdb.ErrNoFile) {
			t.Fatalf("got %v, want ErrNoFile", err)
		}
	})

	t.Run("the first run copies everything and the counts match", func(t *testing.T) {
		before := time.Now().Add(-time.Minute)
		report := run(entity.SyncIncremental)
		if !report.InSync || report.FactReadingAdded != 6 || report.Mode != entity.SyncIncremental {
			t.Fatalf("report %+v", report)
		}
		want := map[string][2]int64{"dim_user": {3, 3}, "dim_book": {2, 2}, "dim_chapter": {2, 2}, "fact_reading": {6, 6}}
		got := counts(report)
		for table, pair := range want {
			if got[table] != pair {
				t.Fatalf("%s: source/warehouse %v want %v", table, got[table], pair)
			}
		}
		if report.StartedAt.Before(before) || report.FinishedAt.Before(report.StartedAt) {
			t.Fatalf("times: %s .. %s", report.StartedAt, report.FinishedAt)
		}
	})

	t.Run("running it again adds nothing", func(t *testing.T) {
		report := run(entity.SyncIncremental)
		if report.FactReadingAdded != 0 || !report.InSync || one(`SELECT count(*) FROM fact_reading`) != 6 {
			t.Fatalf("second run: %+v", report)
		}
		if n := one(`SELECT count(*) FROM sync_runs`); n != 2 {
			t.Fatalf("sync_runs has %d rows, want 2", n)
		}
	})

	t.Run("facts carry the day in the reporting time zone and join to the dimensions", func(t *testing.T) {
		if n := one(`SELECT count(*) FROM fact_reading WHERE date_key = 20261211`); n != 3 {
			t.Fatalf("events of 10 Dec 18:3x UTC on local day 11 Dec: %d, want 3", n)
		}
		if n := one(`SELECT count(*) FROM fact_reading f LEFT JOIN dim_date d USING (date_key) WHERE d.date_key IS NULL`); n != 0 {
			t.Fatalf("%d facts have no row in dim_date", n)
		}
		// The calendar has no gaps from the first day to today.
		if n := one(`SELECT (max(date) - min(date) + 1) - count(*) FROM dim_date`); n != 0 {
			t.Fatalf("dim_date has %d missing days", n)
		}
		if n := one(`SELECT count(*) FROM dim_date WHERE date = current_date`); n != 1 {
			t.Fatal("dim_date must reach today")
		}
		if n := one(`SELECT count(*) FROM dim_date WHERE date = DATE '2026-12-12' AND weekday = 6 AND weekday_name = 'Saturday' AND is_weekend AND iso_week = 50`); n != 1 {
			t.Fatal("12 Dec 2026 must be a Saturday in ISO week 50")
		}
		// A star-schema question: minutes read per book and reader, names from the dimensions.
		var title, name string
		var seconds int64
		err := warehouse.Read(ctx, func(db *sql.DB) error {
			return db.QueryRowContext(ctx, `
				SELECT b.title, u.name, sum(f.seconds)
				FROM fact_reading f
				JOIN dim_book b ON b.book_id = f.book_id
				JOIN dim_user u ON u.user_id = f.user_id
				GROUP BY b.title, u.name ORDER BY sum(f.seconds) DESC LIMIT 1`).Scan(&title, &name, &seconds)
		})
		if err != nil || title != "Book One" || name != "Ann" || seconds != 40 {
			t.Fatalf("top reader: %q %q %d (%v)", title, name, seconds, err)
		}
		if n := one(`SELECT count(*) FROM fact_reading WHERE user_id IS NULL`); n != 1 {
			t.Fatalf("guest events: %d, want 1", n)
		}
	})

	t.Run("the warehouse holds no email and no password", func(t *testing.T) {
		if n := one(`SELECT count(*) FROM information_schema.columns WHERE table_catalog = current_database() AND column_name IN ('email', 'password_hash')`); n != 0 {
			t.Fatalf("%d sensitive columns in the warehouse", n)
		}
		if n := one(`SELECT count(*) FROM dim_user WHERE plan_code = 'free'`); n != 3 {
			t.Fatalf("users with the default plan: %d, want 3", n)
		}
	})

	t.Run("an incremental run adds only the new events", func(t *testing.T) {
		addEvents("ann@example.com", "two-a", [3]any{"open", 0, "2026-12-13 01:00:00+00"}, [3]any{"page", 30, "2026-12-13 01:01:00+00"})
		report := run(entity.SyncIncremental)
		if report.FactReadingAdded != 2 || !report.InSync || counts(report)["fact_reading"] != [2]int64{8, 8} {
			t.Fatalf("report %+v", report)
		}
	})

	t.Run("an event below the watermark is still picked up", func(t *testing.T) {
		// Simulate an event that was committed late: its id is lower than ids that
		// were already copied. Removing it from the warehouse gives the same state.
		err := warehouse.Write(ctx, func(db *sql.DB) error {
			_, err := db.ExecContext(ctx, `DELETE FROM fact_reading WHERE event_id = (SELECT min(event_id) FROM fact_reading)`)
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
		report := run(entity.SyncIncremental)
		if report.FactReadingAdded != 1 || !report.InSync {
			t.Fatalf("report %+v", report)
		}
	})

	t.Run("dimensions follow renames, new rows and deletions", func(t *testing.T) {
		seed(`UPDATE books SET title = 'Book One, second edition' WHERE slug = 'book-one'`)
		seed(`INSERT INTO users (email, name, role) VALUES ('cy@example.com', 'Cy', 'user')`)
		seed(`DELETE FROM users WHERE email = 'root@example.com'`)
		report := run(entity.SyncIncremental)
		if !report.InSync || counts(report)["dim_user"] != [2]int64{3, 3} {
			t.Fatalf("report %+v", report)
		}
		if n := one(`SELECT count(*) FROM dim_book WHERE title = 'Book One, second edition'`); n != 1 {
			t.Fatal("rename did not reach dim_book")
		}
		if n := one(`SELECT count(*) FROM dim_user WHERE name IN ('Cy', 'Root')`); n != 1 {
			t.Fatalf("want Cy added and Root removed, got %d of the two", n)
		}
	})

	t.Run("rows deleted in PostgreSQL stay until a full run", func(t *testing.T) {
		// Deleting a book cascades to its events in PostgreSQL.
		seed(`DELETE FROM books WHERE slug = 'book-two'`)
		report := run(entity.SyncIncremental)
		if report.InSync || counts(report)["fact_reading"] != [2]int64{4, 8} {
			t.Fatalf("incremental after delete: %+v", report)
		}
		report = run(entity.SyncFull)
		if !report.InSync || report.Mode != entity.SyncFull || counts(report)["fact_reading"] != [2]int64{4, 4} || report.FactReadingAdded != 4 {
			t.Fatalf("full run: %+v", report)
		}
		if n := one(`SELECT count(*) FROM fact_reading f LEFT JOIN dim_book b USING (book_id) WHERE b.book_id IS NULL`); n != 0 {
			t.Fatalf("%d facts point at a missing book after a full run", n)
		}
	})

	t.Run("an unknown mode is refused", func(t *testing.T) {
		if _, err := sync.Run(ctx, entity.SyncMode("sideways")); err == nil {
			t.Fatal("want an error")
		}
	})

	t.Run("the warehouse cannot be changed through a read", func(t *testing.T) {
		err := warehouse.Read(ctx, func(db *sql.DB) error {
			_, err := db.ExecContext(ctx, `DELETE FROM fact_reading`)
			return err
		})
		if err == nil {
			t.Fatal("a read-only visit deleted rows")
		}
		if facts, runs := one(`SELECT count(*) FROM fact_reading`), one(`SELECT count(*) FROM sync_runs`); facts != 4 || runs != 7 {
			t.Fatalf("%d facts, %d runs; want 4 and 7", facts, runs)
		}
	})
}
