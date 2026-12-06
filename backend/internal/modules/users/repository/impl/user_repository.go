// Package impl implements user persistence with generated SQL queries.
// Password hashing, authentication and role rules belong in the service layer.
package impl

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

type UserRepositoryImpl struct{ queries *dbgen.Queries }

var _ repository.UserRepository = (*UserRepositoryImpl)(nil)

// New accepts a pool for single operations or a transaction for atomic workflows.
func New(conn dbgen.DBTX) *UserRepositoryImpl { return &UserRepositoryImpl{queries: dbgen.New(conn)} }

func (r *UserRepositoryImpl) Create(ctx context.Context, params repository.CreateUserParams) (entity.User, error) {
	row, err := r.queries.CreateUser(ctx, dbgen.CreateUserParams{
		Email: params.Email, Name: params.Name, PasswordHash: params.PasswordHash, Role: string(params.Role),
	})
	return userEntity(row), postgres.WrapError("create user", err)
}

func (r *UserRepositoryImpl) GetByID(ctx context.Context, id string) (entity.User, error) {
	value, err := postgres.UUID(id)
	if err != nil {
		return entity.User{}, postgres.WrapError("parse user id", err)
	}
	row, err := r.queries.GetUserByID(ctx, value)
	return userEntity(row), postgres.WrapError("get user by id", err)
}

// GetByEmail relies on PostgreSQL citext for case-insensitive lookup.
func (r *UserRepositoryImpl) GetByEmail(ctx context.Context, email string) (entity.User, error) {
	row, err := r.queries.GetUserByEmail(ctx, email)
	return userEntity(row), postgres.WrapError("get user by email", err)
}

func userEntity(row dbgen.User) entity.User {
	return entity.User{
		ID: postgres.UUIDString(row.ID), Email: row.Email, Name: row.Name,
		PasswordHash: row.PasswordHash, Role: enum.Role(row.Role), IsActive: row.IsActive,
		LastLoginAt: postgres.OptionalTime(row.LastLoginAt), CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
	}
}
