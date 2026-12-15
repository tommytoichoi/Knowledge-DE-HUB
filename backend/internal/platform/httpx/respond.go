package httpx

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5/middleware"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
)

// maxBodyBytes caps request bodies (1 MiB) so a client can't exhaust memory.
const maxBodyBytes = 1 << 20

// Every error response has the same shape:
//
//	{"error": {"code": "not_found", "message": "resource not found"}}
//
// `code` is stable (the frontend can switch on it); `message` is for humans.
type errorBody struct {
	Error errorPayload `json:"error"`
}

type errorPayload struct {
	Code    string            `json:"code"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields,omitempty"` // only for validation errors
}

func WriteJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func WriteError(w http.ResponseWriter, status int, code, message string) {
	WriteJSON(w, status, errorBody{Error: errorPayload{Code: code, Message: message}})
}

// WriteErr is the single place that turns an error into an HTTP response.
// Handlers just do:  if err != nil { WriteErr(w, r, err); return }
func WriteErr(w http.ResponseWriter, r *http.Request, err error) {
	var reqErr *requestError
	var valErr *apperr.ValidationError

	switch {
	case errors.As(err, &reqErr):
		WriteError(w, reqErr.status, reqErr.code, reqErr.msg)
	case errors.As(err, &valErr):
		WriteJSON(w, http.StatusUnprocessableEntity, errorBody{Error: errorPayload{
			Code: "validation_failed", Message: "some fields are invalid", Fields: valErr.Fields,
		}})
	case errors.Is(err, apperr.ErrNotFound):
		WriteError(w, http.StatusNotFound, "not_found", "resource not found")
	case errors.Is(err, apperr.ErrConflict):
		WriteError(w, http.StatusConflict, "conflict", "the resource changed or already exists")
	case errors.Is(err, apperr.ErrUnauthorized):
		WriteError(w, http.StatusUnauthorized, "unauthorized", "sign in required")
	case errors.Is(err, apperr.ErrForbidden):
		WriteError(w, http.StatusForbidden, "forbidden", "not allowed for your role")
	case errors.Is(err, apperr.ErrUnavailable):
		w.Header().Set("Retry-After", "5")
		WriteError(w, http.StatusServiceUnavailable, "unavailable", "busy right now, please try again in a moment")
	default:
		// Unknown error: log the details, show the client nothing internal.
		slog.ErrorContext(r.Context(), "internal error",
			"err", err, "method", r.Method, "path", r.URL.Path, "request_id", middleware.GetReqID(r.Context()))
		WriteError(w, http.StatusInternalServerError, "internal", "something went wrong")
	}
}

// requestError is a client mistake found while reading the request (bad JSON, body too large…).
type requestError struct {
	status int
	code   string
	msg    string
}

func (e *requestError) Error() string { return e.msg }

func badRequest(format string, args ...any) error {
	return &requestError{status: http.StatusBadRequest, code: "bad_request", msg: fmt.Sprintf(format, args...)}
}

// ReadJSON decodes the request body into dst: at most 1 MiB, unknown fields rejected,
// exactly one JSON value. Returned errors are already client-friendly — pass them to WriteErr.
func ReadJSON(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()

	if err := dec.Decode(dst); err != nil {
		var syntaxErr *json.SyntaxError
		var typeErr *json.UnmarshalTypeError
		var tooLarge *http.MaxBytesError

		switch {
		case errors.As(err, &syntaxErr):
			return badRequest("malformed JSON at position %d", syntaxErr.Offset)
		case errors.Is(err, io.ErrUnexpectedEOF):
			return badRequest("malformed JSON")
		case errors.As(err, &typeErr):
			return badRequest("field %q must be %s", typeErr.Field, typeErr.Type)
		case strings.HasPrefix(err.Error(), "json: unknown field "):
			return badRequest("unknown field %s", strings.TrimPrefix(err.Error(), "json: unknown field "))
		case errors.Is(err, io.EOF):
			return badRequest("request body is empty")
		case errors.As(err, &tooLarge):
			return &requestError{status: http.StatusRequestEntityTooLarge, code: "too_large",
				msg: fmt.Sprintf("request body must be at most %d bytes", tooLarge.Limit)}
		default:
			return badRequest("invalid JSON body")
		}
	}

	// A second Decode must hit EOF — otherwise the body had more than one JSON value.
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return badRequest("request body must contain a single JSON object")
	}
	return nil
}
