package impl

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service"
)

type ContentServiceImpl struct{ repo repository.ContentRepository }

var _ service.ContentService = (*ContentServiceImpl)(nil)

func NewContentService(repo repository.ContentRepository) *ContentServiceImpl {
	return &ContentServiceImpl{repo: repo}
}
func bookDTO(b entity.Book) dto.Book {
	return dto.Book{Slug: b.Slug, Title: b.Title, Subtitle: b.Subtitle, Eyebrow: b.Eyebrow, CoverColor: b.CoverColor, CoverTextColor: b.CoverTextColor, CoverImageURL: b.CoverImageURL, SpineWidth: b.SpineWidth, Height: b.Height, Tilt: b.Tilt}
}
func (s *ContentServiceImpl) ListBooks(ctx context.Context) ([]dto.Book, error) {
	rows, err := s.repo.ListPublishedBookSummaries(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]dto.Book, 0, len(rows))
	for _, b := range rows {
		value := bookDTO(b.Book)
		value.ChapterCount = b.ChapterCount
		value.WrittenCount = b.WrittenCount
		out = append(out, value)
	}
	return out, nil
}
func (s *ContentServiceImpl) GetBook(ctx context.Context, slug string) (dto.BookDetail, error) {
	if !slugPattern.MatchString(slug) {
		return dto.BookDetail{}, apperr.ErrNotFound
	}
	b, err := s.repo.GetPublishedBookBySlug(ctx, slug)
	if err != nil {
		return dto.BookDetail{}, err
	}
	chapters, err := s.repo.ListPublishedChapterSummaries(ctx, b.ID)
	if err != nil {
		return dto.BookDetail{}, err
	}
	out := dto.BookDetail{Book: bookDTO(b), Chapters: make([]dto.ChapterSummary, 0, len(chapters))}
	for _, c := range chapters {
		out.Chapters = append(out.Chapters, dto.ChapterSummary{Slug: c.Slug, Title: c.Title, Written: c.Written})
		if c.Written {
			out.WrittenCount++
		}
	}
	out.ChapterCount = int32(len(chapters))
	return out, nil
}
func (s *ContentServiceImpl) GetChapter(ctx context.Context, slug, chapterSlug string) (dto.Chapter, error) {
	if !slugPattern.MatchString(slug) || !slugPattern.MatchString(chapterSlug) {
		return dto.Chapter{}, apperr.ErrNotFound
	}
	b, err := s.repo.GetPublishedBookBySlug(ctx, slug)
	if err != nil {
		return dto.Chapter{}, err
	}
	c, err := s.repo.GetPublishedChapterBySlug(ctx, repository.ChapterLookup{BookID: b.ID, Slug: chapterSlug})
	if err != nil {
		return dto.Chapter{}, err
	}
	var level *string
	if c.Level != nil {
		value := string(*c.Level)
		level = &value
	}
	return dto.Chapter{Slug: c.Slug, Title: c.Title, Level: level, Tags: c.Tags, BodyMD: c.BodyMD, UpdatedAt: c.UpdatedAt}, nil
}
