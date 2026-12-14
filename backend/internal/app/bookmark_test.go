package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	contentdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	readingdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/dto"
)

// sameBookmark compares two items; see sameProgress for why times use Equal.
func sameBookmark(a, b readingdto.Bookmark) bool {
	sameTime := a.UpdatedAt.Equal(b.UpdatedAt)
	a.UpdatedAt, b.UpdatedAt = time.Time{}, time.Time{}
	return sameTime && a == b
}

// TestBookmark covers the bookmark ribbon (RDR-03). The subtests share one fixture
// and run in order, so each one starts from the state the previous one left.
func TestBookmark(t *testing.T) {
	f := newReadingFixture(t)
	path := func(book string) string { return "/api/v1/me/books/" + book + "/bookmark" }
	body := func(chapter, block string, offset int) map[string]any {
		return map[string]any{"chapterSlug": chapter, "blockId": block, "offset": offset}
	}
	// do sends one request and fails the test on an unexpected status.
	do := func(method string, cookie *http.Cookie, book string, payload any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := authRequest(t, f.router, method, path(book), payload, cookie, nil)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path(book), w.Code, want, w.Body.String())
		}
		return w
	}
	put := func(cookie *http.Cookie, book string, payload any, want int) *httptest.ResponseRecorder {
		t.Helper()
		return do("PUT", cookie, book, payload, want)
	}
	// get expects a bookmark and returns it.
	get := func(cookie *http.Cookie, book string) readingdto.Bookmark {
		t.Helper()
		return decodeAdmin[readingdto.Bookmark](t, do("GET", cookie, book, nil, 200))
	}
	// none expects the "nothing to show" answer: 204 with an empty body.
	none := func(cookie *http.Cookie, book string) {
		t.Helper()
		w := do("GET", cookie, book, nil, 204)
		if w.Body.Len() != 0 {
			t.Fatalf("204 must have no body, got %q", w.Body.String())
		}
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control on 204: %q", got)
		}
	}
	remove := func(cookie *http.Cookie, book string, want int) *httptest.ResponseRecorder {
		t.Helper()
		return do("DELETE", cookie, book, nil, want)
	}
	total := func() int { return f.count("SELECT count(*) FROM bookmarks") }
	ownedBy := func(name string) int {
		return f.count("SELECT count(*) FROM bookmarks m JOIN users u ON u.id=m.user_id WHERE u.email=$1", name+"@example.com")
	}

	t.Run("guests get 401 and admins 403", func(t *testing.T) {
		for _, method := range []string{"GET", "PUT", "DELETE"} {
			do(method, nil, "book-one", body("one-a", "p-1", 0), 401)
			do(method, f.admin, "book-one", body("one-a", "p-1", 0), 403)
		}
		if n := total(); n != 0 {
			t.Fatalf("rejected requests stored %d rows", n)
		}
	})

	t.Run("no bookmark is 204, not 404", func(t *testing.T) {
		none(f.member, "book-one")
	})

	var first readingdto.Bookmark
	t.Run("put stores it and get returns the same item", func(t *testing.T) {
		before := time.Now().Add(-time.Minute)
		w := put(f.member, "book-one", body("one-a", "p-3", 42), 200)
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control %q", got)
		}
		// Decode into a generic map to check the exact JSON keys the frontend relies on.
		var raw map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil {
			t.Fatal(err)
		}
		for _, key := range []string{"bookSlug", "chapterSlug", "chapterTitle", "blockId", "offset", "updatedAt"} {
			if _, ok := raw[key]; !ok {
				t.Fatalf("response misses %q: %s", key, w.Body.String())
			}
		}
		if len(raw) != 6 {
			t.Fatalf("unexpected extra keys: %s", w.Body.String())
		}
		if _, err := time.Parse(time.RFC3339, raw["updatedAt"].(string)); err != nil {
			t.Fatalf("updatedAt is not RFC 3339: %v", err)
		}
		first = decodeAdmin[readingdto.Bookmark](t, w)
		want := readingdto.Bookmark{BookSlug: "book-one", ChapterSlug: "one-a", ChapterTitle: "Chapter One A", BlockID: "p-3", Offset: 42, UpdatedAt: first.UpdatedAt}
		if !sameBookmark(first, want) {
			t.Fatalf("got %+v want %+v", first, want)
		}
		if first.UpdatedAt.Before(before) || first.UpdatedAt.After(time.Now().Add(time.Minute)) {
			t.Fatalf("updatedAt %s is not the server time", first.UpdatedAt)
		}

		w = do("GET", f.member, "book-one", nil, 200)
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control on GET: %q", got)
		}
		if got := decodeAdmin[readingdto.Bookmark](t, w); !sameBookmark(got, first) {
			t.Fatalf("GET %+v differs from PUT %+v", got, first)
		}
		// A bookmark in one book says nothing about another book.
		none(f.member, "book-two")
	})

	t.Run("a second put moves the one bookmark", func(t *testing.T) {
		moved := decodeAdmin[readingdto.Bookmark](t, put(f.member, "book-one", body("one-b", "code-7", 5), 200))
		want := readingdto.Bookmark{BookSlug: "book-one", ChapterSlug: "one-b", ChapterTitle: "Chapter One B", BlockID: "code-7", Offset: 5, UpdatedAt: moved.UpdatedAt}
		if !sameBookmark(moved, want) {
			t.Fatalf("got %+v want %+v", moved, want)
		}
		if !moved.UpdatedAt.After(first.UpdatedAt) {
			t.Fatalf("updatedAt did not advance: %s -> %s", first.UpdatedAt, moved.UpdatedAt)
		}
		if got := get(f.member, "book-one"); !sameBookmark(got, moved) {
			t.Fatalf("GET %+v differs from the moved bookmark %+v", got, moved)
		}
		if n := total(); n != 1 {
			t.Fatalf("want exactly one row, got %d", n)
		}
		// created_at keeps the moment the ribbon was first placed.
		if n := f.count("SELECT count(*) FROM bookmarks WHERE created_at < updated_at"); n != 1 {
			t.Fatal("created_at should stay at the first save while updated_at moves")
		}
	})

	t.Run("each learner has their own bookmark", func(t *testing.T) {
		mine := get(f.member, "book-one")
		none(f.other, "book-one")
		theirs := decodeAdmin[readingdto.Bookmark](t, put(f.other, "book-one", body("one-a", "p-1", 1), 200))
		if got := get(f.other, "book-one"); !sameBookmark(got, theirs) {
			t.Fatalf("other user: got %+v want %+v", got, theirs)
		}
		if got := get(f.member, "book-one"); !sameBookmark(got, mine) {
			t.Fatalf("member changed by another user's put: %+v", got)
		}
		if ownedBy("member") != 1 || ownedBy("other") != 1 {
			t.Fatalf("want one row each, got member=%d other=%d", ownedBy("member"), ownedBy("other"))
		}
		remove(f.other, "book-one", 204)
		none(f.other, "book-one")
		if got := get(f.member, "book-one"); !sameBookmark(got, mine) {
			t.Fatalf("member changed by another user's delete: %+v", got)
		}
	})

	t.Run("bookmark and reading progress do not affect each other", func(t *testing.T) {
		const progressPath = "/api/v1/me/books/book-one/progress"
		progress := func() []readingdto.Progress {
			t.Helper()
			w := authRequest(t, f.router, "GET", "/api/v1/me/progress", nil, f.member, nil)
			if w.Code != 200 {
				t.Fatalf("GET progress: %d %s", w.Code, w.Body.String())
			}
			return decodeAdmin[[]readingdto.Progress](t, w)
		}
		// A bookmark alone creates no reading position.
		if got := progress(); len(got) != 0 {
			t.Fatalf("placing a bookmark created progress: %+v", got)
		}
		bookmark := get(f.member, "book-one")

		// Reading on (progress moves to another chapter) leaves the ribbon where it was.
		w := authRequest(t, f.router, "PUT", progressPath, map[string]any{"chapterSlug": "one-a", "blockId": "p-9", "offset": 7, "percent": 10}, f.member, nil)
		if w.Code != 200 {
			t.Fatalf("PUT progress: %d %s", w.Code, w.Body.String())
		}
		saved := decodeAdmin[readingdto.Progress](t, w)
		if got := get(f.member, "book-one"); !sameBookmark(got, bookmark) {
			t.Fatalf("saving progress moved the bookmark: %+v", got)
		}

		// Moving the ribbon, and removing it, leave the reading position alone.
		put(f.member, "book-one", body("one-a", "h-2", 0), 200)
		if got := progress(); len(got) != 1 || !sameProgress(got[0], saved) {
			t.Fatalf("moving the bookmark changed progress: %+v", got)
		}
		remove(f.member, "book-one", 204)
		if got := progress(); len(got) != 1 || !sameProgress(got[0], saved) {
			t.Fatalf("deleting the bookmark changed progress: %+v", got)
		}
		if n := f.count("SELECT count(*) FROM reading_progress"); n != 1 {
			t.Fatalf("want 1 progress row, got %d", n)
		}
		// Put the ribbon back for the subtests below.
		put(f.member, "book-one", body("one-b", "code-7", 5), 200)
	})

	t.Run("unknown or unpublished book is 404 on all three", func(t *testing.T) {
		rows := total()
		for name, tc := range map[string]struct{ book, chapter string }{
			"unknown book":         {"no-such-book", "one-a"},
			"unpublished book":     {"book-draft", "draft-a"},
			"book slug not a slug": {"Book_One", "one-a"},
		} {
			for _, method := range []string{"GET", "PUT", "DELETE"} {
				w := do(method, f.member, tc.book, body(tc.chapter, "p-1", 0), 404)
				if !strings.Contains(w.Body.String(), `"code":"not_found"`) {
					t.Fatalf("%s %s: %s", method, name, w.Body.String())
				}
			}
		}
		if n := total(); n != rows {
			t.Fatalf("404 requests changed the table: %d -> %d", rows, n)
		}
	})

	t.Run("unknown, unpublished or wrong-book chapter is 404 on put", func(t *testing.T) {
		before := get(f.member, "book-one")
		for name, tc := range map[string]string{
			"unknown chapter":         "no-such-chapter",
			"draft chapter":           "one-draft",
			"chapter of another book": "two-a",
			"chapter slug not a slug": "Not A Slug",
		} {
			w := put(f.member, "book-one", body(tc, "p-1", 0), 404)
			if !strings.Contains(w.Body.String(), `"code":"not_found"`) {
				t.Fatalf("%s: %s", name, w.Body.String())
			}
		}
		// A refused put must not move the existing bookmark.
		if got := get(f.member, "book-one"); !sameBookmark(got, before) {
			t.Fatalf("a 404 put changed the bookmark: %+v", got)
		}
	})

	t.Run("bad values are rejected", func(t *testing.T) {
		before := get(f.member, "book-one")
		rows := total()
		for name, tc := range map[string]struct {
			payload map[string]any
			field   string
		}{
			"missing chapterSlug": {map[string]any{"blockId": "p-1", "offset": 0}, "chapterSlug"},
			"empty chapterSlug":   {body("", "p-1", 0), "chapterSlug"},
			"missing blockId":     {map[string]any{"chapterSlug": "one-a", "offset": 0}, "blockId"},
			"empty blockId":       {body("one-a", "", 0), "blockId"},
			"blockId too long":    {body("one-a", strings.Repeat("x", 201), 0), "blockId"},
			"blockId control":     {body("one-a", "p-1\n", 0), "blockId"},
			"negative offset":     {body("one-a", "p-1", -1), "offset"},
			"missing offset":      {map[string]any{"chapterSlug": "one-a", "blockId": "p-1"}, "offset"},
			"offset too large":    {map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 2147483648}, "offset"},
		} {
			fields := errorFields(t, put(f.member, "book-one", tc.payload, 422))
			if len(fields) != 1 || fields[tc.field] == "" {
				t.Fatalf("%s: want only field %q, got %v", name, tc.field, fields)
			}
		}
		// Every problem is reported at once.
		if fields := errorFields(t, put(f.member, "book-one", map[string]any{}, 422)); len(fields) != 3 {
			t.Fatalf("empty object: %v", fields)
		}
		// Validation comes before the lookup, exactly as for progress: bad values in
		// an unknown book are still 422.
		put(f.member, "no-such-book", body("one-a", "", 0), 422)
		// Wrong JSON types and unknown fields fail while reading the body: 400.
		// "percent" belongs to progress, so here it is an unknown field.
		put(f.member, "book-one", map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 1.5}, 400)
		put(f.member, "book-one", map[string]any{"chapterSlug": "one-a", "blockId": 7, "offset": 0}, 400)
		put(f.member, "book-one", map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 0, "percent": 1}, 400)
		put(f.member, "book-one", map[string]any{"chapterSlug": "one-a", "blockId": "p-1", "offset": 0, "userId": "x"}, 400)
		put(f.member, "book-one", nil, 400)
		if got := get(f.member, "book-one"); !sameBookmark(got, before) || total() != rows {
			t.Fatalf("rejected requests changed the bookmark: %+v", got)
		}
		// The limits themselves are accepted: 200 multi-byte characters are still 200
		// characters, and offset may be the largest 32-bit integer.
		edge := decodeAdmin[readingdto.Bookmark](t, put(f.other, "book-two", map[string]any{"chapterSlug": "two-a", "blockId": strings.Repeat("é", 200), "offset": 2147483647}, 200))
		if edge.BlockID != strings.Repeat("é", 200) || edge.Offset != 2147483647 {
			t.Fatalf("edge values were not stored as sent: %+v", edge)
		}
		remove(f.other, "book-two", 204)
	})

	t.Run("unpublished content hides the bookmark but does not forget it", func(t *testing.T) {
		before := get(f.member, "book-one") // on chapter one-b
		f.setChapterPublished("book-one", "one-b", false)
		none(f.member, "book-one")
		if ownedBy("member") != 1 {
			t.Fatal("unpublishing the chapter must keep the row")
		}
		f.setChapterPublished("book-one", "one-b", true)
		if got := get(f.member, "book-one"); !sameBookmark(got, before) {
			t.Fatalf("after republishing the chapter: got %+v want %+v", got, before)
		}

		// An unpublished book does not exist for a learner: 404 on all three.
		f.setBookPublished("book-one", false)
		do("GET", f.member, "book-one", nil, 404)
		put(f.member, "book-one", body("one-a", "p-1", 0), 404)
		remove(f.member, "book-one", 404)
		if ownedBy("member") != 1 {
			t.Fatal("a refused delete must keep the row")
		}
		f.setBookPublished("book-one", true)
		if got := get(f.member, "book-one"); !sameBookmark(got, before) {
			t.Fatalf("after republishing the book: got %+v want %+v", got, before)
		}
	})

	t.Run("delete is 204 whether or not a bookmark existed", func(t *testing.T) {
		for i := 0; i < 2; i++ {
			w := remove(f.member, "book-one", 204)
			if w.Body.Len() != 0 {
				t.Fatalf("204 must have no body, got %q", w.Body.String())
			}
			none(f.member, "book-one")
		}
		// A book the learner never bookmarked.
		remove(f.member, "book-two", 204)
		if n := total(); n != 0 {
			t.Fatalf("want an empty table, got %d rows", n)
		}
	})

	t.Run("a bookmark on a hidden chapter can still be removed or replaced", func(t *testing.T) {
		put(f.member, "book-one", body("one-b", "p-1", 0), 200)
		f.setChapterPublished("book-one", "one-b", false)
		none(f.member, "book-one")
		// Placing the ribbon elsewhere replaces the hidden row instead of adding one.
		moved := decodeAdmin[readingdto.Bookmark](t, put(f.member, "book-one", body("one-a", "p-2", 3), 200))
		if got := get(f.member, "book-one"); !sameBookmark(got, moved) || ownedBy("member") != 1 {
			t.Fatalf("got %+v with %d rows, want %+v with 1 row", got, ownedBy("member"), moved)
		}
		f.setChapterPublished("book-one", "one-b", true)
		if got := get(f.member, "book-one"); !sameBookmark(got, moved) {
			t.Fatalf("republishing the old chapter moved the bookmark back: %+v", got)
		}
		remove(f.member, "book-one", 204)
	})

	t.Run("deleting a chapter or an account removes its bookmarks", func(t *testing.T) {
		put(f.member, "book-two", body("two-a", "p-1", 0), 200)
		put(f.member, "book-one", body("one-a", "p-1", 0), 200)
		put(f.other, "book-one", body("one-a", "p-1", 0), 200)
		chapter := adminBooks + "/book-two/chapters/two-a"
		current := decodeAdmin[contentdto.AdminChapter](t, f.adminDo("GET", chapter, nil, 200))
		f.adminDo("DELETE", chapter+"?confirm=true", map[string]any{"updatedAt": current.UpdatedAt}, 204)
		none(f.member, "book-two")
		if ownedBy("member") != 1 {
			t.Fatalf("want only the book-one bookmark left, got %d rows", ownedBy("member"))
		}
		if _, err := f.pool.Exec(context.Background(), "DELETE FROM users WHERE email='member@example.com'"); err != nil {
			t.Fatal(err)
		}
		if ownedBy("member") != 0 || ownedBy("other") != 1 {
			t.Fatalf("ON DELETE CASCADE should remove only that account's bookmarks: member=%d other=%d", ownedBy("member"), ownedBy("other"))
		}
	})
}
