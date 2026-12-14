package controller

import (
	"github.com/go-chi/chi/v5"
	auth "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/controller"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
	"net/http"
)

type AdminContentController struct{ service service.AdminContentService }

func NewAdminContentController(s service.AdminContentService) *AdminContentController {
	return &AdminContentController{service: s}
}

// Register is called only inside the app's LoadSession + RequireAdmin group.
func (c *AdminContentController) Register(r chi.Router) {
	r.Get("/books/{slug}/chapters/{chapterSlug}/revisions", c.ListChapterRevisions)
	r.Get("/books/{slug}/chapters/{chapterSlug}/revisions/{revisionID}", c.GetChapterRevision)
	r.Post("/books/{slug}/chapters/{chapterSlug}/revisions/{revisionID}/restore", c.RestoreChapterRevision)
	r.Post("/books/{slug}/publish", c.PublishBook)
	r.Post("/books/{slug}/unpublish", c.UnpublishBook)
	r.Post("/books/{slug}/chapters/{chapterSlug}/publish", c.PublishChapter)
	r.Post("/books/{slug}/chapters/{chapterSlug}/unpublish", c.UnpublishChapter)
	r.Get("/books", c.ListBooks)
	r.Post("/books", c.CreateBook)
	r.Put("/books/reorder", c.ReorderBooks)
	r.Get("/books/{slug}", c.GetBook)
	r.Patch("/books/{slug}", c.UpdateBook)
	r.Delete("/books/{slug}", c.DeleteBook)
	r.Post("/books/{slug}/chapters", c.CreateChapter)
	r.Put("/books/{slug}/chapters/reorder", c.ReorderChapters)
	r.Get("/books/{slug}/chapters/{chapterSlug}", c.GetChapter)
	r.Patch("/books/{slug}/chapters/{chapterSlug}", c.UpdateChapter)
	r.Delete("/books/{slug}/chapters/{chapterSlug}", c.DeleteChapter)
}
func actor(r *http.Request) string { user, _ := auth.UserFromContext(r.Context()); return user.ID }
func adminResult(w http.ResponseWriter, r *http.Request, status int, value any, err error) {
	if err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	if status == 204 {
		w.WriteHeader(204)
		return
	}
	httpx.WriteJSON(w, status, value)
}
func (c *AdminContentController) ListBooks(w http.ResponseWriter, r *http.Request) {
	out, err := c.service.ListBooks(r.Context(), r.URL.Query().Get("q"))
	adminResult(w, r, 200, out, err)
}
func (c *AdminContentController) GetBook(w http.ResponseWriter, r *http.Request) {
	out, err := c.service.GetBook(r.Context(), chi.URLParam(r, "slug"))
	adminResult(w, r, 200, out, err)
}
func (c *AdminContentController) GetChapter(w http.ResponseWriter, r *http.Request) {
	out, err := c.service.GetChapter(r.Context(), chi.URLParam(r, "slug"), chi.URLParam(r, "chapterSlug"))
	adminResult(w, r, 200, out, err)
}
func (c *AdminContentController) CreateBook(w http.ResponseWriter, r *http.Request) {
	var in dto.CreateAdminBook
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.CreateBook(r.Context(), actor(r), in)
	adminResult(w, r, 201, out, err)
}
func (c *AdminContentController) UpdateBook(w http.ResponseWriter, r *http.Request) {
	var in dto.PatchAdminBook
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.UpdateBook(r.Context(), actor(r), chi.URLParam(r, "slug"), in)
	adminResult(w, r, 200, out, err)
}
func (c *AdminContentController) DeleteBook(w http.ResponseWriter, r *http.Request) {
	var in dto.ContentVersion
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	err := c.service.DeleteBook(r.Context(), actor(r), chi.URLParam(r, "slug"), in, r.URL.Query().Get("confirm") == "true")
	adminResult(w, r, 204, nil, err)
}
func (c *AdminContentController) CreateChapter(w http.ResponseWriter, r *http.Request) {
	var in dto.CreateAdminChapter
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.CreateChapter(r.Context(), actor(r), chi.URLParam(r, "slug"), in)
	adminResult(w, r, 201, out, err)
}
func (c *AdminContentController) UpdateChapter(w http.ResponseWriter, r *http.Request) {
	var in dto.PatchAdminChapter
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.UpdateChapter(r.Context(), actor(r), chi.URLParam(r, "slug"), chi.URLParam(r, "chapterSlug"), in)
	adminResult(w, r, 200, out, err)
}
func (c *AdminContentController) DeleteChapter(w http.ResponseWriter, r *http.Request) {
	var in dto.ContentVersion
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	err := c.service.DeleteChapter(r.Context(), actor(r), chi.URLParam(r, "slug"), chi.URLParam(r, "chapterSlug"), in, r.URL.Query().Get("confirm") == "true")
	adminResult(w, r, 204, nil, err)
}
func (c *AdminContentController) ReorderBooks(w http.ResponseWriter, r *http.Request) {
	var in dto.ReorderContent
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.ReorderBooks(r.Context(), actor(r), in)
	adminResult(w, r, 200, out, err)
}
func (c *AdminContentController) ReorderChapters(w http.ResponseWriter, r *http.Request) {
	var in dto.ReorderContent
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	out, err := c.service.ReorderChapters(r.Context(), actor(r), chi.URLParam(r, "slug"), in)
	adminResult(w, r, 200, out, err)
}

func (c *AdminContentController) publication(w http.ResponseWriter, r *http.Request, chapter, publish bool) {
	var in dto.ContentVersion
	if err := httpx.ReadJSON(w, r, &in); err != nil {
		httpx.WriteErr(w, r, err)
		return
	}
	if chapter {
		value, err := c.service.SetChapterPublication(r.Context(), actor(r), chi.URLParam(r, "slug"), chi.URLParam(r, "chapterSlug"), in, publish)
		adminResult(w, r, 200, value, err)
	} else {
		value, err := c.service.SetBookPublication(r.Context(), actor(r), chi.URLParam(r, "slug"), in, publish)
		adminResult(w, r, 200, value, err)
	}
}
func (c *AdminContentController) PublishBook(w http.ResponseWriter, r *http.Request) {
	c.publication(w, r, false, true)
}
func (c *AdminContentController) UnpublishBook(w http.ResponseWriter, r *http.Request) {
	c.publication(w, r, false, false)
}
func (c *AdminContentController) PublishChapter(w http.ResponseWriter, r *http.Request) {
	c.publication(w, r, true, true)
}
func (c *AdminContentController) UnpublishChapter(w http.ResponseWriter, r *http.Request) {
	c.publication(w, r, true, false)
}
