// Package controller serves the admin insights endpoints.
package controller

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
)

type InsightsController struct {
	insights service.InsightsService
	sync     service.SyncService
}

func NewInsightsController(insights service.InsightsService, sync service.SyncService) *InsightsController {
	return &InsightsController{insights: insights, sync: sync}
}

// Register adds the routes. The app calls it only inside the LoadSession +
// RequireAdmin group, so every request here comes from an admin.
func (c *InsightsController) Register(r chi.Router) {
	r.Get("/insights", c.Get)
	r.Post("/insights/sync", c.Sync)
}

// Get handles GET /api/v1/admin/insights?from=2026-12-01&to=2026-12-31.
func (c *InsightsController) Get(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	out, err := c.insights.Get(r.Context(), query.Get("from"), query.Get("to"))
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	// The numbers name readers: no shared cache may keep them.
	w.Header().Set("Cache-Control", "private, no-store")
	httpx.WriteJSON(w, http.StatusOK, out)
}

// Sync handles POST /api/v1/admin/insights/sync. It copies what is new from
// PostgreSQL; ?mode=full empties the reading facts and loads them all again.
func (c *InsightsController) Sync(w http.ResponseWriter, r *http.Request) {
	mode := entity.SyncMode(r.URL.Query().Get("mode"))
	if mode == "" {
		mode = entity.SyncIncremental
	}
	if mode != entity.SyncIncremental && mode != entity.SyncFull {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "mode must be incremental or full")
		return
	}
	report, err := c.sync.Run(r.Context(), mode)
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	httpx.WriteJSON(w, http.StatusOK, report)
}
