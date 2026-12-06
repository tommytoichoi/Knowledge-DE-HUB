package service

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
)

type CreateUserInput struct {
	Email    string
	Name     string
	Role     enum.Role
	Password []byte `json:"-"`
}

type UserService interface {
	CreateUser(context.Context, CreateUserInput) (entity.User, error)
	GetByID(context.Context, string) (entity.User, error)
	GetByEmail(context.Context, string) (entity.User, error)
}
