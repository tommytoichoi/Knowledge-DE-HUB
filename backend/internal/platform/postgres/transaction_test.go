package postgres_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	contentrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	contentimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository/impl"
	userrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	userimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
)

func TestWithTx(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	userStore := userimpl.New(pool)
	contentStore := contentimpl.New(pool)
	write := func(tx pgx.Tx, slug string, position int32) error {
		if _, err := userimpl.New(tx).Create(ctx, userrepo.CreateUserParams{Email: slug + "@example.com", Name: slug, Role: "user"}); err != nil {
			return err
		}
		_, err := contentimpl.New(tx).CreateBook(ctx, contentrepo.CreateBookParams{Slug: slug, Title: slug, Position: position, Status: "draft"})
		return err
	}
	assertAbsent := func(t *testing.T, slug string) {
		t.Helper()
		if _, err := userStore.GetByEmail(ctx, slug+"@example.com"); !errors.Is(err, apperr.ErrNotFound) {
			t.Fatalf("user should have rolled back: %v", err)
		}
		if _, err := contentStore.GetBookBySlug(ctx, slug); !errors.Is(err, apperr.ErrNotFound) {
			t.Fatalf("book should have rolled back: %v", err)
		}
	}

	t.Run("commits across stores", func(t *testing.T) {
		if err := postgres.WithTx(ctx, pool, func(tx pgx.Tx) error { return write(tx, "committed", 1) }); err != nil {
			t.Fatal(err)
		}
		if _, err := userStore.GetByEmail(ctx, "committed@example.com"); err != nil {
			t.Fatalf("user missing after commit: %v", err)
		}
		if _, err := contentStore.GetBookBySlug(ctx, "committed"); err != nil {
			t.Fatalf("book missing after commit: %v", err)
		}
	})
	t.Run("query failure rolls back all writes", func(t *testing.T) {
		err := postgres.WithTx(ctx, pool, func(tx pgx.Tx) error {
			if err := write(tx, "rolled-back", 2); err != nil {
				return err
			}
			_, err := userimpl.New(tx).Create(ctx, userrepo.CreateUserParams{Email: "rolled-back@example.com", Name: "Duplicate", Role: "user"})
			return err
		})
		if !errors.Is(err, apperr.ErrConflict) {
			t.Fatalf("want duplicate-email conflict, got %v", err)
		}
		assertAbsent(t, "rolled-back")
	})
	t.Run("deferred constraint fails at commit", func(t *testing.T) {
		err := postgres.WithTx(ctx, pool, func(tx pgx.Tx) error {
			if err := write(tx, "deferred", 2); err != nil {
				return err
			}
			// Both INSERTs succeed because the position constraint is deferred.
			_, err := contentimpl.New(tx).CreateBook(ctx, contentrepo.CreateBookParams{Slug: "same-position", Title: "Duplicate", Position: 2, Status: "draft"})
			if err != nil {
				t.Fatalf("constraint should be checked at commit: %v", err)
			}
			return nil
		})
		var pgErr *pgconn.PgError
		if !errors.Is(err, apperr.ErrConflict) || !errors.As(err, &pgErr) || pgErr.Code != "23505" {
			t.Fatalf("commit should map to conflict and preserve postgres cause: %v", err)
		}
		assertAbsent(t, "deferred")
		if _, err := contentStore.GetBookBySlug(ctx, "same-position"); !errors.Is(err, apperr.ErrNotFound) {
			t.Fatalf("second book survived failed commit: %v", err)
		}
	})
	t.Run("panic rolls back and propagates", func(t *testing.T) {
		marker := errors.New("callback panic")
		func() {
			defer func() {
				if rec := recover(); rec != marker {
					t.Errorf("want original panic, got %v", rec)
				}
			}()
			_ = postgres.WithTx(ctx, pool, func(tx pgx.Tx) error {
				if err := write(tx, "panicked", 2); err != nil {
					t.Fatal(err)
				}
				panic(marker)
			})
		}()
		assertAbsent(t, "panicked")
	})
}
