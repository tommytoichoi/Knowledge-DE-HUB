package impl_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	userimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
)

func TestUserPersistence(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	store := userimpl.New(pool)
	hash := "test-hash-already-produced-by-service"
	created, err := store.Create(ctx, repository.CreateUserParams{
		Email: "Learner@example.com", Name: "Learner", PasswordHash: &hash, Role: "user",
	})
	if err != nil {
		t.Fatal(err)
	}
	if created.ID == "" || !created.IsActive || created.LastLoginAt != nil {
		t.Fatalf("unexpected new user defaults: id=%q, active=%t, last login valid=%t",
			created.ID, created.IsActive, created.LastLoginAt != nil)
	}
	found, err := store.GetByEmail(ctx, "LEARNER@EXAMPLE.COM")
	if err != nil {
		t.Fatal(err)
	}
	if found.ID != created.ID || found.PasswordHash == nil || *found.PasswordHash != hash {
		t.Fatal("case-insensitive email lookup did not preserve the user and hash")
	}
	byID, err := store.GetByID(ctx, created.ID)
	if err != nil || byID.Email != created.Email {
		t.Fatalf("lookup by id: email=%q, err=%v", byID.Email, err)
	}
	_, err = store.Create(ctx, repository.CreateUserParams{Email: "learner@EXAMPLE.COM", Name: "Duplicate", Role: "user"})
	var pgErr *pgconn.PgError
	if !errors.Is(err, apperr.ErrConflict) || !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		t.Fatalf("duplicate email should preserve the postgres cause and map to conflict, got %v", err)
	}
	_, err = store.GetByEmail(ctx, "missing@example.com")
	if !errors.Is(err, apperr.ErrNotFound) {
		t.Fatalf("missing email: want not found, got %v", err)
	}
	_, err = store.GetByID(ctx, "00000000-0000-0000-0000-000000000000")
	if !errors.Is(err, apperr.ErrNotFound) {
		t.Fatalf("missing id: want not found, got %v", err)
	}
	external, err := store.Create(ctx, repository.CreateUserParams{Email: "external@example.com", Name: "External", Role: "user"})
	if err != nil || external.PasswordHash != nil {
		t.Fatalf("external-login user should retain a NULL password hash, got err=%v", err)
	}
}
