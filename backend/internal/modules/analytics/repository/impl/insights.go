package impl

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/duckdb"
)

// The dashboard queries below are star-schema queries: they start from the fact
// table, pick the days of the period through dim_date and take names from the
// other dimensions. $1 is the first day of the period and $2 the last one.
const (
	// inPeriod joins the facts to the calendar and keeps the days of the period.
	inPeriod = `
		FROM fact_reading f
		JOIN dim_date d USING (date_key)`
	periodFilter = `d.date BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`
	// reader identifies who read: the account, or the browser of a guest.
	reader = `coalesce(CAST(f.user_id AS VARCHAR), 'guest:' || f.anon_id)`
	// completed counts finished chapters once per reader. For other kinds of
	// event the CASE gives NULL, and count(DISTINCT ...) skips NULL.
	completed = `count(DISTINCT CASE WHEN f.kind = 'complete' THEN ` + reader + ` || '/' || CAST(f.chapter_id AS VARCHAR) END)`
	// seconds: sum() of an INTEGER column is a 128-bit number in DuckDB, so it is
	// cast back to a 64-bit one that Go reads as int64.
	seconds = `CAST(coalesce(sum(f.seconds), 0) AS BIGINT)`
)

func (r *WarehouseRepositoryImpl) Insights(ctx context.Context, period entity.Period, top int) (entity.Insights, error) {
	out := entity.Insights{Period: period}
	err := r.store.Read(ctx, func(db *sql.DB) error {
		if err := lastSync(ctx, db, &out); err != nil {
			return err
		}
		steps := []func(context.Context, *sql.DB, *entity.Insights, int) error{summary, daily, topBooks, topReaders, plans}
		for _, step := range steps {
			if err := step(ctx, db, &out, top); err != nil {
				return err
			}
		}
		return nil
	})
	if errors.Is(err, duckdb.ErrNoFile) {
		return out, repository.ErrNotSynced
	}
	return out, storeError(err)
}

// lastSync reads when the warehouse was last loaded.
func lastSync(ctx context.Context, db *sql.DB, out *entity.Insights) error {
	var tables int
	if err := db.QueryRowContext(ctx, `SELECT count(*) FROM information_schema.tables WHERE table_name = 'sync_runs'`).Scan(&tables); err != nil {
		return fmt.Errorf("look for the warehouse tables: %w", err)
	}
	if tables == 0 {
		return repository.ErrNotSynced
	}
	err := db.QueryRowContext(ctx, `SELECT finished_at, in_sync FROM sync_runs ORDER BY run_id DESC LIMIT 1`).Scan(&out.SyncedAt, &out.InSync)
	if errors.Is(err, sql.ErrNoRows) {
		return repository.ErrNotSynced
	}
	if err != nil {
		return fmt.Errorf("read the last sync run: %w", err)
	}
	return nil
}

func summary(ctx context.Context, db *sql.DB, out *entity.Insights, _ int) error {
	s := &out.Summary
	err := db.QueryRowContext(ctx, `
		SELECT count(DISTINCT f.user_id),
		       count(DISTINCT CASE WHEN f.user_id IS NULL THEN f.anon_id END),
		       `+seconds+`,
		       `+completed+inPeriod+`
		WHERE `+periodFilter, out.Period.From, out.Period.To).
		Scan(&s.ActiveReaders, &s.GuestVisitors, &s.SecondsRead, &s.ChaptersCompleted)
	if err != nil {
		return fmt.Errorf("insights summary: %w", err)
	}
	// CAST(created_at AS DATE) gives the day in the reporting time zone.
	err = db.QueryRowContext(ctx, `
		SELECT count(*) FROM dim_user
		WHERE role = 'user' AND CAST(created_at AS DATE) BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)`,
		out.Period.From, out.Period.To).Scan(&s.NewSignups)
	if err != nil {
		return fmt.Errorf("insights sign-ups: %w", err)
	}
	return nil
}

// daily returns one row per day of the period. The days come from
// generate_series, not from the facts, so a day without reading is a row of zeros.
func daily(ctx context.Context, db *sql.DB, out *entity.Insights, _ int) error {
	rows, err := db.QueryContext(ctx, `
		WITH days AS (
		  SELECT CAST(unnest(generate_series(CAST($1 AS DATE), CAST($2 AS DATE), INTERVAL 1 DAY)) AS DATE) AS day
		), reading AS (
		  SELECT d.date AS day, count(DISTINCT f.user_id) AS active_readers, `+seconds+` AS seconds_read, `+completed+` AS chapters_completed`+inPeriod+`
		  WHERE `+periodFilter+`
		  GROUP BY d.date
		), signups AS (
		  SELECT CAST(created_at AS DATE) AS day, count(*) AS new_signups
		  FROM dim_user
		  WHERE role = 'user' AND CAST(created_at AS DATE) BETWEEN CAST($1 AS DATE) AND CAST($2 AS DATE)
		  GROUP BY 1
		)
		SELECT strftime(days.day, '%Y-%m-%d'), coalesce(r.active_readers, 0), coalesce(r.seconds_read, 0),
		       coalesce(r.chapters_completed, 0), coalesce(s.new_signups, 0)
		FROM days
		LEFT JOIN reading r ON r.day = days.day
		LEFT JOIN signups s ON s.day = days.day
		ORDER BY days.day`, out.Period.From, out.Period.To)
	if err != nil {
		return fmt.Errorf("insights by day: %w", err)
	}
	// rows holds the connection until it is closed; defer does that on every path.
	defer rows.Close()
	out.Daily = []entity.DayStat{}
	for rows.Next() {
		var day entity.DayStat
		if err := rows.Scan(&day.Date, &day.ActiveReaders, &day.SecondsRead, &day.ChaptersCompleted, &day.NewSignups); err != nil {
			return fmt.Errorf("insights by day: %w", err)
		}
		out.Daily = append(out.Daily, day)
	}
	return rows.Err()
}

func topBooks(ctx context.Context, db *sql.DB, out *entity.Insights, top int) error {
	// LEFT JOIN: an event keeps its place in the list even when its book was
	// deleted in PostgreSQL after the event was copied.
	rows, err := db.QueryContext(ctx, `
		SELECT CAST(f.book_id AS VARCHAR), coalesce(b.slug, ''), coalesce(b.title, '(deleted book)'),
		       `+seconds+` AS seconds_read, count(DISTINCT `+reader+`) AS readers, `+completed+inPeriod+`
		LEFT JOIN dim_book b ON b.book_id = f.book_id
		WHERE `+periodFilter+`
		GROUP BY f.book_id, b.slug, b.title
		ORDER BY seconds_read DESC, readers DESC, 3, 1
		LIMIT $3`, out.Period.From, out.Period.To, top)
	if err != nil {
		return fmt.Errorf("insights top books: %w", err)
	}
	defer rows.Close()
	out.TopBooks = []entity.BookStat{}
	for rows.Next() {
		var book entity.BookStat
		if err := rows.Scan(&book.BookID, &book.Slug, &book.Title, &book.SecondsRead, &book.Readers, &book.ChaptersCompleted); err != nil {
			return fmt.Errorf("insights top books: %w", err)
		}
		out.TopBooks = append(out.TopBooks, book)
	}
	return rows.Err()
}

func topReaders(ctx context.Context, db *sql.DB, out *entity.Insights, top int) error {
	rows, err := db.QueryContext(ctx, `
		SELECT CAST(f.user_id AS VARCHAR), coalesce(u.name, '(deleted account)'),
		       `+seconds+` AS seconds_read,
		       count(DISTINCT CASE WHEN f.kind = 'complete' THEN f.chapter_id END) AS chapters_completed`+inPeriod+`
		LEFT JOIN dim_user u ON u.user_id = f.user_id
		WHERE f.user_id IS NOT NULL AND `+periodFilter+`
		GROUP BY f.user_id, u.name
		ORDER BY seconds_read DESC, chapters_completed DESC, 2, 1
		LIMIT $3`, out.Period.From, out.Period.To, top)
	if err != nil {
		return fmt.Errorf("insights top readers: %w", err)
	}
	defer rows.Close()
	out.TopReaders = []entity.ReaderStat{}
	for rows.Next() {
		var person entity.ReaderStat
		if err := rows.Scan(&person.UserID, &person.Name, &person.SecondsRead, &person.ChaptersCompleted); err != nil {
			return fmt.Errorf("insights top readers: %w", err)
		}
		out.TopReaders = append(out.TopReaders, person)
	}
	return rows.Err()
}

// plans is a snapshot of today, not of the period: the warehouse keeps only the
// plan a learner has now.
func plans(ctx context.Context, db *sql.DB, out *entity.Insights, _ int) error {
	rows, err := db.QueryContext(ctx, `
		SELECT coalesce(plan_code, 'none'), count(*) AS users
		FROM dim_user
		WHERE role = 'user' AND is_active
		GROUP BY 1
		ORDER BY users DESC, 1`)
	if err != nil {
		return fmt.Errorf("insights plans: %w", err)
	}
	defer rows.Close()
	out.Plans = []entity.PlanStat{}
	for rows.Next() {
		var plan entity.PlanStat
		if err := rows.Scan(&plan.PlanCode, &plan.Users); err != nil {
			return fmt.Errorf("insights plans: %w", err)
		}
		out.Plans = append(out.Plans, plan)
	}
	return rows.Err()
}
