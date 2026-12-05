package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
)

// decodeError reads {"error": {...}} from a response recorder.
func decodeError(t *testing.T, rec *httptest.ResponseRecorder) errorPayload {
	t.Helper()
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Fatalf("Content-Type = %q, want application/json", ct)
	}
	var body errorBody
	if err := json.NewDecoder(rec.Body).Decode(&body); err != nil {
		t.Fatalf("decode error body: %v", err)
	}
	return body.Error
}

func quietLogger() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

func TestUnknownRoutesAnswerJSON(t *testing.T) {
	router := NewRouter(Deps{Logger: quietLogger()})

	tests := []struct {
		method, path string
		wantStatus   int
		wantCode     string
	}{
		{http.MethodGet, "/nope", http.StatusNotFound, "not_found"},
		{http.MethodPost, "/api/v1/health", http.StatusMethodNotAllowed, "method_not_allowed"},
	}
	for _, tc := range tests {
		t.Run(tc.method+" "+tc.path, func(t *testing.T) {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(tc.method, tc.path, nil))
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d", rec.Code, tc.wantStatus)
			}
			if got := decodeError(t, rec); got.Code != tc.wantCode {
				t.Errorf("code = %q, want %q", got.Code, tc.wantCode)
			}
		})
	}
}

func TestReadJSON(t *testing.T) {
	type input struct {
		Name  string `json:"name"`
		Count int    `json:"count"`
	}
	// A tiny handler that uses readJSON exactly like real handlers will.
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var in input
		if err := readJSON(w, r, &in); err != nil {
			writeErr(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, in)
	})

	tests := []struct {
		name       string
		body       string
		wantStatus int
		wantMsg    string // substring of the error message
	}{
		{"valid", `{"name":"spark","count":3}`, http.StatusOK, ""},
		{"empty body", ``, http.StatusBadRequest, "empty"},
		{"malformed", `{"name":`, http.StatusBadRequest, "malformed"},
		{"syntax error", `{"name" "x"}`, http.StatusBadRequest, "position"},
		{"wrong type", `{"count":"three"}`, http.StatusBadRequest, `"count"`},
		{"unknown field", `{"nam":"x"}`, http.StatusBadRequest, "unknown field"},
		{"two objects", `{"name":"a"}{"name":"b"}`, http.StatusBadRequest, "single JSON object"},
		{"too large", `{"name":"` + strings.Repeat("x", maxBodyBytes) + `"}`, http.StatusRequestEntityTooLarge, "at most"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/", strings.NewReader(tc.body)))
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d (body: %s)", rec.Code, tc.wantStatus, rec.Body.String())
			}
			if tc.wantMsg != "" {
				if got := decodeError(t, rec); !strings.Contains(got.Message, tc.wantMsg) {
					t.Errorf("message = %q, want it to contain %q", got.Message, tc.wantMsg)
				}
			}
		})
	}
}

func TestWriteErrMapsDomainErrors(t *testing.T) {
	v := apperr.NewValidation()
	v.Add("slug", "must be lowercase-kebab")

	tests := []struct {
		name       string
		err        error
		wantStatus int
		wantCode   string
	}{
		{"wrapped not found", fmt.Errorf("book %q: %w", "spark", apperr.ErrNotFound), http.StatusNotFound, "not_found"},
		{"conflict", apperr.ErrConflict, http.StatusConflict, "conflict"},
		{"unauthorized", apperr.ErrUnauthorized, http.StatusUnauthorized, "unauthorized"},
		{"forbidden", apperr.ErrForbidden, http.StatusForbidden, "forbidden"},
		{"validation", v.Err(), http.StatusUnprocessableEntity, "validation_failed"},
		{"unknown → 500", errors.New("pq: connection reset by peer"), http.StatusInternalServerError, "internal"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			writeErr(rec, httptest.NewRequest(http.MethodGet, "/", nil), tc.err)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d", rec.Code, tc.wantStatus)
			}
			got := decodeError(t, rec)
			if got.Code != tc.wantCode {
				t.Errorf("code = %q, want %q", got.Code, tc.wantCode)
			}
			if strings.Contains(got.Message, "pq:") {
				t.Errorf("internal error details leaked to the client: %q", got.Message)
			}
			if tc.wantCode == "validation_failed" && got.Fields["slug"] == "" {
				t.Errorf("validation fields missing: %+v", got.Fields)
			}
		})
	}
}

func TestRecovererTurnsPanicIntoJSON500(t *testing.T) {
	h := recoverer(quietLogger())(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		panic("boom")
	}))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", nil))
	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", rec.Code)
	}
	if got := decodeError(t, rec); got.Code != "internal" {
		t.Errorf("code = %q, want internal", got.Code)
	}
}
