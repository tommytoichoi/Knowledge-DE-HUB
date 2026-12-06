package impl

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"strings"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/service"
	userservice "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/password"
)

type AuthServiceImpl struct {
	users     userservice.UserService
	sessions  repository.SessionRepository
	dummyHash string
}

var _ service.AuthService = (*AuthServiceImpl)(nil)

func NewAuthService(users userservice.UserService, sessions repository.SessionRepository) (*AuthServiceImpl, error) {
	dummy, err := password.DummyHash()
	if err != nil {
		return nil, err
	}
	return &AuthServiceImpl{users: users, sessions: sessions, dummyHash: dummy}, nil
}

func (s *AuthServiceImpl) Login(ctx context.Context, email, plain string, client entity.ClientInfo) (entity.LoginResult, error) {
	var result entity.LoginResult
	email = strings.TrimSpace(email)
	if len(email) > 254 || len(plain) > 72 || plain == "" {
		return result, apperr.ErrUnauthorized
	}
	user, err := s.users.GetByEmail(ctx, email)
	if err != nil && !errors.Is(err, apperr.ErrNotFound) {
		return result, err
	}
	hash := s.dummyHash
	if err == nil && user.PasswordHash != nil {
		hash = *user.PasswordHash
	}
	matches := password.Matches(hash, []byte(plain))
	if err != nil || !matches || !user.IsActive || user.PasswordHash == nil {
		return result, apperr.ErrUnauthorized
	}
	token := make([]byte, 32)
	if _, err = rand.Read(token); err != nil {
		return result, err
	}
	raw := base64.RawURLEncoding.EncodeToString(token)
	digest := sha256.Sum256(token)
	expires := time.Now().UTC().Add(config.SessionTTL)
	current, err := s.sessions.CreateLogin(ctx, repository.CreateSessionParams{
		UserID: user.ID, ExpectedPasswordHash: *user.PasswordHash, TokenHash: digest[:], ExpiresAt: expires, Client: client,
	})
	if err != nil {
		return result, err
	}
	return entity.LoginResult{User: current, Token: raw, ExpiresAt: expires}, nil
}

func tokenHash(raw string) ([]byte, bool) {
	if len(raw) != 43 {
		return nil, false
	}
	decoded, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil || len(decoded) != 32 || base64.RawURLEncoding.EncodeToString(decoded) != raw {
		return nil, false
	}
	digest := sha256.Sum256(decoded)
	return digest[:], true
}
func (s *AuthServiceImpl) LoadSession(ctx context.Context, raw string) (entity.SessionUser, error) {
	hash, ok := tokenHash(raw)
	if !ok {
		return entity.SessionUser{}, apperr.ErrUnauthorized
	}
	return s.sessions.Load(ctx, hash)
}
func (s *AuthServiceImpl) Logout(ctx context.Context, raw string) error {
	hash, ok := tokenHash(raw)
	if !ok {
		return nil
	}
	return s.sessions.Delete(ctx, hash)
}
func (s *AuthServiceImpl) DeleteExpired(ctx context.Context) error {
	return s.sessions.DeleteExpired(ctx)
}
