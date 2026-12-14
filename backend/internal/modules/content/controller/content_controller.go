package controller

import (
	"github.com/go-chi/chi/v5"
	auth "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/controller"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
	"net/http"
)

type ContentController struct{ service service.ContentService }

func NewContentController(service service.ContentService) *ContentController {
	return &ContentController{service: service}
}
func (c *ContentController) ListBooks(w http.ResponseWriter, r *http.Request) {
	value, err := c.service.ListBooks(r.Context())
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	write(w, value)
}
func (c *ContentController) GetBook(w http.ResponseWriter, r *http.Request) {
	value, err := c.service.GetBook(r.Context(), chi.URLParam(r, "slug"), reader(r))
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	write(w, value)
}
func (c *ContentController) GetChapter(w http.ResponseWriter, r *http.Request) {
	value, err := c.service.GetChapter(r.Context(), chi.URLParam(r, "slug"), chi.URLParam(r, "chapterSlug"), reader(r))
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	write(w, value)
}
func write(w http.ResponseWriter, value any) {
	w.Header().Set("Cache-Control", "private, no-store")
	httpx.WriteJSON(w, http.StatusOK, value)
}

func reader(r *http.Request) entity.Reader {
	u, _ := auth.UserFromContext(r.Context())
	return entity.Reader{UserID: u.ID}
}
