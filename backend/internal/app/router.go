// Package app assembles module implementations and the HTTP router.
package app

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/controller"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/repository"
	healthimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/service/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
)

// Deps are the dependencies the handlers need.
type Deps struct {
	DB      repository.HealthRepository
	Version string
	Logger  *slog.Logger // optional; defaults to slog.Default()
}

// NewRouter builds the HTTP handler tree.
func NewRouter(d Deps) http.Handler {
	if d.Logger == nil {
		d.Logger = slog.Default()
	}

	r := chi.NewRouter()
	r.Use(middleware.RequestID)
	r.Use(middleware.RealIP)
	r.Use(httpx.RequestLogger(d.Logger))
	r.Use(httpx.Recoverer(d.Logger))
	r.Use(middleware.Timeout(30 * time.Second))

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
	})

	return r
}
