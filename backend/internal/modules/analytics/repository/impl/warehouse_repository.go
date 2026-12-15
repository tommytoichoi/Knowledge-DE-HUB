// Package impl keeps the star schema in DuckDB, loads it from PostgreSQL and
// answers the dashboard questions from it.
//
// The SQL here runs inside DuckDB. For a load, PostgreSQL is attached under an
// alias (see platform/duckdb.AttachPostgres), so "<alias>.public.users" is the live
// table in PostgreSQL and a plain "INSERT INTO ... SELECT ..." copies rows across.
package impl

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/duckdb"
)

// sourceAlias is the name PostgreSQL gets inside DuckDB during a load.
const sourceAlias = "pg"

// A star schema has one central fact table (things that happened, one row per
// event) and dimension tables around it (the who / what / when that describe an
// event). Facts hold keys and numbers; dimensions hold the readable attributes.
var schema = []string{
	// dim_date has one row per calendar day. date_key is the day written as the
	// number yyyymmdd: easy to read, sorts correctly, and joins fast.
	`CREATE TABLE IF NOT EXISTS dim_date (
		date_key     INTEGER PRIMARY KEY,
		date         DATE     NOT NULL,
		year         SMALLINT NOT NULL,
		quarter      TINYINT  NOT NULL,
		month        TINYINT  NOT NULL,
		month_name   VARCHAR  NOT NULL,
		day          TINYINT  NOT NULL,
		iso_week     TINYINT  NOT NULL,
		weekday      TINYINT  NOT NULL, -- 1 = Monday ... 7 = Sunday
		weekday_name VARCHAR  NOT NULL,
		is_weekend   BOOLEAN  NOT NULL
	)`,
	// No email and no password hash: the warehouse only gets what a report needs.
	`CREATE TABLE IF NOT EXISTS dim_user (
		user_id    UUID PRIMARY KEY,
		name       VARCHAR NOT NULL,
		role       VARCHAR NOT NULL,
		is_active  BOOLEAN NOT NULL,
		plan_code  VARCHAR,           -- NULL = no plan that is active right now
		created_at TIMESTAMPTZ NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS dim_book (
		book_id    UUID PRIMARY KEY,
		slug       VARCHAR NOT NULL,
		title      VARCHAR NOT NULL,
		status     VARCHAR NOT NULL,
		position   INTEGER NOT NULL,
		created_at TIMESTAMPTZ NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS dim_chapter (
		chapter_id   UUID PRIMARY KEY,
		book_id      UUID    NOT NULL,
		slug         VARCHAR NOT NULL,
		title        VARCHAR NOT NULL,
		status       VARCHAR NOT NULL,
		access_level VARCHAR NOT NULL,
		position     INTEGER NOT NULL
	)`,
	// One row per reading event. event_id is the id of the row in PostgreSQL: it is
	// what makes a second copy of the same event impossible.
	`CREATE TABLE IF NOT EXISTS fact_reading (
		event_id   BIGINT PRIMARY KEY,
		date_key   INTEGER NOT NULL,  -- day of the event in the reporting time zone
		user_id    UUID,              -- NULL for a guest
		anon_id    VARCHAR NOT NULL,
		book_id    UUID    NOT NULL,
		chapter_id UUID,              -- NULL for a book-level event
		kind       VARCHAR NOT NULL,  -- open | page | complete
		seconds    INTEGER NOT NULL,
		created_at TIMESTAMPTZ NOT NULL
	)`,
	// A log of the runs, kept in the warehouse itself.
	`CREATE SEQUENCE IF NOT EXISTS sync_run_seq`,
	`CREATE TABLE IF NOT EXISTS sync_runs (
		run_id             BIGINT PRIMARY KEY DEFAULT nextval('sync_run_seq'),
		finished_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
		mode               VARCHAR NOT NULL,
		fact_reading_added BIGINT  NOT NULL,
		in_sync            BOOLEAN NOT NULL
	)`,
}

// querier is the part of *sql.Tx and *sql.DB this file uses. Accepting the
// interface lets the helpers below run inside or outside a transaction.
type querier interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type WarehouseRepositoryImpl struct {
	store *duckdb.Store
	// databaseURL is the PostgreSQL the warehouse is loaded from.
	databaseURL string
	// pg is "<alias>.public": where the PostgreSQL tables are seen from DuckDB.
	pg string
}

// Compile-time check that the struct implements the interface.
var _ repository.WarehouseRepository = (*WarehouseRepositoryImpl)(nil)

// New takes the store that holds the warehouse file and the PostgreSQL URL to copy from.
func New(store *duckdb.Store, databaseURL string) *WarehouseRepositoryImpl {
	return &WarehouseRepositoryImpl{store: store, databaseURL: databaseURL, pg: sourceAlias + ".public"}
}

func (r *WarehouseRepositoryImpl) Sync(ctx context.Context, opts repository.LoadOptions) (report entity.SyncReport, err error) {
	// One visit to the store: the file is open only for the time of this function.
	err = r.store.Write(ctx, func(db *sql.DB) error {
		// Tables first: if PostgreSQL cannot be reached, the warehouse still has
		// its (empty) tables.
		for _, statement := range schema {
			if _, err := db.ExecContext(ctx, statement); err != nil {
				return fmt.Errorf("prepare warehouse: %w", err)
			}
		}
		if err := duckdb.AttachPostgres(ctx, db, sourceAlias, r.databaseURL); err != nil {
			return err
		}
		report, err = r.load(ctx, db, opts)
		return err
	})
	return report, storeError(err)
}

// storeError turns "another process holds the file" into the error the HTTP
// layer answers with 503.
func storeError(err error) error {
	if errors.Is(err, duckdb.ErrBusy) {
		return fmt.Errorf("%w: %w", apperr.ErrUnavailable, err)
	}
	return err
}

func (r *WarehouseRepositoryImpl) load(ctx context.Context, db *sql.DB, opts repository.LoadOptions) (report entity.SyncReport, err error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return report, fmt.Errorf("begin warehouse transaction: %w", err)
	}
	// Rollback after a successful Commit does nothing, so this one line undoes the
	// run on every early return below.
	defer func() { _ = tx.Rollback() }()

	report.Mode = opts.Mode
	if err = r.loadDimensions(ctx, tx); err != nil {
		return report, err
	}
	if report.FactReadingAdded, err = r.loadReadingFacts(ctx, tx, opts); err != nil {
		return report, err
	}
	if report.DateRows, err = r.loadDates(ctx, tx, opts.Mode); err != nil {
		return report, err
	}
	if report.Tables, err = r.compare(ctx, tx); err != nil {
		return report, err
	}
	report.InSync = true
	for _, table := range report.Tables {
		if table.Source != table.Warehouse {
			report.InSync = false
		}
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO sync_runs (mode, fact_reading_added, in_sync) VALUES (?, ?, ?)",
		string(opts.Mode), report.FactReadingAdded, report.InSync); err != nil {
		return report, fmt.Errorf("record sync run: %w", err)
	}
	if err = tx.Commit(); err != nil {
		return report, fmt.Errorf("commit warehouse transaction: %w", err)
	}
	return report, nil
}

// loadDimensions replaces every dimension with the current rows of PostgreSQL.
// Dimensions are small (users, books, chapters), so copying them whole on every
// run is the simplest way to pick up renames, new rows and deletions.
func (r *WarehouseRepositoryImpl) loadDimensions(ctx context.Context, tx querier) error {
	steps := []struct{ name, statement string }{
		{"dim_user", `DELETE FROM dim_user`},
		{"dim_user", `INSERT INTO dim_user
			SELECT u.id, u.name, u.role, u.is_active, p.plan_code, u.created_at
			FROM ` + r.pg + `.users u
			LEFT JOIN ` + r.pg + `.user_plans p
			  ON p.user_id = u.id AND p.started_at <= now() AND (p.ends_at IS NULL OR p.ends_at > now())`},
		{"dim_book", `DELETE FROM dim_book`},
		{"dim_book", `INSERT INTO dim_book
			SELECT id, slug, title, status, position, created_at FROM ` + r.pg + `.books`},
		{"dim_chapter", `DELETE FROM dim_chapter`},
		{"dim_chapter", `INSERT INTO dim_chapter
			SELECT id, book_id, slug, title, status, access_level, position FROM ` + r.pg + `.chapters`},
	}
	for _, step := range steps {
		if _, err := tx.ExecContext(ctx, step.statement); err != nil {
			return fmt.Errorf("load %s: %w", step.name, err)
		}
	}
	return nil
}

// loadReadingFacts copies reading events and returns how many rows were added.
//
// Incremental load: the highest event id already in the warehouse is the
// "watermark" (how far the last run got). Only ids above it are new. The run
// reads a little below the watermark as well (the lookback) and lets
// INSERT OR IGNORE skip the ids it already has, so an event that was committed
// late, with an id lower than one that was already copied, is still picked up.
func (r *WarehouseRepositoryImpl) loadReadingFacts(ctx context.Context, tx querier, opts repository.LoadOptions) (int64, error) {
	if opts.Mode == entity.SyncFull {
		if _, err := tx.ExecContext(ctx, `DELETE FROM fact_reading`); err != nil {
			return 0, fmt.Errorf("empty fact_reading: %w", err)
		}
	}
	var before, watermark int64
	if err := tx.QueryRowContext(ctx, `SELECT count(*), coalesce(max(event_id), 0) FROM fact_reading`).Scan(&before, &watermark); err != nil {
		return 0, fmt.Errorf("read watermark: %w", err)
	}
	// CAST(created_at AS DATE) uses the time zone set when the warehouse was
	// opened, so an event at 23:30 UTC counts for the next day in Viet Nam.
	_, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO fact_reading
		SELECT e.id, CAST(strftime(CAST(e.created_at AS DATE), '%Y%m%d') AS INTEGER),
		       e.user_id, e.anon_id, e.book_id, e.chapter_id, e.kind, e.seconds, e.created_at
		FROM `+r.pg+`.reading_events e
		WHERE e.id > ?`, watermark-opts.Lookback)
	if err != nil {
		return 0, fmt.Errorf("load fact_reading: %w", err)
	}
	var after int64
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM fact_reading`).Scan(&after); err != nil {
		return 0, fmt.Errorf("count fact_reading: %w", err)
	}
	return after - before, nil
}

// loadDates makes sure dim_date has every day from the first event or sign-up up
// to today. A calendar is generated, not copied: PostgreSQL has no such table.
func (r *WarehouseRepositoryImpl) loadDates(ctx context.Context, tx querier, mode entity.SyncMode) (int64, error) {
	if mode == entity.SyncFull {
		if _, err := tx.ExecContext(ctx, `DELETE FROM dim_date`); err != nil {
			return 0, fmt.Errorf("empty dim_date: %w", err)
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO dim_date
		SELECT CAST(strftime(d, '%Y%m%d') AS INTEGER), d, year(d), quarter(d), month(d), monthname(d),
		       day(d), weekofyear(d), isodow(d), dayname(d), isodow(d) >= 6
		FROM (
		  SELECT CAST(unnest(generate_series(span.first_day, span.last_day, INTERVAL 1 DAY)) AS DATE) AS d
		  FROM (
		    SELECT least(
		             coalesce((SELECT min(CAST(created_at AS DATE)) FROM fact_reading), current_date),
		             coalesce((SELECT min(CAST(created_at AS DATE)) FROM dim_user), current_date)
		           ) AS first_day,
		           current_date AS last_day
		  ) AS span
		)`)
	if err != nil {
		return 0, fmt.Errorf("load dim_date: %w", err)
	}
	var rows int64
	if err := tx.QueryRowContext(ctx, `SELECT count(*) FROM dim_date`).Scan(&rows); err != nil {
		return 0, fmt.Errorf("count dim_date: %w", err)
	}
	return rows, nil
}

// compare counts each table on both sides.
func (r *WarehouseRepositoryImpl) compare(ctx context.Context, tx querier) ([]entity.TableCount, error) {
	pairs := []struct{ warehouse, source string }{
		{"dim_user", "users"}, {"dim_book", "books"}, {"dim_chapter", "chapters"}, {"fact_reading", "reading_events"},
	}
	out := make([]entity.TableCount, 0, len(pairs))
	for _, pair := range pairs {
		count := entity.TableCount{Table: pair.warehouse}
		query := `SELECT (SELECT count(*) FROM ` + r.pg + `.` + pair.source + `), (SELECT count(*) FROM ` + pair.warehouse + `)`
		if err := tx.QueryRowContext(ctx, query).Scan(&count.Source, &count.Warehouse); err != nil {
			return nil, fmt.Errorf("compare %s: %w", strings.TrimSpace(pair.warehouse), err)
		}
		out = append(out, count)
	}
	return out, nil
}
