package app

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/config"
	authrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/service"
	authimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/service/impl"
	userrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository/impl"
	userservice "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/service"
	userimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/service/impl"
)

func NewUserService(pool *pgxpool.Pool) userservice.UserService {
	return userimpl.NewUserService(userrepo.New(pool))
}
func NewAuthService(pool *pgxpool.Pool) (service.AuthService, error) {
	return authimpl.NewAuthService(NewUserService(pool), authrepo.NewSessionRepository(pool))
}

// RunSessionCleanup belongs to the API lifecycle; cancellation stops it on shutdown.
func RunSessionCleanup(ctx context.Context, svc service.AuthService, logger *slog.Logger) {
	cleanup := func() {
		cleanupCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		if err := svc.DeleteExpired(cleanupCtx); err != nil && ctx.Err() == nil {
			logger.ErrorContext(ctx, "session cleanup failed", "err", err)
		}
	}
	cleanup()
	ticker := time.NewTicker(config.CleanupInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			cleanup()
		}
	}
}
