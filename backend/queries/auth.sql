-- name: LockAuthUser :one
SELECT id, name, role, password_hash, is_active FROM users WHERE id = $1 FOR UPDATE;

-- name: CreateAuthSession :one
INSERT INTO sessions (user_id, token_hash, expires_at, user_agent, ip)
VALUES ($1, $2, $3, $4, sqlc.narg(ip)::text::inet)
RETURNING id;

-- name: TouchAuthLogin :exec
UPDATE users SET last_login_at = now() WHERE id = $1;

-- name: WriteAuthAudit :exec
INSERT INTO audit_log (actor_id, action, entity, entity_id)
VALUES ($1, $2, 'session', $3);

-- name: LoadAuthSession :one
SELECT u.id, u.name, u.role FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = $1 AND s.expires_at > now() AND u.is_active;

-- name: DeleteAuthSession :one
DELETE FROM sessions WHERE token_hash = $1 RETURNING id, user_id;

-- name: DeleteExpiredAuthSessions :execrows
DELETE FROM sessions WHERE expires_at <= now();
