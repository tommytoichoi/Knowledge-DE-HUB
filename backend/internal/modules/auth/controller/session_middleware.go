package controller

import (
	"context"
	"errors"
	"net/http"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
)

type sessionKey struct{}

func UserFromContext(ctx context.Context) (entity.SessionUser, bool) {
	user, ok := ctx.Value(sessionKey{}).(entity.SessionUser)
	return user, ok
}

func LoadSession(svc service.AuthService) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			cookie, err := r.Cookie(config.CookieName)
			if err != nil {
				next.ServeHTTP(w, r)
				return
			}
			user, err := svc.LoadSession(r.Context(), cookie.Value)
			if errors.Is(err, apperr.ErrUnauthorized) {
				next.ServeHTTP(w, r)
				return
			}
			if err != nil {
				httpx.WriteErr(w, r, err)
				return
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), sessionKey{}, user)))
		})
	}
}
func RequireSignedIn(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := UserFromContext(r.Context()); !ok {
			httpx.WriteErr(w, r, apperr.ErrUnauthorized)
			return
		}
		next.ServeHTTP(w, r)
	})
}
func RequireRole(role enum.Role) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return RequireSignedIn(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user, _ := UserFromContext(r.Context())
			if user.Role != role {
				httpx.WriteErr(w, r, apperr.ErrForbidden)
				return
			}
			next.ServeHTTP(w, r)
		}))
	}
}
func RequireUser(next http.Handler) http.Handler  { return RequireRole(enum.RoleUser)(next) }
func RequireAdmin(next http.Handler) http.Handler { return RequireRole(enum.RoleAdmin)(next) }

// AllowReader admits anonymous previews and members while preserving the admin/learner boundary.
func AllowReader(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if user, ok := UserFromContext(r.Context()); ok && user.Role != enum.RoleUser {
			httpx.WriteErr(w, r, apperr.ErrForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}
