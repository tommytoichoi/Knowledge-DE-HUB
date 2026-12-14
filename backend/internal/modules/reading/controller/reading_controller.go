// Package controller serves the reading progress, bookmark, reading settings, annotation and reading event endpoints.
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
	r.Get("/books/{slug}/bookmark", c.GetBookmark)
	r.Put("/books/{slug}/bookmark", c.SaveBookmark)
	r.Delete("/books/{slug}/bookmark", c.DeleteBookmark)
	r.Get("/settings", c.GetSettings)
	r.Put("/settings", c.SaveSettings)
	r.Get("/annotations", c.ListAnnotations)
	r.Post("/annotations", c.CreateAnnotation)
	r.Patch("/annotations/{id}", c.UpdateAnnotation)
	r.Delete("/annotations/{id}", c.DeleteAnnotation)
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

// GetBookmark handles GET /api/v1/me/books/{slug}/bookmark.
//
// "No bookmark" is answered with 204 No Content and not 404: the reader asks on
// every open, and a browser logs each 404 as an error in its console. 404 is kept
// for a book that does not exist or is not published.
func (c *ReadingController) GetBookmark(w http.ResponseWriter, r *http.Request) {
	out, found, err := c.service.GetBookmark(r.Context(), userID(r), chi.URLParam(r, "slug"))
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	if !found {
		// The empty answer is private too: it must not be cached and replayed after
		// the reader places a bookmark.
		w.Header().Set("Cache-Control", "private, no-store")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	writePrivate(w, out)
}

// SaveBookmark handles PUT /api/v1/me/books/{slug}/bookmark.
func (c *ReadingController) SaveBookmark(w http.ResponseWriter, r *http.Request) {
	var in dto.SaveBookmarkRequest
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.SaveBookmark(r.Context(), userID(r), chi.URLParam(r, "slug"), in)
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	writePrivate(w, out)
}

// DeleteBookmark handles DELETE /api/v1/me/books/{slug}/bookmark. It answers 204
// whether or not a bookmark existed, so repeating the request is harmless.
func (c *ReadingController) DeleteBookmark(w http.ResponseWriter, r *http.Request) {
	if err := c.service.DeleteBookmark(r.Context(), userID(r), chi.URLParam(r, "slug")); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// GetSettings handles GET /api/v1/me/settings. A learner who never saved settings
// gets 204 No Content, for the same reason as GetBookmark: it is a normal state,
// not an error.
func (c *ReadingController) GetSettings(w http.ResponseWriter, r *http.Request) {
	out, found, err := c.service.GetSettings(r.Context(), userID(r))
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	if !found {
		w.Header().Set("Cache-Control", "private, no-store")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	writePrivate(w, out)
}

// SaveSettings handles PUT /api/v1/me/settings.
func (c *ReadingController) SaveSettings(w http.ResponseWriter, r *http.Request) {
	var in dto.SaveSettingsRequest
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.SaveSettings(r.Context(), userID(r), in)
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	writePrivate(w, out)
}

// ListAnnotations handles GET /api/v1/me/annotations?book={slug}.
func (c *ReadingController) ListAnnotations(w http.ResponseWriter, r *http.Request) {
	// r.URL.Query() parses the part after "?"; Get returns "" when the key is absent.
	book := r.URL.Query().Get("book")
	if book == "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "query parameter \"book\" is required")
		return
	}
	out, err := c.service.ListAnnotations(r.Context(), userID(r), book)
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	writePrivate(w, out)
}

// CreateAnnotation handles POST /api/v1/me/annotations. It answers 201 Created:
// unlike PUT, every successful POST makes a new record.
func (c *ReadingController) CreateAnnotation(w http.ResponseWriter, r *http.Request) {
	var in dto.CreateAnnotationRequest
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.CreateAnnotation(r.Context(), userID(r), in)
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	httpx.WriteJSON(w, http.StatusCreated, out)
}

// UpdateAnnotation handles PATCH /api/v1/me/annotations/{id}.
func (c *ReadingController) UpdateAnnotation(w http.ResponseWriter, r *http.Request) {
	var in dto.UpdateAnnotationRequest
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.UpdateAnnotation(r.Context(), userID(r), chi.URLParam(r, "id"), in)
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	writePrivate(w, out)
}

// DeleteAnnotation handles DELETE /api/v1/me/annotations/{id}.
func (c *ReadingController) DeleteAnnotation(w http.ResponseWriter, r *http.Request) {
	if err := c.service.DeleteAnnotation(r.Context(), userID(r), chi.URLParam(r, "id")); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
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
