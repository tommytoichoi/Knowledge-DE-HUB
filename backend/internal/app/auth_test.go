package app_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	authconfig "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/controller"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/entity"
	authrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/repository"
	authrepoimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	userrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	userrepoimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository/impl"
	userservice "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/password"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
	"golang.org/x/crypto/bcrypt"
)

// This service stub isolates transport throttling from expensive bcrypt work.
type rejectingAuth struct{}

func (rejectingAuth) Login(context.Context, string, string, entity.ClientInfo) (entity.LoginResult, error) {
	return entity.LoginResult{}, apperr.ErrUnauthorized
}
func (rejectingAuth) LoadSession(context.Context, string) (entity.SessionUser, error) {
	return entity.SessionUser{}, apperr.ErrUnauthorized
}
func (rejectingAuth) Logout(context.Context, string) error { return nil }
func (rejectingAuth) DeleteExpired(context.Context) error  { return nil }

func TestLoginLimiterUsesPeerIP(t *testing.T) {
	router := app.NewRouter(app.Deps{Auth: rejectingAuth{}})
	for i := 0; i < 21; i++ {
		// Both account and spoofed forwarding address change; the TCP peer stays the same.
		w := authRequest(t, router, "POST", "/api/v1/auth/login", dto.LoginRequest{Email: fmt.Sprintf("reader%d@example.com", i), Password: "wrong"}, nil, map[string]string{"X-Forwarded-For": fmt.Sprintf("203.0.113.%d", i+1), "X-Real-IP": fmt.Sprintf("203.0.113.%d", i+1)})
		want := 401
		if i == 20 {
			want = 429
		}
		if w.Code != want {
			t.Fatalf("attempt=%d status=%d want %d", i, w.Code, want)
		}
	}
}

func authRequest(t *testing.T, router http.Handler, method, path string, body any, cookie *http.Cookie, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var data []byte
	if body != nil {
		var err error
		data, err = json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
	}
	r := httptest.NewRequest(method, path, bytes.NewReader(data))
	r.Header.Set("Content-Type", "application/json")
	if cookie != nil {
		r.AddCookie(cookie)
	}
	for key, value := range headers {
		r.Header.Set(key, value)
	}
	w := httptest.NewRecorder()
	router.ServeHTTP(w, r)
	return w
}

func TestCreateUserPasswords(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	svc := app.NewUserService(pool)
	plain := []byte("a-fixture-password")
	user, err := svc.CreateUser(ctx, userservice.CreateUserInput{Email: "admin@example.com", Name: "Admin", Role: enum.RoleAdmin, Password: plain})
	if err != nil {
		t.Fatal(err)
	}
	if user.PasswordHash == nil || *user.PasswordHash == string(plain) {
		t.Fatal("password was not hashed")
	}
	cost, err := bcrypt.Cost([]byte(*user.PasswordHash))
	if err != nil || cost != 12 {
		t.Fatalf("bcrypt cost=%d, err=%v", cost, err)
	}
	if !password.Matches(*user.PasswordHash, plain) || password.Matches(*user.PasswordHash, []byte("wrong")) {
		t.Fatal("password verification failed")
	}
	for _, tc := range []userservice.CreateUserInput{
		{Email: "invalid", Name: "A", Role: enum.RoleUser, Password: plain},
		{Email: "a@example.com", Name: "A", Role: "owner", Password: plain},
		{Email: "a@example.com", Name: "A", Role: enum.RoleUser, Password: []byte("short")},
		{Email: "a@example.com", Name: "A", Role: enum.RoleUser, Password: bytes.Repeat([]byte("a"), 73)},
	} {
		_, err := svc.CreateUser(ctx, tc)
		var validation *apperr.ValidationError
		if !errors.As(err, &validation) {
			t.Fatalf("invalid account should fail validation: %v", err)
		}
	}
}

func TestAuthHTTPAndSessions(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx, cancel := context.WithTimeout(context.Background(), 180*time.Second)
	defer cancel()
	// Cheap fixture hashes keep integration tests fast; the production cost is tested above.
	hashBytes, err := bcrypt.GenerateFromPassword([]byte("fixture-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	hash := string(hashBytes)
	repo := userrepoimpl.New(pool)
	learner, err := repo.Create(ctx, userrepo.CreateUserParams{Email: "reader@example.com", Name: "Reader", Role: enum.RoleUser, PasswordHash: &hash})
	if err != nil {
		t.Fatal(err)
	}
	admin, err := repo.Create(ctx, userrepo.CreateUserParams{Email: "admin@example.com", Name: "Admin", Role: enum.RoleAdmin, PasswordHash: &hash})
	if err != nil {
		t.Fatal(err)
	}
	_, err = repo.Create(ctx, userrepo.CreateUserParams{Email: "external@example.com", Name: "External", Role: enum.RoleUser})
	if err != nil {
		t.Fatal(err)
	}
	auth, err := app.NewAuthService(pool)
	if err != nil {
		t.Fatal(err)
	}
	newRouter := func(secure bool) http.Handler {
		return app.NewRouter(app.Deps{DB: pool, Auth: auth, SecureCookies: secure})
	}
	login := func(email string, secure bool) *http.Cookie {
		t.Helper()
		w := authRequest(t, newRouter(secure), "POST", "/api/v1/auth/login", dto.LoginRequest{Email: email, Password: "fixture-password"}, nil, nil)
		if w.Code != 200 {
			t.Fatalf("login status=%d body=%s", w.Code, w.Body.String())
		}
		cookies := w.Result().Cookies()
		if len(cookies) != 1 || cookies[0].Name != authconfig.CookieName {
			t.Fatal("missing session cookie")
		}
		cookie := cookies[0]
		if !cookie.HttpOnly || cookie.Secure != secure || cookie.SameSite != http.SameSiteLaxMode || cookie.Path != "/" || cookie.MaxAge != 14*24*60*60 || time.Until(cookie.Expires) < authconfig.SessionTTL-time.Minute {
			t.Fatal("wrong cookie policy")
		}
		var response map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if len(response) != 3 || response["id"] == nil || response["name"] == nil || response["role"] == nil {
			t.Fatalf("unexpected public fields: %v", response)
		}
		if strings.Contains(w.Body.String(), hash) || strings.Contains(w.Body.String(), cookie.Value) {
			t.Fatal("session/hash leaked into body")
		}
		return cookie
	}
	count := func(query string, args ...any) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, query, args...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	t.Run("success persists only token hash and records audit", func(t *testing.T) {
		cookie := login("READER@EXAMPLE.COM", false)
		decoded, err := base64.RawURLEncoding.DecodeString(cookie.Value)
		if err != nil || len(decoded) != 32 {
			t.Fatal("token must contain 32 random bytes")
		}
		digest := sha256.Sum256(decoded)
		if count("SELECT count(*) FROM sessions WHERE token_hash=$1", digest[:]) != 1 {
			t.Fatal("session hash missing")
		}
		if count("SELECT count(*) FROM sessions WHERE token_hash=$1", []byte(cookie.Value)) != 0 {
			t.Fatal("raw token stored")
		}
		if count("SELECT count(*) FROM users WHERE id=$1 AND last_login_at IS NOT NULL", learner.ID) != 1 || count("SELECT count(*) FROM audit_log WHERE actor_id=$1 AND action='auth.login'", learner.ID) != 1 {
			t.Fatal("login metadata missing")
		}
		w := authRequest(t, newRouter(false), "GET", "/api/v1/auth/me", nil, cookie, nil)
		if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("me status=%d", w.Code)
		}
		w = authRequest(t, newRouter(false), "POST", "/api/v1/auth/logout", nil, cookie, nil)
		if w.Code != 204 || len(w.Result().Cookies()) != 1 || w.Result().Cookies()[0].MaxAge != -1 {
			t.Fatal("logout failed to clear cookie")
		}
		if count("SELECT count(*) FROM sessions WHERE token_hash=$1", digest[:]) != 0 || count("SELECT count(*) FROM audit_log WHERE actor_id=$1 AND action='auth.logout'", learner.ID) != 1 {
			t.Fatal("logout did not revoke/audit")
		}
		if w := authRequest(t, newRouter(false), "GET", "/api/v1/auth/me", nil, cookie, nil); w.Code != 401 {
			t.Fatal("revoked cookie still accepted")
		}
	})
	t.Run("credential failures have identical responses", func(t *testing.T) {
		before := count("SELECT count(*) FROM sessions")
		var expected string
		for _, in := range []dto.LoginRequest{{Email: learner.Email, Password: "wrong"}, {Email: "missing@example.com", Password: "fixture-password"}, {Email: "external@example.com", Password: "fixture-password"}} {
			w := authRequest(t, newRouter(false), "POST", "/api/v1/auth/login", in, nil, nil)
			if w.Code != 401 {
				t.Fatalf("want 401, got %d", w.Code)
			}
			if expected == "" {
				expected = w.Body.String()
			} else if w.Body.String() != expected {
				t.Fatal("account enumeration via error response")
			}
		}
		if _, err := pool.Exec(ctx, "UPDATE users SET is_active=false WHERE id=$1", learner.ID); err != nil {
			t.Fatal(err)
		}
		w := authRequest(t, newRouter(false), "POST", "/api/v1/auth/login", dto.LoginRequest{Email: learner.Email, Password: "fixture-password"}, nil, nil)
		if w.Code != 401 || w.Body.String() != expected {
			t.Fatal("inactive login must fail identically")
		}
		if _, err := pool.Exec(ctx, "UPDATE users SET is_active=true WHERE id=$1", learner.ID); err != nil {
			t.Fatal(err)
		}
		if count("SELECT count(*) FROM sessions") != before {
			t.Fatal("failed login created a session")
		}
	})
	t.Run("secure cookie and role isolation use current DB state", func(t *testing.T) {
		readerCookie := login(learner.Email, false)
		adminCookie := login(admin.Email, true)
		mux := chi.NewRouter()
		mux.Use(controller.LoadSession(auth))
		ok := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if _, exists := controller.UserFromContext(r.Context()); !exists {
				t.Error("principal missing")
			}
			w.WriteHeader(204)
		})
		mux.With(controller.RequireUser).Get("/user", ok)
		mux.With(controller.RequireAdmin).Get("/admin", ok)
		for _, tc := range []struct {
			path   string
			cookie *http.Cookie
			status int
		}{
			{"/user", nil, 401}, {"/admin", nil, 401}, {"/user", readerCookie, 204}, {"/admin", readerCookie, 403}, {"/admin", adminCookie, 204}, {"/user", adminCookie, 403},
		} {
			if w := authRequest(t, mux, "GET", tc.path, nil, tc.cookie, nil); w.Code != tc.status {
				t.Fatalf("%s status=%d want %d", tc.path, w.Code, tc.status)
			}
		}
		if _, err := pool.Exec(ctx, "UPDATE users SET role='admin' WHERE id=$1", learner.ID); err != nil {
			t.Fatal(err)
		}
		if w := authRequest(t, mux, "GET", "/user", nil, readerCookie, nil); w.Code != 403 {
			t.Fatal("stale role accepted")
		}
		if w := authRequest(t, mux, "GET", "/admin", nil, readerCookie, nil); w.Code != 204 {
			t.Fatal("current role not loaded")
		}
		if _, err := pool.Exec(ctx, "UPDATE users SET is_active=false WHERE id=$1", learner.ID); err != nil {
			t.Fatal(err)
		}
		if w := authRequest(t, mux, "GET", "/admin", nil, readerCookie, nil); w.Code != 401 {
			t.Fatal("inactive session accepted")
		}
		if _, err := pool.Exec(ctx, "UPDATE users SET is_active=true,role='user' WHERE id=$1", learner.ID); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("unknown expired and malformed tokens are signed out; cleanup removes expired", func(t *testing.T) {
		cookie := login(learner.Email, false)
		decoded, _ := base64.RawURLEncoding.DecodeString(cookie.Value)
		digest := sha256.Sum256(decoded)
		if _, err := pool.Exec(ctx, "UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1", digest[:]); err != nil {
			t.Fatal(err)
		}
		for _, candidate := range []*http.Cookie{nil, cookie, {Name: authconfig.CookieName, Value: "bad"}, {Name: authconfig.CookieName, Value: strings.Repeat("A", 43)}} {
			if w := authRequest(t, newRouter(false), "GET", "/api/v1/auth/me", nil, candidate, nil); w.Code != 401 {
				t.Fatalf("invalid token status=%d", w.Code)
			}
		}
		if err := auth.DeleteExpired(ctx); err != nil {
			t.Fatal(err)
		}
		if count("SELECT count(*) FROM sessions WHERE token_hash=$1", digest[:]) != 0 {
			t.Fatal("expired row not cleaned")
		}
	})
	t.Run("login throttling cannot be bypassed with forwarded IP headers", func(t *testing.T) {
		router := newRouter(false)
		for i := 0; i < 6; i++ {
			w := authRequest(t, router, "POST", "/api/v1/auth/login", dto.LoginRequest{Email: learner.Email, Password: "wrong"}, nil, map[string]string{"X-Forwarded-For": fmt.Sprintf("203.0.113.%d", i+1)})
			want := 401
			if i == 5 {
				want = 429
			}
			if w.Code != want {
				t.Fatalf("attempt %d status=%d want %d", i, w.Code, want)
			}
		}
	})
	t.Run("cross-site login and logout are denied before mutation", func(t *testing.T) {
		for _, path := range []string{"/api/v1/auth/login", "/api/v1/auth/logout"} {
			w := authRequest(t, newRouter(false), "POST", path, dto.LoginRequest{Email: learner.Email, Password: "fixture-password"}, nil, map[string]string{"Origin": "https://other.example", "Sec-Fetch-Site": "cross-site"})
			if w.Code != 403 {
				t.Fatalf("cross-site %s status=%d", path, w.Code)
			}
		}
	})
	t.Run("changed credentials are rejected at session commit", func(t *testing.T) {
		repo := authrepoimpl.NewSessionRepository(pool)
		_, err := repo.CreateLogin(ctx, authrepo.CreateSessionParams{UserID: learner.ID, ExpectedPasswordHash: "stale-hash", TokenHash: bytes.Repeat([]byte{1}, 32), ExpiresAt: time.Now().Add(time.Hour), Client: entity.ClientInfo{}})
		if !errors.Is(err, apperr.ErrUnauthorized) {
			t.Fatalf("stale hash accepted: %v", err)
		}
	})
	t.Run("failed audit rolls back session and login timestamp", func(t *testing.T) {
		before := count("SELECT count(*) FROM sessions")
		if _, err := pool.Exec(ctx, `UPDATE users SET last_login_at=NULL WHERE id=$1`, learner.ID); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `CREATE FUNCTION reject_login_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test audit failure'; END; $$; CREATE TRIGGER reject_login BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION reject_login_audit();`); err != nil {
			t.Fatal(err)
		}
		_, err := auth.Login(ctx, learner.Email, "fixture-password", entity.ClientInfo{})
		if err == nil {
			t.Fatal("expected audit error")
		}
		if count("SELECT count(*) FROM sessions") != before || count("SELECT count(*) FROM users WHERE id=$1 AND last_login_at IS NOT NULL", learner.ID) != 0 {
			t.Fatal("partial login persisted")
		}
	})
}
