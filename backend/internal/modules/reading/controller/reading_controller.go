// Package controller serves the reading progress and reading event endpoints.
package controller

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	auth "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/controller"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
)

type ReadingController struct{ service service.ReadingService }

func NewReadingController(service service.ReadingService) *ReadingController {
	return &ReadingController{service: service}
}

// RegisterMe adds the private learner routes. The app calls it only inside the
// LoadSession + RequireUser group, so a session user always exists here.
func (c *ReadingController) RegisterMe(r chi.Router) {
	r.Get("/progress", c.ListProgress)
	r.Put("/books/{slug}/progress", c.SaveProgress)
}

// ListProgress handles GET /api/v1/me/progress.
func (c *ReadingController) ListProgress(w http.ResponseWriter, r *http.Request) {
	out, err := c.service.ListProgress(r.Context(), userID(r))
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	writePrivate(w, out)
}

// SaveProgress handles PUT /api/v1/me/books/{slug}/progress.
func (c *ReadingController) SaveProgress(w http.ResponseWriter, r *http.Request) {
	var in dto.SaveProgressRequest
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.SaveProgress(r.Context(), userID(r), chi.URLParam(r, "slug"), in)
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	writePrivate(w, out)
}

// RecordEvents handles POST /api/v1/events for guests and learners. The app puts
// it behind LoadSession + AllowReader, so an admin never reaches it.
//
// The body is read as JSON whatever the Content-Type says, and no custom header is
// needed. That is what lets navigator.sendBeacon deliver the last batch while the
// page is closing.
func (c *ReadingController) RecordEvents(w http.ResponseWriter, r *http.Request) {
	var in dto.EventBatch
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	if err := c.service.RecordEvents(r.Context(), userID(r), in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// userID returns the signed-in user's id, or "" for a guest. It reads only the
// session placed in the request context by the auth middleware.
func userID(r *http.Request) string {
	user, _ := auth.UserFromContext(r.Context())
	return user.ID
}

func writePrivate(w http.ResponseWriter, value any) {
	w.Header().Set("Cache-Control", "private, no-store")
	httpx.WriteJSON(w, http.StatusOK, value)
}
