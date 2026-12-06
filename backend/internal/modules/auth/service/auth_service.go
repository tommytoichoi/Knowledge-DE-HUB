package service

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/entity"
)

type AuthService interface {
	Login(context.Context, string, string, entity.ClientInfo) (entity.LoginResult, error)
	LoadSession(context.Context, string) (entity.SessionUser, error)
	Logout(context.Context, string) error
	DeleteExpired(context.Context) error
}
