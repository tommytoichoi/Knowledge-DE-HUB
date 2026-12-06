package postgres

import (
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
)

// WrapError gives database failures an operation and maps the errors understood by
// the HTTP layer. Keep the original cause available to errors.As for diagnostics.
// Other constraint errors remain internal errors; input validation belongs in services.
func WrapError(operation string, err error) error {
	if err == nil {
		return nil
	}
	var pgErr *pgconn.PgError
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		err = errors.Join(apperr.ErrNotFound, err)
	case errors.As(err, &pgErr) && pgErr.Code == "23505":
		err = errors.Join(apperr.ErrConflict, err)
	}
	return fmt.Errorf("%s: %w", operation, err)
}
