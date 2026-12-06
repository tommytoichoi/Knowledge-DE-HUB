package repository

import (
	"context"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/entity"
)

type CreateSessionParams struct {
	UserID               string
	ExpectedPasswordHash string
	TokenHash            []byte
	ExpiresAt            time.Time
	Client               entity.ClientInfo
}

type SessionRepository interface {
	CreateLogin(context.Context, CreateSessionParams) (entity.SessionUser, error)
	Load(context.Context, []byte) (entity.SessionUser, error)
	Delete(context.Context, []byte) error
	DeleteExpired(context.Context) error
}
