package controller

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
)

func (c *AdminContentController) ListChapterRevisions(w http.ResponseWriter, r *http.Request) {
	offset := 0
	if raw := r.URL.Query().Get("offset"); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil {
			httpx.WriteErr(w, r, &apperr.ValidationError{Fields: map[string]string{"offset": "must be an integer"}})
			return
		}
		offset = value
	}
	out, err := c.service.ListChapterRevisions(r.Context(), chi.URLParam(r, "slug"), chi.URLParam(r, "chapterSlug"), offset)
	adminResult(w, r, 200, out, err)
}
func (c *AdminContentController) GetChapterRevision(w http.ResponseWriter, r *http.Request) {
	out, err := c.service.GetChapterRevision(r.Context(), chi.URLParam(r, "slug"), chi.URLParam(r, "chapterSlug"), chi.URLParam(r, "revisionID"))
	adminResult(w, r, 200, out, err)
}
func (c *AdminContentController) RestoreChapterRevision(w http.ResponseWriter, r *http.Request) {
	var in dto.ContentVersion
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.RestoreChapterRevision(r.Context(), actor(r), chi.URLParam(r, "slug"), chi.URLParam(r, "chapterSlug"), chi.URLParam(r, "revisionID"), in)
	adminResult(w, r, 200, out, err)
}
