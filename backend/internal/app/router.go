// Package app assembles module implementations and the HTTP router.
package app

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	analyticscontroller "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/controller"
	authcontroller "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/controller"
	authservice "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/service"
	contentcontroller "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/controller"
	contentservice "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service"
	readingcontroller "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/controller"
	readingservice "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/controller"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/repository"
	healthimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/service/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
)

// Deps are the dependencies the handlers need.
type Deps struct {
	DB            repository.HealthRepository
	Version       string
	AdminContent  contentservice.AdminContentService
	Content       contentservice.ContentService
	Reading       readingservice.ReadingService
	Auth          authservice.AuthService
	Analytics     *Analytics // optional; nil leaves the insights endpoints out
	SecureCookies bool
	Logger        *slog.Logger // optional; defaults to slog.Default()
}

// NewRouter builds the HTTP handler tree.
func NewRouter(d Deps) http.Handler {
	if d.Logger == nil {
		d.Logger = slog.Default()
	}

	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(httpx.RequestLogger(d.Logger))
	r.Use(httpx.Recoverer(d.Logger))
	r.Use(middleware.Timeout(30 * time.Second))
	protection := http.NewCrossOriginProtection()
	protection.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteError(w, 403, "cross_origin", "cross-origin mutation is not allowed")
	}))
	r.Use(protection.Handler)

	// Unknown routes / methods answer in the same JSON error shape as everything else.
	r.NotFound(func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "no route for "+r.Method+" "+r.URL.Path)
	})
	r.MethodNotAllowed(func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteError(w, http.StatusMethodNotAllowed, "method_not_allowed", r.Method+" is not allowed on "+r.URL.Path)
	})

	// Liveness probe: is the process alive? Never touches dependencies.
	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Write([]byte("ok"))
	})

	r.Route("/api/v1", func(r chi.Router) {
		healthService := healthimpl.NewHealthService(d.DB, d.Version)
		healthController := controller.NewHealthController(healthService)
		r.Get("/health", healthController.Check)
		if d.Auth != nil {
			auth := authcontroller.NewAuthController(d.Auth, d.SecureCookies)
			r.Post("/auth/login", auth.Login)
			r.Post("/auth/logout", auth.Logout)
			r.With(authcontroller.LoadSession(d.Auth), authcontroller.RequireSignedIn).Get("/auth/me", auth.Me)
			// Learner content reads; the admin module owns its separate management endpoints.
			r.Group(func(user chi.Router) {
				user.Use(authcontroller.LoadSession(d.Auth), authcontroller.AllowReader)
				if d.Content != nil {
					content := contentcontroller.NewContentController(d.Content)
					user.Get("/books", content.ListBooks)
					user.Get("/books/{slug}", content.GetBook)
					user.Get("/books/{slug}/chapters/{chapterSlug}", content.GetChapter)
				}
				if d.Reading != nil {
					// Reading events (ANA-01) come from guests too, so they sit in this group.
					user.Post("/events", readingcontroller.NewReadingController(d.Reading).RecordEvents)
				}
			})
			// Private learner workspace: guests get 401, admins 403.
			r.Route("/me", func(me chi.Router) {
				me.Use(authcontroller.LoadSession(d.Auth), authcontroller.RequireUser)
				if d.Reading != nil {
					readingcontroller.NewReadingController(d.Reading).RegisterMe(me)
				}
			})
			r.Route("/admin", func(admin chi.Router) {
				admin.Use(authcontroller.LoadSession(d.Auth), authcontroller.RequireAdmin)
				if d.AdminContent != nil {
					contentcontroller.NewAdminContentController(d.AdminContent).Register(admin)
				}
				if d.Analytics != nil {
					analyticscontroller.NewInsightsController(d.Analytics.Insights, d.Analytics.Sync).Register(admin)
				}
			})
		}
	})

	return r
}
