package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app/analyticswire"
	authdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/dto"
	contentdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	readingdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/dto"
	userenum "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	userrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	userimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
	"golang.org/x/crypto/bcrypt"
)

// readingFixture is a real router on an isolated database with three accounts and
// this content, all created through the admin API like an author would:
//
//	book-one    published   one-a (published), one-b (published), one-draft (draft)
//	book-two    published   two-a (published)
//	book-draft  draft       draft-a (published chapter inside an unpublished book)
type readingFixture struct {
	t      *testing.T
	pool   *pgxpool.Pool
	router http.Handler
	admin  *http.Cookie
	member *http.Cookie
	other  *http.Cookie // a second learner
}

const adminBooks = "/api/v1/admin/books"

func newReadingFixture(t *testing.T) *readingFixture {
	t.Helper()
	pool := testutil.Postgres(t)
	ctx := context.Background()
	hash, err := bcrypt.GenerateFromPassword([]byte("fixture-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	hashed := string(hash)
	accounts := map[string]userenum.Role{"admin": userenum.RoleAdmin, "member": userenum.RoleUser, "other": userenum.RoleUser}
	for name, role := range accounts {
		if _, err := userimpl.New(pool).Create(ctx, userrepo.CreateUserParams{Email: name + "@example.com", Name: name, Role: role, PasswordHash: &hashed}); err != nil {
			t.Fatal(err)
		}
	}
	auth, err := app.NewAuthService(pool)
	if err != nil {
		t.Fatal(err)
	}
	// The analytics store is a file in a folder that the test framework removes.
	// Nothing opens it unless a test calls the insights endpoints.
	analytics, err := analyticswire.New(analyticswire.Options{DatabaseURL: pool.Config().ConnString(), DuckDBPath: filepath.Join(t.TempDir(), "warehouse.duckdb"), ExtensionDir: os.Getenv("DUCKDB_EXTENSION_DIR"), TimeZone: "Asia/Ho_Chi_Minh"})
	if err != nil {
		t.Fatal(err)
	}
	f := &readingFixture{t: t, pool: pool}
	f.router = app.NewRouter(app.Deps{DB: pool, Auth: auth, Content: app.NewContentService(pool), AdminContent: app.NewAdminContentService(pool), Reading: app.NewReadingService(pool), Analytics: analytics})
	login := func(name string) *http.Cookie {
		w := authRequest(t, f.router, "POST", "/api/v1/auth/login", authdto.LoginRequest{Email: name + "@example.com", Password: "fixture-password"}, nil, nil)
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		return w.Result().Cookies()[0]
	}
	f.admin, f.member, f.other = login("admin"), login("member"), login("other")

	f.createBook("book-one", "Book One")
	f.createChapter("book-one", "one-a", "Chapter One A", true)
	f.createChapter("book-one", "one-b", "Chapter One B", true)
	f.createChapter("book-one", "one-draft", "Draft chapter", false)
	f.setBookPublished("book-one", true)
	f.createBook("book-two", "Book Two")
	f.createChapter("book-two", "two-a", "Chapter Two A", true)
	f.setBookPublished("book-two", true)
	f.createBook("book-draft", "Draft Book")
	f.createChapter("book-draft", "draft-a", "Chapter in a draft book", true)
	return f
}

// adminDo sends a request as the admin and fails the test on an unexpected status.
func (f *readingFixture) adminDo(method, path string, body any, want int) *httptest.ResponseRecorder {
	f.t.Helper()
	w := authRequest(f.t, f.router, method, path, body, f.admin, nil)
	if w.Code != want {
		f.t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
	}
	return w
}

func (f *readingFixture) createBook(slug, title string) {
	f.t.Helper()
	f.adminDo("POST", adminBooks, map[string]any{"slug": slug, "title": title}, 201)
}

func (f *readingFixture) createChapter(book, slug, title string, publish bool) {
	f.t.Helper()
	root := adminBooks + "/" + book
	// The admin API uses updatedAt as a version: every write must quote the current one.
	parent := decodeAdmin[contentdto.AdminBookDetail](f.t, f.adminDo("GET", root, nil, 200))
	chapter := decodeAdmin[contentdto.AdminChapter](f.t, f.adminDo("POST", root+"/chapters", map[string]any{"updatedAt": parent.UpdatedAt, "slug": slug, "title": title, "bodyMd": "Text of " + slug + "."}, 201))
	if publish {
		f.adminDo("POST", root+"/chapters/"+slug+"/publish", map[string]any{"updatedAt": chapter.UpdatedAt}, 200)
	}
}

func (f *readingFixture) setBookPublished(book string, published bool) {
	f.t.Helper()
	root := adminBooks + "/" + book
	action := "/unpublish"
	if published {
		action = "/publish"
	}
	current := decodeAdmin[contentdto.AdminBookDetail](f.t, f.adminDo("GET", root, nil, 200))
	f.adminDo("POST", root+action, map[string]any{"updatedAt": current.UpdatedAt}, 200)
}

func (f *readingFixture) setChapterPublished(book, slug string, published bool) {
	f.t.Helper()
	path := adminBooks + "/" + book + "/chapters/" + slug
	action := "/unpublish"
	if published {
		action = "/publish"
	}
	current := decodeAdmin[contentdto.AdminChapter](f.t, f.adminDo("GET", path, nil, 200))
	f.adminDo("POST", path+action, map[string]any{"updatedAt": current.UpdatedAt}, 200)
}

// count runs a "SELECT count(*) ..." query.
func (f *readingFixture) count(query string, args ...any) int {
	f.t.Helper()
	var n int
	if err := f.pool.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
		f.t.Fatal(err)
	}
	return n
}

// sameProgress compares two items. Times are compared with Equal because == on
// time.Time also compares the time zone pointer, which can differ for the same instant.
func sameProgress(a, b readingdto.Progress) bool {
	sameTime := a.UpdatedAt.Equal(b.UpdatedAt)
	a.UpdatedAt, b.UpdatedAt = time.Time{}, time.Time{}
	return sameTime && a == b
}

// errorFields returns the "fields" object of a 422 validation response.
func errorFields(t *testing.T, w *httptest.ResponseRecorder) map[string]string {
	t.Helper()
	var body struct {
		Error struct {
			Code   string            `json:"code"`
			Fields map[string]string `json:"fields"`
		} `json:"error"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err, w.Body.String())
	}
	if body.Error.Code != "validation_failed" {
		t.Fatalf("error code %q, want validation_failed: %s", body.Error.Code, w.Body.String())
	}
	return body.Error.Fields
}

func TestReadingProgress(t *testing.T) {
	f := newReadingFixture(t)
	const listPath = "/api/v1/me/progress"
	savePath := func(book string) string { return "/api/v1/me/books/" + book + "/progress" }
	body := func(chapter, block string, offset int, percent float64) map[string]any {
		return map[string]any{"chapterSlug": chapter, "blockId": block, "offset": offset, "percent": percent}
	}
	save := func(cookie *http.Cookie, book string, payload any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := authRequest(t, f.router, "PUT", savePath(book), payload, cookie, nil)
		if w.Code != want {
			t.Fatalf("PUT %s: got %d want %d: %s", savePath(book), w.Code, want, w.Body.String())
		}
		return w
	}
	list := func(cookie *http.Cookie) []readingdto.Progress {
		t.Helper()
		w := authRequest(t, f.router, "GET", listPath, nil, cookie, nil)
		if w.Code != 200 {
			t.Fatalf("GET %s: got %d: %s", listPath, w.Code, w.Body.String())
		}
		return decodeAdmin[[]readingdto.Progress](t, w)
	}
	// slugs lists "book/chapter" per item, which makes order assertions easy to read.
	slugs := func(items []readingdto.Progress) string {
		parts := make([]string, 0, len(items))
		for _, item := range items {
			parts = append(parts, item.BookSlug+"/"+item.ChapterSlug)
		}
		return strings.Join(parts, " ")
	}

	t.Run("guests get 401 and admins 403", func(t *testing.T) {
		for _, item := range []struct{ method, path string }{{"GET", listPath}, {"PUT", savePath("book-one")}} {
			for _, tc := range []struct {
				cookie *http.Cookie
				code   int
			}{{nil, 401}, {f.admin, 403}} {
				w := authRequest(t, f.router, item.method, item.path, body("one-a", "p-1", 0, 1), tc.cookie, nil)
				if w.Code != tc.code {
					t.Fatalf("%s %s got %d want %d", item.method, item.path, w.Code, tc.code)
				}
			}
		}
		if n := f.count("SELECT count(*) FROM reading_progress"); n != 0 {
			t.Fatalf("rejected requests stored %d rows", n)
		}
	})

	t.Run("no progress is an empty array", func(t *testing.T) {
		w := authRequest(t, f.router, "GET", listPath, nil, f.member, nil)
		if w.Code != 200 || strings.TrimSpace(w.Body.String()) != "[]" {
			t.Fatalf("got %d %q, want 200 []", w.Code, w.Body.String())
		}
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control %q", got)
		}
	})

	t.Run("save answers with the stored item in the contract shape", func(t *testing.T) {
		before := time.Now().Add(-time.Minute)
		w := save(f.member, "book-one", body("one-a", "p-3", 42, 33.333), 200)
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control %q", got)
		}
		// Decode into a generic map to check the exact JSON keys the frontend relies on.
		var raw map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil {
			t.Fatal(err)
		}
		for _, key := range []string{"bookSlug", "bookTitle", "chapterSlug", "chapterTitle", "blockId", "offset", "percent", "updatedAt"} {
			if _, ok := raw[key]; !ok {
				t.Fatalf("response misses %q: %s", key, w.Body.String())
			}
		}
		if len(raw) != 8 {
			t.Fatalf("unexpected extra keys: %s", w.Body.String())
		}
		if _, err := time.Parse(time.RFC3339, raw["updatedAt"].(string)); err != nil {
			t.Fatalf("updatedAt is not RFC 3339: %v", err)
		}
		got := decodeAdmin[readingdto.Progress](t, w)
		want := readingdto.Progress{BookSlug: "book-one", BookTitle: "Book One", ChapterSlug: "one-a", ChapterTitle: "Chapter One A", BlockID: "p-3", Offset: 42, Percent: 33.33, UpdatedAt: got.UpdatedAt}
		if !sameProgress(got, want) { // percent is stored with two decimals
			t.Fatalf("got %+v want %+v", got, want)
		}
		if got.UpdatedAt.Before(before) || got.UpdatedAt.After(time.Now().Add(time.Minute)) {
			t.Fatalf("updatedAt %s is not the server time", got.UpdatedAt)
		}
	})

	t.Run("one row per book, newest first, per user", func(t *testing.T) {
		save(f.member, "book-two", body("two-a", "h-1", 0, 0), 200)
		if got := slugs(list(f.member)); got != "book-two/two-a book-one/one-a" {
			t.Fatalf("order after first saves: %s", got)
		}
		// Saving book-one again replaces its row and moves it to the top.
		updated := decodeAdmin[readingdto.Progress](t, save(f.member, "book-one", body("one-b", "code-7", 5, 100), 200))
		items := list(f.member)
		if got := slugs(items); got != "book-one/one-b book-two/two-a" {
			t.Fatalf("order after update: %s", got)
		}
		if !sameProgress(items[0], updated) || items[0].BlockID != "code-7" || items[0].Offset != 5 || items[0].Percent != 100 {
			t.Fatalf("list item %+v differs from saved %+v", items[0], updated)
		}
		if !items[0].UpdatedAt.After(items[1].UpdatedAt) {
			t.Fatal("list is not ordered by updatedAt descending")
		}
		if n := f.count("SELECT count(*) FROM reading_progress p JOIN users u ON u.id=p.user_id WHERE u.email='member@example.com'"); n != 2 {
			t.Fatalf("want one row per book (2), got %d", n)
		}
		// Another learner has their own rows.
		if got := list(f.other); len(got) != 0 {
			t.Fatalf("another user sees %+v", got)
		}
		save(f.other, "book-one", body("one-a", "p-1", 1, 1), 200)
		if got := slugs(list(f.other)); got != "book-one/one-a" {
			t.Fatalf("other user: %s", got)
		}
		if got := slugs(list(f.member)); got != "book-one/one-b book-two/two-a" {
			t.Fatalf("member changed by another user's save: %s", got)
		}
	})

	t.Run("unknown, unpublished or wrong-book targets are 404", func(t *testing.T) {
		rows := f.count("SELECT count(*) FROM reading_progress")
		for name, tc := range map[string]struct{ book, chapter string }{
			"unknown book":                {"no-such-book", "one-a"},
			"unknown chapter":             {"book-one", "no-such-chapter"},
			"draft chapter":               {"book-one", "one-draft"},
			"chapter of another book":     {"book-one", "two-a"},
			"chapter of unpublished book": {"book-draft", "draft-a"},
			"chapter slug not a slug":     {"book-one", "Not A Slug"},
			"book slug not a slug":        {"Book_One", "one-a"},
		} {
			w := save(f.member, tc.book, body(tc.chapter, "p-1", 0, 10), 404)
			if !strings.Contains(w.Body.String(), `"code":"not_found"`) {
				t.Fatalf("%s: %s", name, w.Body.String())
			}
		}
		if n := f.count("SELECT count(*) FROM reading_progress"); n != rows {
			t.Fatalf("404 requests changed the table: %d -> %d", rows, n)
		}
	})

	t.Run("bad values are rejected", func(t *testing.T) {
		rows := f.count("SELECT count(*) FROM reading_progress")
		for name, tc := range map[string]struct {
			payload map[string]any
			field   string
		}{
			"missing chapterSlug": {map[string]any{"blockId": "p-1", "offset": 0, "percent": 1}, "chapterSlug"},
			"empty blockId":       {body("one-a", "", 0, 1), "blockId"},
			"blockId too long":    {body("one-a", strings.Repeat("x", 201), 0, 1), "blockId"},
			"blockId control":     {body("one-a", "p-1\x00", 0, 1), "blockId"},
			"negative offset":     {body("one-a", "p-1", -1, 1), "offset"},
			"missing offset":      {map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "percent": 1}, "offset"},
			"offset too large":    {map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 2147483648, "percent": 1}, "offset"},
			"percent above 100":   {body("one-a", "p-1", 0, 100.01), "percent"},
			"negative percent":    {body("one-a", "p-1", 0, -0.5), "percent"},
			"missing percent":     {map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 0}, "percent"},
		} {
			fields := errorFields(t, save(f.member, "book-one", tc.payload, 422))
			if len(fields) != 1 || fields[tc.field] == "" {
				t.Fatalf("%s: want only field %q, got %v", name, tc.field, fields)
			}
		}
		// Every problem is reported at once.
		if fields := errorFields(t, save(f.member, "book-one", map[string]any{}, 422)); len(fields) != 4 {
			t.Fatalf("empty object: %v", fields)
		}
		// A 200-character block id made of multi-byte characters is still 200 characters.
		save(f.other, "book-two", body("two-a", strings.Repeat("é", 200), 0, 1), 200)
		// Wrong JSON types and unknown fields fail while reading the body: 400.
		save(f.member, "book-one", map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 1.5, "percent": 1}, 400)
		save(f.member, "book-one", map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 0, "percent": "half"}, 400)
		save(f.member, "book-one", map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 0, "percent": 1, "userId": "x"}, 400)
		save(f.member, "book-one", nil, 400)
		if n := f.count("SELECT count(*) FROM reading_progress"); n != rows+1 {
			t.Fatalf("rejected requests changed the table: %d -> %d", rows, n)
		}
	})

	t.Run("unpublished content is hidden but not forgotten", func(t *testing.T) {
		if got := slugs(list(f.member)); got != "book-one/one-b book-two/two-a" {
			t.Fatalf("starting point: %s", got)
		}
		f.setBookPublished("book-two", false)
		if got := slugs(list(f.member)); got != "book-one/one-b" {
			t.Fatalf("unpublished book still listed: %s", got)
		}
		save(f.member, "book-two", body("two-a", "h-1", 0, 0), 404)
		f.setChapterPublished("book-one", "one-b", false)
		if got := list(f.member); len(got) != 0 {
			t.Fatalf("unpublished chapter still listed: %+v", got)
		}
		// The rows are kept, so the position comes back when the content does.
		f.setBookPublished("book-two", true)
		f.setChapterPublished("book-one", "one-b", true)
		if got := slugs(list(f.member)); got != "book-one/one-b book-two/two-a" {
			t.Fatalf("after republishing: %s", got)
		}
	})

	t.Run("deleting a chapter removes the progress that pointed at it", func(t *testing.T) {
		path := adminBooks + "/book-two/chapters/two-a"
		current := decodeAdmin[contentdto.AdminChapter](t, f.adminDo("GET", path, nil, 200))
		f.adminDo("DELETE", path+"?confirm=true", map[string]any{"updatedAt": current.UpdatedAt}, 204)
		if got := slugs(list(f.member)); got != "book-one/one-b" {
			t.Fatalf("after chapter delete: %s", got)
		}
	})
}

func TestReadingEvents(t *testing.T) {
	f := newReadingFixture(t)
	const path = "/api/v1/events"
	const anon = "3f2b6c1e-8a4d-4e0b-9c7a-5d1f0e2a9b3c" // what crypto.randomUUID() gives a browser
	event := func(book, chapter, kind string, seconds int) map[string]any {
		return map[string]any{"bookSlug": book, "chapterSlug": chapter, "kind": kind, "seconds": seconds}
	}
	batch := func(anonID string, events ...map[string]any) map[string]any {
		return map[string]any{"anonId": anonID, "events": events}
	}
	post := func(cookie *http.Cookie, payload any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := authRequest(t, f.router, "POST", path, payload, cookie, nil)
		if w.Code != want {
			t.Fatalf("POST %s: got %d want %d: %s", path, w.Code, want, w.Body.String())
		}
		return w
	}
	total := func() int { return f.count("SELECT count(*) FROM reading_events") }

	t.Run("guest batch is stored without a user", func(t *testing.T) {
		w := post(nil, batch(anon,
			map[string]any{"bookSlug": "book-one", "kind": "open"}, // book-level: no chapterSlug, no seconds
			event("book-one", "one-a", "page", 30),
			event("book-one", "one-a", "complete", 3600),
		), 204)
		if w.Body.Len() != 0 {
			t.Fatalf("204 must have no body, got %q", w.Body.String())
		}
		if n := f.count("SELECT count(*) FROM reading_events WHERE user_id IS NULL AND anon_id=$1 AND created_at BETWEEN now()-interval '1 minute' AND now()+interval '1 minute'", anon); n != 3 {
			t.Fatalf("want 3 guest events stamped with the server time, got %d", n)
		}
		// Stored in request order, with slugs resolved to ids.
		rows, err := f.pool.Query(context.Background(), `SELECT b.slug, COALESCE(c.slug,''), e.kind, e.seconds
			FROM reading_events e JOIN books b ON b.id=e.book_id LEFT JOIN chapters c ON c.id=e.chapter_id ORDER BY e.id`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var got []string
		for rows.Next() {
			var book, chapter, kind string
			var seconds int
			if err := rows.Scan(&book, &chapter, &kind, &seconds); err != nil {
				t.Fatal(err)
			}
			got = append(got, fmt.Sprintf("%s|%s|%s|%d", book, chapter, kind, seconds))
		}
		if err := rows.Err(); err != nil {
			t.Fatal(err)
		}
		if want := "book-one||open|0 book-one|one-a|page|30 book-one|one-a|complete|3600"; strings.Join(got, " ") != want {
			t.Fatalf("stored %v, want %s", got, want)
		}
	})

	t.Run("signed-in batch takes the user from the session only", func(t *testing.T) {
		before := total()
		// The body has no user field at all: trying to send one is a malformed request.
		forged := batch(anon, event("book-one", "one-a", "page", 10))
		forged["userId"] = "00000000-0000-0000-0000-000000000000"
		post(f.member, forged, 400)
		forgedEvent := event("book-one", "one-a", "page", 10)
		forgedEvent["userId"] = "00000000-0000-0000-0000-000000000000"
		post(f.member, batch(anon, forgedEvent), 400)
		if total() != before {
			t.Fatal("a rejected batch was stored")
		}
		post(f.member, batch("member-browser-1", event("book-two", "two-a", "page", 12)), 204)
		if n := f.count("SELECT count(*) FROM reading_events e JOIN users u ON u.id=e.user_id WHERE u.email='member@example.com' AND e.anon_id='member-browser-1'"); n != 1 {
			t.Fatalf("want 1 event owned by the session user, got %d", n)
		}
		if total() != before+1 {
			t.Fatal("unexpected number of stored events")
		}
	})

	t.Run("admins are refused", func(t *testing.T) {
		before := total()
		post(f.admin, batch(anon, event("book-one", "one-a", "page", 10)), 403)
		if total() != before {
			t.Fatal("admin event was stored")
		}
	})

	t.Run("invalid batches are rejected as a whole", func(t *testing.T) {
		before := total()
		good := event("book-one", "one-a", "page", 10)
		tooMany := make([]map[string]any, 51)
		for i := range tooMany {
			tooMany[i] = good
		}
		for name, tc := range map[string]struct {
			payload map[string]any
			field   string
		}{
			"bad kind":         {batch(anon, good, event("book-one", "one-a", "scroll", 1)), "events[1].kind"},
			"missing kind":     {batch(anon, map[string]any{"bookSlug": "book-one"}), "events[0].kind"},
			"missing bookSlug": {batch(anon, map[string]any{"kind": "open"}), "events[0].bookSlug"},
			"seconds too big":  {batch(anon, event("book-one", "one-a", "page", 3601)), "events[0].seconds"},
			"negative seconds": {batch(anon, event("book-one", "one-a", "page", -1)), "events[0].seconds"},
			"51 events":        {batch(anon, tooMany...), "events"},
			"no events":        {batch(anon), "events"},
			"events missing":   {map[string]any{"anonId": anon}, "events"},
			"anonId too short": {batch("short", good), "anonId"},
			"anonId bad chars": {batch("not allowed!", good), "anonId"},
			"anonId too long":  {batch(strings.Repeat("a", 65), good), "anonId"},
		} {
			fields := errorFields(t, post(nil, tc.payload, 422))
			if len(fields) != 1 || fields[tc.field] == "" {
				t.Fatalf("%s: want only field %q, got %v", name, tc.field, fields)
			}
		}
		// Exactly 50 events is still fine.
		post(nil, batch(anon, tooMany[:50]...), 204)
		if total() != before+50 {
			t.Fatalf("want 50 new events, got %d", total()-before)
		}
		// Malformed JSON and wrong types fail while reading the body: 400.
		post(nil, nil, 400)
		post(nil, batch(anon, map[string]any{"bookSlug": "book-one", "kind": "page", "seconds": 1.5}), 400)
		post(nil, map[string]any{"anonId": anon, "events": "open"}, 400)
		w := httptest.NewRecorder()
		f.router.ServeHTTP(w, httptest.NewRequest("POST", path, strings.NewReader(`{"anonId":`)))
		if w.Code != 400 {
			t.Fatalf("truncated JSON: got %d", w.Code)
		}
		if total() != before+50 {
			t.Fatal("a rejected batch was stored")
		}
	})

	t.Run("events for unknown or unpublished content are skipped silently", func(t *testing.T) {
		before := total()
		post(f.member, batch(anon,
			event("no-such-book", "", "open", 0),
			event("book-one", "no-such-chapter", "page", 5),
			event("book-one", "two-a", "page", 5),      // chapter of another book
			event("book-one", "one-draft", "page", 5),  // draft chapter
			event("book-draft", "draft-a", "page", 5),  // unpublished book
			event("book-draft", "", "open", 0),         // unpublished book, book-level
			event("Not A Slug", "one-a", "page", 5),    // cannot be a slug at all
			event("book-one", "Not A Slug", "page", 5), // cannot be a slug at all
			event("book-two", "two-a", "complete", 7),  // the only valid one
		), 204)
		if total() != before+1 {
			t.Fatalf("want exactly 1 stored event, got %d", total()-before)
		}
		if n := f.count("SELECT count(*) FROM reading_events e JOIN chapters c ON c.id=e.chapter_id WHERE c.slug='two-a' AND e.kind='complete' AND e.seconds=7"); n != 1 {
			t.Fatal("the valid event of a mixed batch was not stored")
		}
		// A batch with nothing storable is still a success.
		post(nil, batch(anon, event("no-such-book", "", "open", 0)), 204)
		if total() != before+1 {
			t.Fatal("unknown book was stored")
		}
	})

	t.Run("works as a same-origin sendBeacon and blocks cross-site posts", func(t *testing.T) {
		before := total()
		payload := `{"anonId":"` + anon + `","events":[{"bookSlug":"book-one","chapterSlug":"one-a","kind":"page","seconds":30}]}`
		// send imitates the browser: only the headers the browser itself adds.
		send := func(headers map[string]string) int {
			r := httptest.NewRequest("POST", path, strings.NewReader(payload)) // Host: example.com
			for key, value := range headers {
				r.Header.Set(key, value)
			}
			w := httptest.NewRecorder()
			f.router.ServeHTTP(w, r)
			return w.Code
		}
		// navigator.sendBeacon(url, new Blob([json], {type: "application/json"}))
		if code := send(map[string]string{"Content-Type": "application/json", "Origin": "http://example.com", "Sec-Fetch-Site": "same-origin"}); code != 204 {
			t.Fatalf("same-origin beacon with a JSON blob: got %d", code)
		}
		// navigator.sendBeacon(url, json) sends text/plain; the body is still read as JSON.
		if code := send(map[string]string{"Content-Type": "text/plain;charset=UTF-8", "Origin": "http://example.com", "Sec-Fetch-Site": "same-origin"}); code != 204 {
			t.Fatalf("same-origin beacon with a string: got %d", code)
		}
		// Older browsers send no Sec-Fetch-Site; Origin is then compared with Host.
		if code := send(map[string]string{"Content-Type": "application/json", "Origin": "http://example.com"}); code != 204 {
			t.Fatalf("same-origin beacon without Sec-Fetch-Site: got %d", code)
		}
		if total() != before+3 {
			t.Fatalf("want 3 beacon events, got %d", total()-before)
		}
		if code := send(map[string]string{"Content-Type": "application/json", "Origin": "https://evil.example", "Sec-Fetch-Site": "cross-site"}); code != 403 {
			t.Fatalf("cross-site post: got %d", code)
		}
		if code := send(map[string]string{"Content-Type": "text/plain", "Origin": "https://evil.example"}); code != 403 {
			t.Fatalf("cross-origin post without Sec-Fetch-Site: got %d", code)
		}
		if total() != before+3 {
			t.Fatal("a cross-site event was stored")
		}
	})

	t.Run("deleting an account keeps its events without the user", func(t *testing.T) {
		owned := f.count("SELECT count(*) FROM reading_events WHERE user_id IS NOT NULL")
		before := total()
		if owned == 0 {
			t.Fatal("fixture: expected events owned by a user")
		}
		if _, err := f.pool.Exec(context.Background(), "DELETE FROM users WHERE email='member@example.com'"); err != nil {
			t.Fatal(err)
		}
		if total() != before || f.count("SELECT count(*) FROM reading_events WHERE user_id IS NOT NULL") != 0 {
			t.Fatal("ON DELETE SET NULL should keep the events and clear user_id")
		}
	})
}
