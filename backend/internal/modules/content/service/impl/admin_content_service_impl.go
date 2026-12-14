package impl

import (
	"context"
	"math"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service"
)

type AdminContentServiceImpl struct {
	repo repository.AdminContentRepository
}

var _ service.AdminContentService = (*AdminContentServiceImpl)(nil)

func NewAdminContentService(repo repository.AdminContentRepository) *AdminContentServiceImpl {
	return &AdminContentServiceImpl{repo: repo}
}
func adminBookDTO(b entity.Book) dto.AdminBook {
	return dto.AdminBook{Book: bookDTO(b), ID: b.ID, Position: b.Position, Status: b.Status, UpdatedAt: b.UpdatedAt, PublishedAt: b.PublishedAt, HasUnpublishedChanges: b.PublishedAt == nil || b.HasUnpublishedChanges}
}
func adminChapterDTO(c entity.Chapter) dto.AdminChapter {
	var level *string
	if c.Level != nil {
		value := string(*c.Level)
		level = &value
	}
	return dto.AdminChapter{Chapter: dto.Chapter{AccessLevel: string(c.AccessLevel), Slug: c.Slug, Title: c.Title, Level: level, Tags: c.Tags, BodyMD: c.BodyMD, UpdatedAt: c.UpdatedAt}, ID: c.ID, Position: c.Position, Status: c.Status, PublishedAt: c.PublishedAt, HasUnpublishedChanges: c.PublishedAt == nil || c.HasUnpublishedChanges}
}
func (s *AdminContentServiceImpl) ListBooks(ctx context.Context, search string) ([]dto.AdminBook, error) {
	if utf8.RuneCountInString(search) > 200 {
		return nil, &apperr.ValidationError{Fields: map[string]string{"q": "must be at most 200 characters"}}
	}
	books, err := s.repo.ListBooks(ctx, strings.TrimSpace(search))
	if err != nil {
		return nil, err
	}
	out := make([]dto.AdminBook, 0, len(books))
	for _, b := range books {
		item := adminBookDTO(b.Book)
		item.ChapterCount = b.ChapterCount
		item.WrittenCount = b.WrittenCount
		out = append(out, item)
	}
	return out, nil
}
func (s *AdminContentServiceImpl) GetBook(ctx context.Context, slug string) (dto.AdminBookDetail, error) {
	if !slugPattern.MatchString(slug) {
		return dto.AdminBookDetail{}, apperr.ErrNotFound
	}
	b, err := s.repo.GetBook(ctx, slug)
	if err != nil {
		return dto.AdminBookDetail{}, err
	}
	chapters, err := s.repo.ListChapters(ctx, b.ID)
	if err != nil {
		return dto.AdminBookDetail{}, err
	}
	out := dto.AdminBookDetail{AdminBook: adminBookDTO(b), Chapters: make([]dto.AdminChapterSummary, 0, len(chapters))}
	for _, c := range chapters {
		out.Chapters = append(out.Chapters, dto.AdminChapterSummary{AccessLevel: c.Chapter.AccessLevel, ID: c.Chapter.ID, Slug: c.Chapter.Slug, Title: c.Chapter.Title, Position: c.Chapter.Position, Status: c.Chapter.Status, UpdatedAt: c.Chapter.UpdatedAt, Written: c.Written, PublishedAt: c.Chapter.PublishedAt, HasUnpublishedChanges: c.Chapter.PublishedAt == nil || c.Chapter.HasUnpublishedChanges})
		if c.Written {
			out.WrittenCount++
		}
	}
	out.ChapterCount = int32(len(chapters))
	return out, nil
}
func (s *AdminContentServiceImpl) chapter(ctx context.Context, bookSlug, slug string) (entity.Chapter, error) {
	if !slugPattern.MatchString(bookSlug) || !slugPattern.MatchString(slug) {
		return entity.Chapter{}, apperr.ErrNotFound
	}
	b, err := s.repo.GetBook(ctx, bookSlug)
	if err != nil {
		return entity.Chapter{}, err
	}
	return s.repo.GetChapter(ctx, repository.ChapterLookup{BookID: b.ID, Slug: slug})
}
func (s *AdminContentServiceImpl) GetChapter(ctx context.Context, bookSlug, slug string) (dto.AdminChapter, error) {
	c, err := s.chapter(ctx, bookSlug, slug)
	return adminChapterDTO(c), err
}
func checkVersion(v *apperr.Validation, expected time.Time) {
	if expected.IsZero() {
		v.Add("updatedAt", "is required; reload the current resource")
	}
}
func checkText(v *apperr.Validation, key, value string, max int, required bool) {
	if !utf8.ValidString(value) || strings.ContainsRune(value, 0) || utf8.RuneCountInString(value) > max {
		v.Add(key, "contains invalid text or exceeds the length limit")
	}
	if required && strings.TrimSpace(value) == "" {
		v.Add(key, "is required")
	}
}
func validateBook(b entity.Book) error {
	v := apperr.NewValidation()
	if math.IsNaN(b.PreviewRatio) || math.IsInf(b.PreviewRatio, 0) || b.PreviewRatio < 0 || b.PreviewRatio > 1 {
		v.Add("previewRatio", "must be between 0 and 1")
	}
	if !slugPattern.MatchString(b.Slug) || len(b.Slug) > 120 {
		v.Add("slug", "use lowercase letters, numbers and single hyphens; at most 120 characters")
	}
	checkText(v, "title", b.Title, 120, true)
	if b.Subtitle != nil {
		checkText(v, "subtitle", *b.Subtitle, 300, false)
	}
	if b.Eyebrow != nil {
		checkText(v, "eyebrow", *b.Eyebrow, 100, false)
	}
	if !validStatus(b.Status) {
		v.Add("status", "must be draft or published")
	}
	if !colorPattern.MatchString(b.CoverColor) {
		v.Add("coverColor", "use a six-digit hex colour")
	}
	if !colorPattern.MatchString(b.CoverTextColor) {
		v.Add("coverTextColor", "use a six-digit hex colour")
	}
	if b.SpineWidth < 12 || b.SpineWidth > 80 {
		v.Add("spineWidth", "must be between 12 and 80")
	}
	if b.Height < 240 || b.Height > 400 {
		v.Add("height", "must be between 240 and 400")
	}
	if math.IsNaN(float64(b.Tilt)) || math.IsInf(float64(b.Tilt), 0) || b.Tilt < -8 || b.Tilt > 8 {
		v.Add("tilt", "must be between -8 and 8")
	}
	if b.CoverImageURL != nil {
		u, err := url.Parse(*b.CoverImageURL)
		if err != nil || len(*b.CoverImageURL) > 2048 || u.Host == "" || u.User != nil || (u.Scheme != "https" && u.Scheme != "http") {
			v.Add("coverImageUrl", "use an absolute HTTP(S) image URL or clear it")
		}
	}
	return v.Err()
}
func validateChapter(c entity.Chapter) error {
	v := apperr.NewValidation()
	if c.AccessLevel != enum.AccessPreview && c.AccessLevel != enum.AccessMember && c.AccessLevel != enum.AccessPlan {
		v.Add("accessLevel", "must be preview, member or plan")
	}
	if !slugPattern.MatchString(c.Slug) || len(c.Slug) > 120 {
		v.Add("slug", "use lowercase letters, numbers and single hyphens; at most 120 characters")
	}
	checkText(v, "title", c.Title, 160, true)
	if !validStatus(c.Status) {
		v.Add("status", "must be draft or published")
	}
	if c.Level != nil && *c.Level != enum.LevelBeginner && *c.Level != enum.LevelIntermediate && *c.Level != enum.LevelAdvanced {
		v.Add("level", "must be beginner, intermediate or advanced")
	}
	if len(c.BodyMD) > 500_000 || !utf8.ValidString(c.BodyMD) || strings.ContainsRune(c.BodyMD, 0) {
		v.Add("bodyMd", "must be valid text of at most 500000 UTF-8 bytes")
	}
	if len(c.Tags) > 20 {
		v.Add("tags", "use at most 20 tags")
	}
	seen := map[string]bool{}
	for _, tag := range c.Tags {
		checkText(v, "tags", tag, 40, true)
		if tag != strings.TrimSpace(tag) || seen[tag] {
			v.Add("tags", "use unique tags without surrounding spaces")
		}
		seen[tag] = true
	}
	return v.Err()
}
func applyRequired[T any](v *apperr.Validation, name string, field dto.Field[T], target *T) {
	if field.Present {
		if field.Value == nil {
			v.Add(name, "cannot be null")
		} else {
			*target = *field.Value
		}
	}
}
func (s *AdminContentServiceImpl) CreateBook(ctx context.Context, actor string, in dto.CreateAdminBook) (dto.AdminBookDetail, error) {
	b := entity.Book{PreviewRatio: 1.0 / 3.0, Slug: in.Slug, Title: in.Title, Subtitle: in.Subtitle, Eyebrow: in.Eyebrow, Status: enum.StatusDraft, CoverColor: "#1E293B", CoverTextColor: "#F1F5F9", SpineWidth: 40, Height: 340}
	if in.PreviewRatio != nil {
		b.PreviewRatio = *in.PreviewRatio
	}
	if err := validateBook(b); err != nil {
		return dto.AdminBookDetail{}, err
	}
	saved, err := s.repo.CreateBook(ctx, actor, b)
	if err != nil {
		return dto.AdminBookDetail{}, err
	}
	return dto.AdminBookDetail{AdminBook: adminBookDTO(saved), Chapters: []dto.AdminChapterSummary{}}, nil
}
func (s *AdminContentServiceImpl) UpdateBook(ctx context.Context, actor, slug string, in dto.PatchAdminBook) (dto.AdminBookDetail, error) {
	v := apperr.NewValidation()
	checkVersion(v, in.UpdatedAt)
	if !in.PreviewRatio.Present && !in.Slug.Present && !in.Title.Present && !in.Subtitle.Present && !in.Eyebrow.Present && !in.Status.Present && !in.CoverColor.Present && !in.CoverTextColor.Present && !in.CoverImageURL.Present && !in.SpineWidth.Present && !in.Height.Present && !in.Tilt.Present {
		v.Add("patch", "provide at least one field to change")
	}
	if err := v.Err(); err != nil {
		return dto.AdminBookDetail{}, err
	}
	b, err := s.repo.GetBook(ctx, slug)
	if err != nil {
		return dto.AdminBookDetail{}, err
	}
	if !b.UpdatedAt.Equal(in.UpdatedAt) {
		return dto.AdminBookDetail{}, apperr.ErrConflict
	}
	applyRequired(v, "slug", in.Slug, &b.Slug)
	applyRequired(v, "title", in.Title, &b.Title)
	if in.Status.Present {
		v.Add("status", "save the draft first, then use the explicit publish/unpublish action")
	}
	applyRequired(v, "previewRatio", in.PreviewRatio, &b.PreviewRatio)
	applyRequired(v, "coverColor", in.CoverColor, &b.CoverColor)
	applyRequired(v, "coverTextColor", in.CoverTextColor, &b.CoverTextColor)
	applyRequired(v, "spineWidth", in.SpineWidth, &b.SpineWidth)
	applyRequired(v, "height", in.Height, &b.Height)
	applyRequired(v, "tilt", in.Tilt, &b.Tilt)
	if in.CoverImageURL.Present {
		b.CoverImageURL = in.CoverImageURL.Value
	}
	if in.Subtitle.Present {
		b.Subtitle = in.Subtitle.Value
	}
	if in.Eyebrow.Present {
		b.Eyebrow = in.Eyebrow.Value
	}
	if err := v.Err(); err != nil {
		return dto.AdminBookDetail{}, err
	}
	if err := validateBook(b); err != nil {
		return dto.AdminBookDetail{}, err
	}
	saved, err := s.repo.UpdateBook(ctx, actor, slug, in.UpdatedAt, b)
	if err != nil {
		return dto.AdminBookDetail{}, err
	}
	return s.GetBook(ctx, saved.Slug)
}
func confirmDelete(in dto.ContentVersion, confirm bool) error {
	v := apperr.NewValidation()
	checkVersion(v, in.UpdatedAt)
	if !confirm {
		v.Add("confirm", "explicit ?confirm=true is required")
	}
	return v.Err()
}
func (s *AdminContentServiceImpl) DeleteBook(ctx context.Context, actor, slug string, in dto.ContentVersion, confirm bool) error {
	if err := confirmDelete(in, confirm); err != nil {
		return err
	}
	return s.repo.DeleteBook(ctx, actor, slug, in.UpdatedAt)
}
func (s *AdminContentServiceImpl) CreateChapter(ctx context.Context, actor, bookSlug string, in dto.CreateAdminChapter) (dto.AdminChapter, error) {
	v := apperr.NewValidation()
	checkVersion(v, in.UpdatedAt)
	if err := v.Err(); err != nil {
		return dto.AdminChapter{}, err
	}
	tags := in.Tags
	if tags == nil {
		tags = []string{}
	}
	c := entity.Chapter{AccessLevel: enum.AccessMember, Slug: in.Slug, Title: in.Title, Level: in.Level, Tags: tags, BodyMD: in.BodyMD, Status: enum.StatusDraft}
	if in.AccessLevel != nil {
		c.AccessLevel = *in.AccessLevel
	}
	if err := validateChapter(c); err != nil {
		return dto.AdminChapter{}, err
	}
	saved, err := s.repo.CreateChapter(ctx, actor, bookSlug, in.UpdatedAt, c)
	return adminChapterDTO(saved), err
}
func (s *AdminContentServiceImpl) UpdateChapter(ctx context.Context, actor, bookSlug, slug string, in dto.PatchAdminChapter) (dto.AdminChapter, error) {
	v := apperr.NewValidation()
	checkVersion(v, in.UpdatedAt)
	if !in.AccessLevel.Present && !in.Slug.Present && !in.Title.Present && !in.Level.Present && !in.Tags.Present && !in.BodyMD.Present && !in.Status.Present {
		v.Add("patch", "provide at least one field to change")
	}
	if err := v.Err(); err != nil {
		return dto.AdminChapter{}, err
	}
	c, err := s.chapter(ctx, bookSlug, slug)
	if err != nil {
		return dto.AdminChapter{}, err
	}
	if !c.UpdatedAt.Equal(in.UpdatedAt) {
		return dto.AdminChapter{}, apperr.ErrConflict
	}
	applyRequired(v, "slug", in.Slug, &c.Slug)
	applyRequired(v, "title", in.Title, &c.Title)
	applyRequired(v, "tags", in.Tags, &c.Tags)
	applyRequired(v, "bodyMd", in.BodyMD, &c.BodyMD)
	applyRequired(v, "accessLevel", in.AccessLevel, &c.AccessLevel)
	if in.Status.Present {
		v.Add("status", "save the draft first, then use the explicit publish/unpublish action")
	}
	if in.Level.Present {
		c.Level = in.Level.Value
	}
	if err := v.Err(); err != nil {
		return dto.AdminChapter{}, err
	}
	if err := validateChapter(c); err != nil {
		return dto.AdminChapter{}, err
	}
	saved, err := s.repo.UpdateChapter(ctx, actor, bookSlug, slug, in.UpdatedAt, c)
	if err != nil {
		return dto.AdminChapter{}, err
	}
	return s.GetChapter(ctx, bookSlug, saved.Slug)
}
func (s *AdminContentServiceImpl) DeleteChapter(ctx context.Context, actor, bookSlug, slug string, in dto.ContentVersion, confirm bool) error {
	if err := confirmDelete(in, confirm); err != nil {
		return err
	}
	return s.repo.DeleteChapter(ctx, actor, bookSlug, slug, in.UpdatedAt)
}
func validateOrder(in dto.ReorderContent, parent bool) ([]entity.VersionedSlug, error) {
	v := apperr.NewValidation()
	if parent {
		checkVersion(v, in.UpdatedAt)
	}
	if in.Items == nil {
		v.Add("items", "is required (send the complete ordered list)")
	}
	out := make([]entity.VersionedSlug, 0, len(in.Items))
	seen := map[string]bool{}
	for _, item := range in.Items {
		if !slugPattern.MatchString(item.Slug) || seen[item.Slug] || item.UpdatedAt.IsZero() {
			v.Add("items", "each slug must be unique and include its updatedAt")
		}
		seen[item.Slug] = true
		out = append(out, entity.VersionedSlug{Slug: item.Slug, UpdatedAt: item.UpdatedAt})
	}
	return out, v.Err()
}
func (s *AdminContentServiceImpl) ReorderBooks(ctx context.Context, actor string, in dto.ReorderContent) ([]dto.AdminBook, error) {
	items, err := validateOrder(in, false)
	if err != nil {
		return nil, err
	}
	if err = s.repo.ReorderBooks(ctx, actor, items); err != nil {
		return nil, err
	}
	return s.ListBooks(ctx, "")
}
func (s *AdminContentServiceImpl) ReorderChapters(ctx context.Context, actor, slug string, in dto.ReorderContent) (dto.AdminBookDetail, error) {
	items, err := validateOrder(in, true)
	if err != nil {
		return dto.AdminBookDetail{}, err
	}
	if err = s.repo.ReorderChapters(ctx, actor, slug, in.UpdatedAt, items); err != nil {
		return dto.AdminBookDetail{}, err
	}
	return s.GetBook(ctx, slug)
}

func (s *AdminContentServiceImpl) SetBookPublication(ctx context.Context, actor, slug string, in dto.ContentVersion, publish bool) (dto.AdminBookDetail, error) {
	v := apperr.NewValidation()
	checkVersion(v, in.UpdatedAt)
	if err := v.Err(); err != nil {
		return dto.AdminBookDetail{}, err
	}
	b, err := s.repo.GetBook(ctx, slug)
	if err != nil {
		return dto.AdminBookDetail{}, err
	}
	if publish {
		if err = validateBook(b); err != nil {
			return dto.AdminBookDetail{}, err
		}
	}
	if err = s.repo.SetBookPublication(ctx, actor, slug, in.UpdatedAt, publish); err != nil {
		return dto.AdminBookDetail{}, err
	}
	return s.GetBook(ctx, slug)
}
func (s *AdminContentServiceImpl) SetChapterPublication(ctx context.Context, actor, bookSlug, slug string, in dto.ContentVersion, publish bool) (dto.AdminChapter, error) {
	v := apperr.NewValidation()
	checkVersion(v, in.UpdatedAt)
	if err := v.Err(); err != nil {
		return dto.AdminChapter{}, err
	}
	c, err := s.chapter(ctx, bookSlug, slug)
	if err != nil {
		return dto.AdminChapter{}, err
	}
	if publish {
		if err = validateChapter(c); err != nil {
			return dto.AdminChapter{}, err
		}
	}
	if err = s.repo.SetChapterPublication(ctx, actor, bookSlug, slug, in.UpdatedAt, publish); err != nil {
		return dto.AdminChapter{}, err
	}
	return s.GetChapter(ctx, bookSlug, slug)
}
