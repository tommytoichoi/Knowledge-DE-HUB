// Package apperr defines the errors the domain code returns. The HTTP layer maps them to status
// codes in one place (httpx.WriteErr), so stores and services never think about HTTP.
//
// Usage in a store:   return Book{}, fmt.Errorf("book %q: %w", slug, apperr.ErrNotFound)
// The %w verb wraps the error, so errors.Is(err, apperr.ErrNotFound) is still true upstream.
package apperr

import (
	"errors"
	"sort"
	"strings"
)

// Sentinel errors (lỗi "mốc" — so sánh bằng errors.Is).
var (
	ErrNotFound     = errors.New("not found")
	ErrConflict     = errors.New("conflict")
	ErrUnauthorized = errors.New("unauthorized")
	ErrForbidden    = errors.New("forbidden")
	// ErrUnavailable: a dependency is busy right now; the same request can succeed a moment later.
	ErrUnavailable = errors.New("temporarily unavailable")
)

// ValidationError lists invalid input fields, e.g. {"slug": "must be lowercase-kebab"}.
type ValidationError struct {
	Fields map[string]string
}

func (e *ValidationError) Error() string {
	keys := make([]string, 0, len(e.Fields))
	for k := range e.Fields {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	parts := make([]string, len(keys))
	for i, k := range keys {
		parts[i] = k + ": " + e.Fields[k]
	}
	return "validation failed: " + strings.Join(parts, "; ")
}

// Validation collects field errors; Err returns nil when nothing was added.
//
//	v := apperr.NewValidation()
//	if title == "" { v.Add("title", "is required") }
//	if err := v.Err(); err != nil { return err }
type Validation struct{ fields map[string]string }

func NewValidation() *Validation { return &Validation{fields: map[string]string{}} }

// Add records a problem with a field (the first message per field wins).
func (v *Validation) Add(field, message string) {
	if _, exists := v.fields[field]; !exists {
		v.fields[field] = message
	}
}

// Err returns a *ValidationError, or nil if there were no problems.
func (v *Validation) Err() error {
	if len(v.fields) == 0 {
		return nil
	}
	return &ValidationError{Fields: v.fields}
}
