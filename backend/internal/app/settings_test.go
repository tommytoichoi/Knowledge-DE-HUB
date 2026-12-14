package app_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	readingdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/dto"
)

// TestReadingSettings covers reading settings per account (RDR-05). The subtests
// share one fixture and run in order.
func TestReadingSettings(t *testing.T) {
	f := newReadingFixture(t)
	const path = "/api/v1/me/settings"
	// valid returns a complete, valid body. Each call makes a new map, so a subtest
	// can change one key without affecting the others.
	valid := func() map[string]any {
		return map[string]any{"theme": "sepia", "font": "sans", "fontSize": 20, "lineHeight": 1.85, "margins": "wide", "layout": "scroll"}
	}
	do := func(method string, cookie *http.Cookie, payload any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := authRequest(t, f.router, method, path, payload, cookie, nil)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	total := func() int { return f.count("SELECT count(*) FROM reading_settings") }

	t.Run("guests get 401 and admins 403", func(t *testing.T) {
		for _, method := range []string{"GET", "PUT"} {
			do(method, nil, valid(), 401)
			do(method, f.admin, valid(), 403)
		}
		if n := total(); n != 0 {
			t.Fatalf("rejected requests stored %d rows", n)
		}
	})

	t.Run("never saved is 204 with no body", func(t *testing.T) {
		w := do("GET", f.member, nil, 204)
		if w.Body.Len() != 0 {
			t.Fatalf("204 must have no body, got %q", w.Body.String())
		}
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control on 204: %q", got)
		}
	})

	var first readingdto.Settings
	t.Run("put stores the set and get returns it", func(t *testing.T) {
		w := do("PUT", f.member, valid(), 200)
		if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
			t.Fatalf("Cache-Control %q", got)
		}
		// Decode into a generic map to check the exact JSON keys the frontend relies on.
		var raw map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil {
			t.Fatal(err)
		}
		for _, key := range []string{"theme", "font", "fontSize", "lineHeight", "margins", "layout", "updatedAt"} {
			if _, ok := raw[key]; !ok {
				t.Fatalf("response misses %q: %s", key, w.Body.String())
			}
		}
		if len(raw) != 7 {
			t.Fatalf("unexpected extra keys: %s", w.Body.String())
		}
		first = decodeAdmin[readingdto.Settings](t, w)
		want := readingdto.Settings{Theme: "sepia", Font: "sans", FontSize: 20, LineHeight: 1.85, Margins: "wide", Layout: "scroll", UpdatedAt: first.UpdatedAt}
		// Struct values with only comparable fields can be compared with ==.
		// (UpdatedAt was copied from the answer, so it cannot differ here.)
		if first != want {
			t.Fatalf("got %+v want %+v", first, want)
		}
		if first.UpdatedAt.Before(time.Now().Add(-time.Minute)) || first.UpdatedAt.After(time.Now().Add(time.Minute)) {
			t.Fatalf("updatedAt %s is not the server time", first.UpdatedAt)
		}

		got := decodeAdmin[readingdto.Settings](t, do("GET", f.member, nil, 200))
		if !got.UpdatedAt.Equal(first.UpdatedAt) {
			t.Fatalf("GET updatedAt %s differs from PUT %s", got.UpdatedAt, first.UpdatedAt)
		}
		got.UpdatedAt = first.UpdatedAt
		if got != first {
			t.Fatalf("GET %+v differs from PUT %+v", got, first)
		}
	})

	t.Run("a second put replaces the one row", func(t *testing.T) {
		body := valid()
		body["theme"], body["fontSize"], body["layout"] = "night", 14, "pages"
		saved := decodeAdmin[readingdto.Settings](t, do("PUT", f.member, body, 200))
		if saved.Theme != "night" || saved.FontSize != 14 || saved.Layout != "pages" || saved.Font != "sans" {
			t.Fatalf("got %+v", saved)
		}
		if saved.UpdatedAt.Before(first.UpdatedAt) {
			t.Fatalf("updatedAt went back: %s < %s", saved.UpdatedAt, first.UpdatedAt)
		}
		if n := total(); n != 1 {
			t.Fatalf("want 1 row, got %d", n)
		}
	})

	t.Run("each learner has their own settings", func(t *testing.T) {
		do("GET", f.other, nil, 204)
		body := valid()
		body["theme"] = "focus"
		do("PUT", f.other, body, 200)
		if got := decodeAdmin[readingdto.Settings](t, do("GET", f.member, nil, 200)); got.Theme != "night" {
			t.Fatalf("another learner's save changed mine: %+v", got)
		}
		if n := total(); n != 2 {
			t.Fatalf("want 2 rows, got %d", n)
		}
	})

	t.Run("line height keeps two decimals and the limits are allowed", func(t *testing.T) {
		body := valid()
		body["lineHeight"] = 1.756
		if got := decodeAdmin[readingdto.Settings](t, do("PUT", f.member, body, 200)); got.LineHeight != 1.76 {
			t.Fatalf("lineHeight %v want 1.76", got.LineHeight)
		}
		if got := decodeAdmin[readingdto.Settings](t, do("GET", f.member, nil, 200)); got.LineHeight != 1.76 {
			t.Fatalf("stored lineHeight %v want 1.76", got.LineHeight)
		}
		for _, edge := range []map[string]any{
			{"fontSize": 14, "lineHeight": 1.4},
			{"fontSize": 24, "lineHeight": 2},
		} {
			body := valid()
			body["fontSize"], body["lineHeight"] = edge["fontSize"], edge["lineHeight"]
			do("PUT", f.member, body, 200)
		}
	})

	t.Run("bad values are rejected and nothing changes", func(t *testing.T) {
		before := decodeAdmin[readingdto.Settings](t, do("GET", f.member, nil, 200))
		// field -> values that must be refused with 422 and that field key.
		invalid := map[string][]any{
			"theme":      {"", "blue", "Day"},
			"font":       {"", "comic"},
			"margins":    {"", "huge"},
			"layout":     {"", "grid"},
			"fontSize":   {13, 25, -1},
			"lineHeight": {1.39, 2.01, 0},
		}
		for field, values := range invalid {
			for _, value := range values {
				body := valid()
				body[field] = value
				w := do("PUT", f.member, body, 422)
				var out struct {
					Error struct {
						Code   string            `json:"code"`
						Fields map[string]string `json:"fields"`
					} `json:"error"`
				}
				if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
					t.Fatal(err)
				}
				if out.Error.Code != "validation_failed" || out.Error.Fields[field] == "" || len(out.Error.Fields) != 1 {
					t.Fatalf("%s=%v: %s", field, value, w.Body.String())
				}
			}
		}
		// A missing field is the same as a bad one.
		for _, field := range []string{"theme", "font", "fontSize", "lineHeight", "margins", "layout"} {
			body := valid()
			delete(body, field)
			do("PUT", f.member, body, 422)
		}
		// Wrong JSON types and unknown fields never reach validation.
		for _, body := range []map[string]any{
			{"theme": "day", "font": "serif", "fontSize": 18.5, "lineHeight": 1.7, "margins": "normal", "layout": "pages"},
			{"theme": "day", "font": "serif", "fontSize": "18", "lineHeight": 1.7, "margins": "normal", "layout": "pages"},
			{"theme": 1, "font": "serif", "fontSize": 18, "lineHeight": 1.7, "margins": "normal", "layout": "pages"},
			{"theme": "day", "font": "serif", "fontSize": 18, "lineHeight": 1.7, "margins": "normal", "layout": "pages", "userId": "x"},
		} {
			do("PUT", f.member, body, 400)
		}
		do("PUT", f.member, nil, 400)

		after := decodeAdmin[readingdto.Settings](t, do("GET", f.member, nil, 200))
		if !after.UpdatedAt.Equal(before.UpdatedAt) {
			t.Fatalf("a rejected request changed the row: %s -> %s", before.UpdatedAt, after.UpdatedAt)
		}
	})

	t.Run("deleting the account removes its settings", func(t *testing.T) {
		if _, err := f.pool.Exec(t.Context(), "DELETE FROM users WHERE email='other@example.com'"); err != nil {
			t.Fatal(err)
		}
		if n := total(); n != 1 {
			t.Fatalf("want 1 row left, got %d", n)
		}
	})
}
