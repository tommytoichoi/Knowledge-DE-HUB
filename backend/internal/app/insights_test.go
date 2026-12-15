package app_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	analyticsdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
)

// TestInsights covers the admin dashboard API (ANA-03): PostgreSQL is seeded, the
// endpoint answers from DuckDB, and the numbers are compared with SQL written by
// hand against PostgreSQL and with totals worked out on paper. The subtests share
// one fixture and run in order.
//
// Days are days in Viet Nam (UTC+7), so 17:00 UTC is midnight. The period under
// test is November 2026.
func TestInsights(t *testing.T) {
	f := newReadingFixture(t)
	ctx := context.Background()
	const root = "/api/v1/admin/insights"
	const november = root + "?from=2026-11-01&to=2026-11-30"
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := f.pool.Exec(ctx, query, args...); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}
	do := func(method, path string, cookie *http.Cookie, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := authRequest(t, f.router, method, path, nil, cookie, nil)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	get := func(path string) analyticsdto.InsightsResponse {
		t.Helper()
		return decodeAdmin[analyticsdto.InsightsResponse](t, do("GET", path, f.admin, 200))
	}
	sync := func(path string) entity.SyncReport {
		t.Helper()
		return decodeAdmin[entity.SyncReport](t, do("POST", path, f.admin, 200))
	}

	// Accounts: the fixture made admin, member and other just now; move them into the story.
	exec(`UPDATE users SET created_at = '2026-10-15 03:00+00' WHERE email = 'admin@example.com'`)
	exec(`UPDATE users SET created_at = '2026-11-03 02:00+00' WHERE email = 'member@example.com'`)
	exec(`UPDATE users SET created_at = '2026-10-31 17:30+00' WHERE email = 'other@example.com'`) // 1 Nov, 00:30
	exec(`INSERT INTO users (email, name, role, is_active, created_at) VALUES
		('late@example.com', 'late', 'user', true, '2026-11-30 17:00+00'),     -- 1 Dec, 00:00: outside
		('gone@example.com', 'gone', 'user', false, '2026-11-20 05:00+00')`) // signed up in November, inactive now
	exec(`UPDATE user_plans SET plan_code = 'pro' WHERE user_id = (SELECT id FROM users WHERE email = 'other@example.com')`)

	// add stores one reading event. email "" makes it a guest event.
	add := func(email, anon, chapter, kind string, seconds int, at string) {
		t.Helper()
		exec(`INSERT INTO reading_events (user_id, anon_id, book_id, chapter_id, kind, seconds, created_at)
			SELECT (SELECT id FROM users WHERE email = $1), $2, c.book_id, c.id, $4, $5, $6::timestamptz
			FROM chapters c WHERE c.slug = $3`, email, anon, chapter, kind, seconds, at)
	}
	const member, other = "member@example.com", "other@example.com"
	add(member, "anon-000m", "one-a", "open", 0, "2026-11-10 01:00+00")
	add(member, "anon-000m", "one-a", "page", 40, "2026-11-10 01:01+00")
	add(member, "anon-000m", "one-a", "page", 20, "2026-11-10 01:02+00")
	add(member, "anon-000m", "one-a", "complete", 0, "2026-11-10 01:03+00")
	add(member, "anon-000m", "one-a", "complete", 0, "2026-11-12 01:00+00") // read again: still one chapter
	add(member, "anon-000m", "two-a", "page", 30, "2026-11-10 17:30+00")    // 11 Nov, 00:30
	add(other, "anon-000o", "one-a", "page", 100, "2026-11-11 03:00+00")
	add(other, "anon-000o", "one-a", "complete", 0, "2026-11-11 03:05+00")
	add(other, "anon-000o", "one-b", "page", 50, "2026-11-30 16:59+00")       // 30 Nov, 23:59: inside
	add(other, "anon-000o", "one-b", "complete", 0, "2026-11-30 16:59:30+00") // inside
	add(other, "anon-000o", "one-b", "page", 500, "2026-11-30 17:00+00")      // 1 Dec, 00:00: outside
	add("", "anon-000a", "one-a", "open", 0, "2026-11-11 04:00+00")
	add("", "anon-000a", "one-a", "page", 15, "2026-11-11 04:01+00")
	add("", "anon-000a", "one-a", "complete", 0, "2026-11-11 04:10+00")
	add("", "anon-000b", "two-a", "page", 5, "2026-11-12 04:00+00")
	add(member, "anon-000m", "one-a", "page", 999, "2026-10-31 16:59+00") // 31 Oct, 23:59: outside
	add(member, "anon-000m", "one-b", "page", 7, "2026-10-31 17:00+00")   // 1 Nov, 00:00: inside

	t.Run("guests get 401 and learners 403", func(t *testing.T) {
		for _, c := range []struct{ method, path string }{{"GET", root}, {"POST", root + "/sync"}} {
			do(c.method, c.path, nil, 401)
			do(c.method, c.path, f.member, 403)
		}
	})

	var nov analyticsdto.InsightsResponse
	t.Run("the first request loads the warehouse by itself", func(t *testing.T) {
		before := time.Now().Add(-time.Minute)
		w := do("GET", november, f.admin, 200)
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control %q", got)
		}
		nov = decodeAdmin[analyticsdto.InsightsResponse](t, w)
		if nov.From != "2026-11-01" || nov.To != "2026-11-30" || nov.TimeZone != "Asia/Ho_Chi_Minh" || !nov.InSync || nov.SyncedAt.Before(before) {
			t.Fatalf("header fields: %+v", nov)
		}
	})

	t.Run("the totals match the numbers worked out by hand", func(t *testing.T) {
		want := analyticsdto.InsightsSummary{ActiveReaders: 2, GuestVisitors: 2, SecondsRead: 267, ChaptersCompleted: 4, NewSignups: 3}
		if nov.Summary != want {
			t.Fatalf("summary %+v want %+v", nov.Summary, want)
		}
	})

	t.Run("the totals match SQL written against PostgreSQL", func(t *testing.T) {
		var want analyticsdto.InsightsSummary
		err := f.pool.QueryRow(ctx, `
			SELECT count(DISTINCT user_id),
			       count(DISTINCT anon_id) FILTER (WHERE user_id IS NULL),
			       coalesce(sum(seconds), 0),
			       count(DISTINCT (coalesce(user_id::text, 'guest:' || anon_id), chapter_id)) FILTER (WHERE kind = 'complete')
			FROM reading_events
			WHERE (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN '2026-11-01' AND '2026-11-30'`).
			Scan(&want.ActiveReaders, &want.GuestVisitors, &want.SecondsRead, &want.ChaptersCompleted)
		if err != nil {
			t.Fatal(err)
		}
		err = f.pool.QueryRow(ctx, `
			SELECT count(*) FROM users
			WHERE role = 'user' AND (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN '2026-11-01' AND '2026-11-30'`).Scan(&want.NewSignups)
		if err != nil {
			t.Fatal(err)
		}
		if nov.Summary != want {
			t.Fatalf("API %+v, PostgreSQL %+v", nov.Summary, want)
		}
	})

	t.Run("every day of the period is listed, quiet days as zeros", func(t *testing.T) {
		if len(nov.Daily) != 30 || nov.Daily[0].Date != "2026-11-01" || nov.Daily[29].Date != "2026-11-30" {
			t.Fatalf("days: %d, %+v", len(nov.Daily), nov.Daily)
		}
		want := map[string]analyticsdto.InsightsDay{
			"2026-11-01": {ActiveReaders: 1, SecondsRead: 7, NewSignups: 1},
			"2026-11-03": {NewSignups: 1},
			"2026-11-10": {ActiveReaders: 1, SecondsRead: 60, ChaptersCompleted: 1},
			"2026-11-11": {ActiveReaders: 2, SecondsRead: 145, ChaptersCompleted: 2},
			"2026-11-12": {ActiveReaders: 1, SecondsRead: 5, ChaptersCompleted: 1},
			"2026-11-20": {NewSignups: 1},
			"2026-11-30": {ActiveReaders: 1, SecondsRead: 50, ChaptersCompleted: 1},
		}
		var seconds int64
		for _, day := range nov.Daily {
			expected := want[day.Date] // a day that is not in the map must be all zeros
			expected.Date = day.Date
			if day != expected {
				t.Errorf("%s: %+v want %+v", day.Date, day, expected)
			}
			seconds += day.SecondsRead
		}
		if seconds != nov.Summary.SecondsRead {
			t.Fatalf("the days add up to %d seconds, the summary says %d", seconds, nov.Summary.SecondsRead)
		}
		// The same series from PostgreSQL.
		rows, err := f.pool.Query(ctx, `
			SELECT to_char((created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM-DD'), sum(seconds)
			FROM reading_events
			WHERE (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN '2026-11-01' AND '2026-11-30'
			GROUP BY 1`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		fromPostgres := map[string]int64{}
		for rows.Next() {
			var day string
			var n int64
			if err := rows.Scan(&day, &n); err != nil {
				t.Fatal(err)
			}
			fromPostgres[day] = n
		}
		for _, day := range nov.Daily {
			if day.SecondsRead != fromPostgres[day.Date] {
				t.Errorf("%s: API %d seconds, PostgreSQL %d", day.Date, day.SecondsRead, fromPostgres[day.Date])
			}
		}
	})

	t.Run("most read books and top readers", func(t *testing.T) {
		if len(nov.TopBooks) != 2 || len(nov.TopReaders) != 2 {
			t.Fatalf("books %+v readers %+v", nov.TopBooks, nov.TopReaders)
		}
		one, two := nov.TopBooks[0], nov.TopBooks[1]
		if one.Slug != "book-one" || one.Title != "Book One" || one.SecondsRead != 232 || one.Readers != 3 || one.ChaptersCompleted != 4 || len(one.BookID) != 36 {
			t.Fatalf("first book %+v", one)
		}
		if two.Slug != "book-two" || two.SecondsRead != 35 || two.Readers != 2 || two.ChaptersCompleted != 0 {
			t.Fatalf("second book %+v", two)
		}
		first, second := nov.TopReaders[0], nov.TopReaders[1]
		if first.Name != "other" || first.SecondsRead != 150 || first.ChaptersCompleted != 2 || len(first.UserID) != 36 {
			t.Fatalf("first reader %+v", first)
		}
		if second.Name != "member" || second.SecondsRead != 97 || second.ChaptersCompleted != 1 {
			t.Fatalf("second reader %+v", second)
		}
		// Seconds per book from PostgreSQL.
		for _, book := range nov.TopBooks {
			var seconds int64
			err := f.pool.QueryRow(ctx, `
				SELECT coalesce(sum(e.seconds), 0) FROM reading_events e JOIN books b ON b.id = e.book_id
				WHERE b.slug = $1 AND (e.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN '2026-11-01' AND '2026-11-30'`, book.Slug).Scan(&seconds)
			if err != nil || seconds != book.SecondsRead {
				t.Fatalf("%s: API %d seconds, PostgreSQL %d (%v)", book.Slug, book.SecondsRead, seconds, err)
			}
		}
	})

	t.Run("plans count the active learners of today", func(t *testing.T) {
		want := []analyticsdto.InsightsPlan{{PlanCode: "free", Users: 2}, {PlanCode: "pro", Users: 1}}
		if len(nov.Plans) != 2 || nov.Plans[0] != want[0] || nov.Plans[1] != want[1] {
			t.Fatalf("plans %+v want %+v", nov.Plans, want)
		}
	})

	t.Run("a single day and a period without data", func(t *testing.T) {
		day := get(root + "?from=2026-11-11&to=2026-11-11")
		if len(day.Daily) != 1 || day.Summary.SecondsRead != 145 || day.Summary.ActiveReaders != 2 || day.Summary.GuestVisitors != 1 || len(day.TopBooks) != 2 {
			t.Fatalf("11 November: %+v", day)
		}
		w := do("GET", root+"?from=2020-01-01&to=2020-01-02", f.admin, 200)
		empty := decodeAdmin[analyticsdto.InsightsResponse](t, w)
		if len(empty.Daily) != 2 || empty.Summary != (analyticsdto.InsightsSummary{}) {
			t.Fatalf("empty period: %+v", empty)
		}
		// Empty lists are written as [], never null.
		for _, key := range []string{`"topBooks":[]`, `"topReaders":[]`} {
			if !strings.Contains(w.Body.String(), key) {
				t.Fatalf("missing %s in %s", key, w.Body.String())
			}
		}
	})

	t.Run("without dates the period is the last 30 days", func(t *testing.T) {
		location, err := time.LoadLocation("Asia/Ho_Chi_Minh")
		if err != nil {
			t.Fatal(err)
		}
		today := time.Now().In(location)
		out := get(root)
		if out.To != today.Format("2006-01-02") || out.From != today.AddDate(0, 0, -29).Format("2006-01-02") || len(out.Daily) != 30 {
			t.Fatalf("default period %s .. %s with %d days", out.From, out.To, len(out.Daily))
		}
		only := get(root + "?to=2026-11-30")
		if only.From != "2026-11-01" || only.To != "2026-11-30" {
			t.Fatalf("only to: %s .. %s", only.From, only.To)
		}
	})

	t.Run("bad periods are refused", func(t *testing.T) {
		cases := map[string]string{
			"?from=yesterday":                    "from",
			"?to=2026-13-01":                     "to",
			"?from=2026-11-30&to=2026-11-01":     "from",
			"?from=2025-01-01&to=2026-11-30":     "to",
			"?from=2026-11-01&to=30%2F11%2F2026": "to",
		}
		for query, field := range cases {
			w := do("GET", root+query, f.admin, 422)
			if !strings.Contains(w.Body.String(), `"`+field+`"`) {
				t.Errorf("%s: want field %s in %s", query, field, w.Body.String())
			}
		}
		// 366 days are allowed, 367 are not.
		get(root + "?from=2025-11-30&to=2026-11-30")
		do("GET", root+"?from=2025-11-29&to=2026-11-30", f.admin, 422)
		do("POST", root+"/sync?mode=sideways", f.admin, 400)
	})

	t.Run("new events show up after a sync, not before", func(t *testing.T) {
		add(member, "anon-000m", "two-a", "page", 33, "2026-11-15 02:00+00")
		if got := get(november).Summary.SecondsRead; got != 267 {
			t.Fatalf("before the sync: %d seconds, want the old 267", got)
		}
		report := sync(root + "/sync")
		if report.Mode != entity.SyncIncremental || report.FactReadingAdded != 1 || !report.InSync {
			t.Fatalf("report %+v", report)
		}
		after := get(november)
		if after.Summary.SecondsRead != 300 || !after.SyncedAt.After(nov.SyncedAt) {
			t.Fatalf("after the sync: %d seconds, synced %s (before %s)", after.Summary.SecondsRead, after.SyncedAt, nov.SyncedAt)
		}
	})

	t.Run("deleted rows are flagged until a full sync", func(t *testing.T) {
		// Deleting a book deletes its events in PostgreSQL.
		exec(`DELETE FROM books WHERE slug = 'book-two'`)
		if report := sync(root + "/sync"); report.InSync {
			t.Fatalf("incremental after a delete: %+v", report)
		}
		stale := get(november)
		if stale.InSync || len(stale.TopBooks) != 2 || stale.TopBooks[1].Title != "(deleted book)" || stale.TopBooks[1].Slug != "" {
			t.Fatalf("stale answer: inSync=%v books=%+v", stale.InSync, stale.TopBooks)
		}
		if report := sync(root + "/sync?mode=full"); !report.InSync || report.Mode != entity.SyncFull {
			t.Fatalf("full sync: %+v", report)
		}
		fresh := get(november)
		if !fresh.InSync || len(fresh.TopBooks) != 1 || fresh.Summary.SecondsRead != 232 {
			t.Fatalf("after the full sync: %+v", fresh)
		}
	})
}
