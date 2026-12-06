// Package repository declares the persistence contract; it does not depend on sqlc or pgx.
package repository

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
)

// CreateUserParams accepts an already-hashed password, or nil for an external login.
// Hashing and account rules are implemented by the future auth/admin workflows.
type CreateUserParams struct {
	Email        string
	Name         string
	PasswordHash *string
	Role         enum.Role
}

type UserRepository interface {
	Create(context.Context, CreateUserParams) (entity.User, error)
	GetByID(context.Context, string) (entity.User, error)
	GetByEmail(context.Context, string) (entity.User, error)
}
