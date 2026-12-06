package postgres

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

// Beginner is implemented by *pgxpool.Pool and pgx.Tx (nested transactions use
// savepoints). Stores accept either one through the generated dbgen.DBTX interface.
type Beginner interface {
	Begin(context.Context) (pgx.Tx, error)
}

// WithTx commits only when fn succeeds. An error or panic rolls back all writes.
// Build stores with New(tx) inside fn so every operation uses this transaction.
func WithTx(ctx context.Context, pool Beginner, fn func(pgx.Tx) error) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return WrapError("begin transaction", err)
	}
	defer func() {
		// Request cancellation must not prevent the rollback from releasing the connection.
		rollbackCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rollbackCtx) // harmless after a successful commit
	}()
	if err := fn(tx); err != nil {
		return err
	}
	// DEFERRABLE uniqueness checks (book/chapter positions) can fail at commit.
	return WrapError("commit transaction", tx.Commit(ctx))
}
