package impl

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

type SessionRepositoryImpl struct {
	pool    *pgxpool.Pool
	queries *dbgen.Queries
}

var _ repository.SessionRepository = (*SessionRepositoryImpl)(nil)

func NewSessionRepository(pool *pgxpool.Pool) *SessionRepositoryImpl {
	return &SessionRepositoryImpl{pool: pool, queries: dbgen.New(pool)}
}

func (r *SessionRepositoryImpl) CreateLogin(ctx context.Context, in repository.CreateSessionParams) (entity.SessionUser, error) {
	var user entity.SessionUser
	id, err := postgres.UUID(in.UserID)
	if err != nil {
		return user, postgres.WrapError("parse login user id", err)
	}
	err = postgres.WithTx(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		// Recheck under a row lock after bcrypt, preventing stale credentials or an
		// account deactivated during password verification from creating a session.
		current, err := q.LockAuthUser(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.ErrUnauthorized
		}
		if err != nil {
			return postgres.WrapError("lock login user", err)
		}
		if !current.IsActive || current.PasswordHash == nil || *current.PasswordHash != in.ExpectedPasswordHash {
			return apperr.ErrUnauthorized
		}
		var ip *string
		if in.Client.IP != "" {
			ip = &in.Client.IP
		}
		sessionID, err := q.CreateAuthSession(ctx, dbgen.CreateAuthSessionParams{
			UserID: id, TokenHash: in.TokenHash, ExpiresAt: pgtype.Timestamptz{Time: in.ExpiresAt, Valid: true}, UserAgent: &in.Client.UserAgent, Ip: ip,
		})
		if err != nil {
			return postgres.WrapError("create session", err)
		}
		if err = q.TouchAuthLogin(ctx, id); err != nil {
			return postgres.WrapError("record login time", err)
		}
		sid := postgres.UUIDString(sessionID)
		if err = q.WriteAuthAudit(ctx, dbgen.WriteAuthAuditParams{ActorID: id, Action: "auth.login", EntityID: &sid}); err != nil {
			return postgres.WrapError("audit login", err)
		}
		user = entity.SessionUser{ID: postgres.UUIDString(current.ID), Name: current.Name, Role: enum.Role(current.Role)}
		return nil
	})
	return user, err
}

func (r *SessionRepositoryImpl) Load(ctx context.Context, hash []byte) (entity.SessionUser, error) {
	row, err := r.queries.LoadAuthSession(ctx, hash)
	if errors.Is(err, pgx.ErrNoRows) {
		return entity.SessionUser{}, apperr.ErrUnauthorized
	}
	return entity.SessionUser{ID: postgres.UUIDString(row.ID), Name: row.Name, Role: enum.Role(row.Role)}, postgres.WrapError("load session", err)
}

func (r *SessionRepositoryImpl) Delete(ctx context.Context, hash []byte) error {
	return postgres.WithTx(ctx, r.pool, func(tx pgx.Tx) error {
		q := r.queries.WithTx(tx)
		deleted, err := q.DeleteAuthSession(ctx, hash)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return postgres.WrapError("delete session", err)
		}
		sid := postgres.UUIDString(deleted.ID)
		return postgres.WrapError("audit logout", q.WriteAuthAudit(ctx, dbgen.WriteAuthAuditParams{ActorID: deleted.UserID, Action: "auth.logout", EntityID: &sid}))
	})
}

func (r *SessionRepositoryImpl) DeleteExpired(ctx context.Context) error {
	_, err := r.queries.DeleteExpiredAuthSessions(ctx)
	return postgres.WrapError("delete expired sessions", err)
}
