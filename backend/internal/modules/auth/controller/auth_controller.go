package controller

import (
	"mime"
	"net"
	"net/http"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
)

type AuthController struct {
	service service.AuthService
	secure  bool
	limiter *LoginLimiter
}

func NewAuthController(svc service.AuthService, secure bool) *AuthController {
	return &AuthController{service: svc, secure: secure, limiter: NewLoginLimiter()}
}
func response(user entity.SessionUser) dto.UserResponse {
	return dto.UserResponse{ID: user.ID, Name: user.Name, Role: user.Role}
}
func (c *AuthController) Login(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		httpx.WriteError(w, 415, "unsupported_media_type", "send application/json")
		return
	}
	var in dto.LoginRequest
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = ""
	}
	// Forwarded headers are not trusted. Reverse-proxy IP support needs an explicit trust policy.
	if !c.limiter.Allow(ip, in.Email) {
		w.Header().Set("Retry-After", "60")
		httpx.WriteError(w, 429, "rate_limited", "too many sign-in attempts; try again later")
		return
	}
	ua := r.UserAgent()
	if len(ua) > 1024 {
		ua = ua[:1024]
	}
	result, err := c.service.Login(r.Context(), in.Email, in.Password, entity.ClientInfo{IP: ip, UserAgent: ua})
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: config.CookieName, Value: result.Token, Path: "/", HttpOnly: true, Secure: c.secure, SameSite: http.SameSiteLaxMode, MaxAge: int(config.SessionTTL / time.Second), Expires: result.ExpiresAt})
	httpx.WriteJSON(w, 200, response(result.User))
}
func (c *AuthController) Logout(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	raw := ""
	if cookie, err := r.Cookie(config.CookieName); err == nil {
		raw = cookie.Value
	}
	if err := c.service.Logout(r.Context(), raw); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: config.CookieName, Value: "", Path: "/", HttpOnly: true, Secure: c.secure, SameSite: http.SameSiteLaxMode, MaxAge: -1, Expires: time.Unix(1, 0)})
	w.WriteHeader(http.StatusNoContent)
}
func (c *AuthController) Me(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, ok := UserFromContext(r.Context())
	if !ok {
		httpx.WriteError(w, 401, "unauthorized", "sign in required")
		return
	}
	httpx.WriteJSON(w, 200, response(user))
}
