package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	readingdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/dto"
)

// TestAnnotations covers highlights and notes (RDR-04). The subtests share one
// fixture and run in order, so each one starts from the state the previous one left.
func TestAnnotations(t *testing.T) {
	f := newReadingFixture(t)
	const root = "/api/v1/me/annotations"
	list := func(book string) string { return root + "?book=" + book }
	// valid returns a complete, valid POST body; each call makes a new map.
	valid := func() map[string]any {
		return map[string]any{
			"bookSlug": "book-one", "chapterSlug": "one-a",
			"startBlockId": "one-a:3", "startOffset": 12, "endBlockId": "one-a:4", "endOffset": 40,
			"quote": "row stores write\neach row together", "color": "yellow", "note": "",
		}
	}
	do := func(method, path string, cookie *http.Cookie, payload any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := authRequest(t, f.router, method, path, payload, cookie, nil)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	create := func(cookie *http.Cookie, payload map[string]any) readingdto.Annotation {
		t.Helper()
		return decodeAdmin[readingdto.Annotation](t, do("POST", root, cookie, payload, 201))
	}
	all := func(cookie *http.Cookie, book string) []readingdto.Annotation {
		t.Helper()
		return decodeAdmin[[]readingdto.Annotation](t, do("GET", list(book), cookie, nil, 200))
	}
	// fields returns the field keys of a 422 answer.
	fields := func(w *httptest.ResponseRecorder) map[string]string {
		t.Helper()
		var out struct {
			Error struct {
				Code   string            `json:"code"`
				Fields map[string]string `json:"fields"`
			} `json:"error"`
		}
		if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || out.Error.Code != "validation_failed" {
			t.Fatalf("not a validation error: %s", w.Body.String())
		}
		return out.Error.Fields
	}
	total := func() int { return f.count("SELECT count(*) FROM annotations") }

	t.Run("guests get 401 and admins 403", func(t *testing.T) {
		const someID = "/00000000-0000-0000-0000-000000000000"
		for _, cookie := range []*http.Cookie{nil, f.admin} {
			want := 401
			if cookie != nil {
				want = 403
			}
			do("GET", list("book-one"), cookie, nil, want)
			do("POST", root, cookie, valid(), want)
			do("PATCH", root+someID, cookie, map[string]any{"color": "pink"}, want)
			do("DELETE", root+someID, cookie, nil, want)
		}
		if n := total(); n != 0 {
			t.Fatalf("rejected requests stored %d rows", n)
		}
	})

	t.Run("a book without highlights is an empty list, an unknown book is 404", func(t *testing.T) {
		w := do("GET", list("book-one"), f.member, nil, 200)
		// The body must be the JSON list [] and not null: the frontend iterates over it.
		if got := strings.TrimSpace(w.Body.String()); got != "[]" {
			t.Fatalf("empty list is %q, want []", got)
		}
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control %q", got)
		}
		for _, book := range []string{"no-such-book", "book-draft", "Not_A_Slug"} {
			do("GET", list(book), f.member, nil, 404)
		}
		do("GET", root, f.member, nil, 400) // ?book= is required
	})

	var first readingdto.Annotation
	t.Run("post stores a highlight and the list returns it", func(t *testing.T) {
		w := do("POST", root, f.member, valid(), 201)
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control %q", got)
		}
		// Decode into a generic map to check the exact JSON keys the frontend relies on.
		var raw map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil {
			t.Fatal(err)
		}
		keys := []string{"id", "bookSlug", "chapterSlug", "chapterTitle", "startBlockId", "startOffset",
			"endBlockId", "endOffset", "quote", "color", "note", "createdAt", "updatedAt"}
		for _, key := range keys {
			if _, ok := raw[key]; !ok {
				t.Fatalf("response misses %q: %s", key, w.Body.String())
			}
		}
		if len(raw) != len(keys) {
			t.Fatalf("unexpected extra keys: %s", w.Body.String())
		}
		first = decodeAdmin[readingdto.Annotation](t, w)
		want := readingdto.Annotation{
			ID: first.ID, BookSlug: "book-one", ChapterSlug: "one-a", ChapterTitle: "Chapter One A",
			StartBlockID: "one-a:3", StartOffset: 12, EndBlockID: "one-a:4", EndOffset: 40,
			Quote: "row stores write\neach row together", Color: "yellow", Note: "",
			CreatedAt: first.CreatedAt, UpdatedAt: first.UpdatedAt,
		}
		if first != want {
			t.Fatalf("got %+v want %+v", first, want)
		}
		if len(first.ID) != 36 {
			t.Fatalf("id %q is not a UUID", first.ID)
		}
		if first.CreatedAt.Before(time.Now().Add(-time.Minute)) || first.CreatedAt.After(time.Now().Add(time.Minute)) {
			t.Fatalf("createdAt %s is not the server time", first.CreatedAt)
		}
		got := all(f.member, "book-one")
		if len(got) != 1 || got[0].ID != first.ID || got[0].Quote != first.Quote || !got[0].CreatedAt.Equal(first.CreatedAt) {
			t.Fatalf("list %+v does not hold %+v", got, first)
		}
	})

	var second readingdto.Annotation
	t.Run("several highlights, also overlapping, come back oldest first", func(t *testing.T) {
		body := valid()
		body["color"], body["note"] = "blue", "compare with column stores"
		delete(body, "note") // leaving note out means ""
		second = create(f.member, body)
		if second.Note != "" || second.Color != "blue" || second.ID == first.ID {
			t.Fatalf("got %+v", second)
		}
		body = valid()
		body["chapterSlug"], body["startBlockId"], body["endBlockId"], body["note"] = "one-b", "one-b:1", "one-b:1", "a note\nwith two lines"
		third := create(f.member, body)
		if third.ChapterTitle != "Chapter One B" || third.Note != "a note\nwith two lines" {
			t.Fatalf("got %+v", third)
		}
		got := all(f.member, "book-one")
		if len(got) != 3 || got[0].ID != first.ID || got[1].ID != second.ID || got[2].ID != third.ID {
			t.Fatalf("order: %+v", got)
		}
		// Another book is another list.
		if other := all(f.member, "book-two"); len(other) != 0 {
			t.Fatalf("book-two has %d highlights", len(other))
		}
	})

	t.Run("each learner sees and changes only their own", func(t *testing.T) {
		if got := all(f.other, "book-one"); len(got) != 0 {
			t.Fatalf("another learner sees %d highlights", len(got))
		}
		do("PATCH", root+"/"+first.ID, f.other, map[string]any{"color": "pink"}, 404)
		do("DELETE", root+"/"+first.ID, f.other, nil, 404)
		theirs := create(f.other, valid())
		if got := all(f.member, "book-one"); len(got) != 3 {
			t.Fatalf("another learner's highlight shows up in mine: %d", len(got))
		}
		if got := all(f.member, "book-one")[0]; got.Color != "yellow" {
			t.Fatalf("a refused PATCH changed the row: %+v", got)
		}
		do("DELETE", root+"/"+theirs.ID, f.other, nil, 204)
	})

	t.Run("patch changes only what is sent", func(t *testing.T) {
		got := decodeAdmin[readingdto.Annotation](t, do("PATCH", root+"/"+first.ID, f.member, map[string]any{"color": "green"}, 200))
		if got.Color != "green" || got.Note != "" || got.Quote != first.Quote || got.StartOffset != 12 {
			t.Fatalf("after colour: %+v", got)
		}
		got = decodeAdmin[readingdto.Annotation](t, do("PATCH", root+"/"+first.ID, f.member, map[string]any{"note": "why: one page per row"}, 200))
		if got.Color != "green" || got.Note != "why: one page per row" {
			t.Fatalf("after note: %+v", got)
		}
		if got.UpdatedAt.Before(first.UpdatedAt) || !got.CreatedAt.Equal(first.CreatedAt) {
			t.Fatalf("timestamps: created %s -> %s, updated %s -> %s", first.CreatedAt, got.CreatedAt, first.UpdatedAt, got.UpdatedAt)
		}
		got = decodeAdmin[readingdto.Annotation](t, do("PATCH", root+"/"+first.ID, f.member, map[string]any{"color": "pink", "note": ""}, 200))
		if got.Color != "pink" || got.Note != "" {
			t.Fatalf("after both (note cleared): %+v", got)
		}
		if listed := all(f.member, "book-one")[0]; listed.Color != "pink" || listed.Note != "" {
			t.Fatalf("list does not show the change: %+v", listed)
		}
	})

	t.Run("bad values are rejected and nothing is stored", func(t *testing.T) {
		before := total()
		long := strings.Repeat("a", 2001)
		// field -> values that must be refused with 422 and that field key.
		invalid := map[string][]any{
			"bookSlug":     {""},
			"chapterSlug":  {""},
			"startBlockId": {"", strings.Repeat("b", 201), "one\x00a"},
			"endBlockId":   {"", strings.Repeat("b", 201), "tab\there"},
			"startOffset":  {-1, 2147483648},
			"endOffset":    {-1, 2147483648},
			"quote":        {"", "   \n ", long},
			"color":        {"", "red", "Yellow"},
			"note":         {long},
		}
		for field, values := range invalid {
			for _, value := range values {
				body := valid()
				body[field] = value
				got := fields(do("POST", root, f.member, body, 422))
				if got[field] == "" || len(got) != 1 {
					t.Fatalf("%s=%v: fields %v", field, value, got)
				}
			}
		}
		// A missing required field is the same as a bad one.
		for _, field := range []string{"bookSlug", "chapterSlug", "startBlockId", "startOffset", "endBlockId", "endOffset", "quote", "color"} {
			body := valid()
			delete(body, field)
			if got := fields(do("POST", root, f.member, body, 422)); got[field] == "" {
				t.Fatalf("missing %s: fields %v", field, got)
			}
		}
		// The limits themselves are allowed. length() in PostgreSQL counts characters,
		// so 2000 two-byte letters must fit as well.
		body := valid()
		body["quote"], body["note"] = strings.Repeat("đ", 2000), strings.Repeat("ú", 2000)
		edge := create(f.member, body)
		do("DELETE", root+"/"+edge.ID, f.member, nil, 204)

		// Wrong JSON types and unknown fields never reach validation.
		for _, change := range []map[string]any{{"startOffset": 1.5}, {"startOffset": "1"}, {"color": 3}, {"userId": "x"}, {"id": first.ID}} {
			body := valid()
			for key, value := range change {
				body[key] = value
			}
			do("POST", root, f.member, body, 400)
		}
		do("POST", root, f.member, nil, 400)

		// PATCH: nothing to change, bad values, unknown fields.
		if got := fields(do("PATCH", root+"/"+first.ID, f.member, map[string]any{}, 422)); got["color"] == "" {
			t.Fatalf("empty patch: fields %v", got)
		}
		if got := fields(do("PATCH", root+"/"+first.ID, f.member, map[string]any{"color": "red"}, 422)); got["color"] == "" {
			t.Fatalf("bad colour: fields %v", got)
		}
		if got := fields(do("PATCH", root+"/"+first.ID, f.member, map[string]any{"note": long}, 422)); got["note"] == "" {
			t.Fatalf("long note: fields %v", got)
		}
		do("PATCH", root+"/"+first.ID, f.member, map[string]any{"quote": "rewritten"}, 400)
		do("PATCH", root+"/"+first.ID, f.member, map[string]any{"startOffset": 0}, 400)

		if n := total(); n != before {
			t.Fatalf("rejected requests changed the table: %d -> %d rows", before, n)
		}
	})

	t.Run("unknown targets are 404", func(t *testing.T) {
		for _, change := range []map[string]any{
			{"bookSlug": "no-such-book"},
			{"bookSlug": "book-draft", "chapterSlug": "draft-a"}, // book not published
			{"chapterSlug": "one-draft"},                         // chapter not published
			{"chapterSlug": "two-a"},                             // chapter of another book
			{"chapterSlug": "Not_A_Slug"},
		} {
			body := valid()
			for key, value := range change {
				body[key] = value
			}
			do("POST", root, f.member, body, 404)
		}
		for _, id := range []string{"00000000-0000-0000-0000-000000000000", "not-a-uuid", "123"} {
			do("PATCH", root+"/"+id, f.member, map[string]any{"color": "pink"}, 404)
			do("DELETE", root+"/"+id, f.member, nil, 404)
		}
	})

	t.Run("unpublished content hides highlights but does not forget them", func(t *testing.T) {
		f.setChapterPublished("book-one", "one-a", false)
		got := all(f.member, "book-one")
		if len(got) != 1 || got[0].ChapterSlug != "one-b" {
			t.Fatalf("want only the one-b highlight, got %+v", got)
		}
		// A hidden highlight cannot be edited, but the learner may still remove it.
		do("PATCH", root+"/"+first.ID, f.member, map[string]any{"color": "blue"}, 404)
		do("DELETE", root+"/"+second.ID, f.member, nil, 204)
		f.setChapterPublished("book-one", "one-a", true)
		got = all(f.member, "book-one")
		if len(got) != 2 || got[0].ID != first.ID || got[0].Color != "pink" {
			t.Fatalf("after republishing: %+v", got)
		}

		f.setBookPublished("book-one", false)
		do("GET", list("book-one"), f.member, nil, 404)
		do("POST", root, f.member, valid(), 404)
		do("PATCH", root+"/"+first.ID, f.member, map[string]any{"color": "blue"}, 404)
		f.setBookPublished("book-one", true)
		if got := all(f.member, "book-one"); len(got) != 2 {
			t.Fatalf("after republishing the book: %d highlights", len(got))
		}
	})

	t.Run("delete removes one highlight and a second delete is 404", func(t *testing.T) {
		w := do("DELETE", root+"/"+first.ID, f.member, nil, 204)
		if w.Body.Len() != 0 {
			t.Fatalf("204 must have no body, got %q", w.Body.String())
		}
		do("DELETE", root+"/"+first.ID, f.member, nil, 404)
		if got := all(f.member, "book-one"); len(got) != 1 || got[0].ID == first.ID {
			t.Fatalf("after delete: %+v", got)
		}
	})

	t.Run("a book holds at most 1000 highlights per learner", func(t *testing.T) {
		// Fill the table directly: 1000 HTTP requests would only make the test slow.
		_, err := f.pool.Exec(context.Background(), `
			INSERT INTO annotations (user_id, book_id, chapter_id, start_block_id, start_offset, end_block_id, end_offset, quote, color)
			SELECT u.id, c.book_id, c.id, 'one-a:1', 0, 'one-a:1', 1, 'x', 'yellow'
			FROM users u, chapters c, generate_series(1, 999)
			WHERE u.email = 'member@example.com' AND c.slug = 'one-a'`)
		if err != nil {
			t.Fatal(err)
		}
		if got := fields(do("POST", root, f.member, valid(), 422)); got["bookSlug"] == "" {
			t.Fatalf("over the limit: fields %v", got)
		}
		// The limit is per book and per learner.
		body := valid()
		body["bookSlug"], body["chapterSlug"] = "book-two", "two-a"
		create(f.member, body)
		create(f.other, valid())
	})

	t.Run("deleting an account removes its highlights", func(t *testing.T) {
		if _, err := f.pool.Exec(context.Background(), "DELETE FROM users WHERE email='member@example.com'"); err != nil {
			t.Fatal(err)
		}
		if n := total(); n != 1 {
			t.Fatalf("want only the other learner's highlight left, got %d rows", n)
		}
	})
}
