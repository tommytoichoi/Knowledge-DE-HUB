package impl

import (
	"context"
	"errors"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service"
)

type ContentServiceImpl struct{ repo repository.ContentRepository }

var _ service.ContentService = (*ContentServiceImpl)(nil)

func NewContentService(repo repository.ContentRepository) *ContentServiceImpl {
	return &ContentServiceImpl{repo: repo}
}
func bookDTO(b entity.Book) dto.Book {
	return dto.Book{PreviewRatio: b.PreviewRatio, Slug: b.Slug, Title: b.Title, Subtitle: b.Subtitle, Eyebrow: b.Eyebrow, CoverColor: b.CoverColor, CoverTextColor: b.CoverTextColor, CoverImageURL: b.CoverImageURL, SpineWidth: b.SpineWidth, Height: b.Height, Tilt: b.Tilt}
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
func (s *ContentServiceImpl) entitlement(ctx context.Context, reader entity.Reader) (entity.ReaderEntitlement, error) {
	if reader.UserID == "" {
		return entity.ReaderEntitlement{}, nil
	}
	value, err := s.repo.ReaderEntitlement(ctx, reader.UserID)
	if errors.Is(err, apperr.ErrNotFound) {
		return value, apperr.ErrForbidden
	}
	return value, err
}
func chapterAccess(level enum.AccessLevel, reader entity.Reader, grant entity.ReaderEntitlement, body, allowed string) dto.ReadingAccess {
	if level == enum.AccessPreview || grant.GrantsPlanContent || (reader.UserID != "" && level == enum.AccessMember) {
		return dto.ReadingAccess{}
	}
	if level == enum.AccessPlan {
		return dto.ReadingAccess{Locked: true, Reason: "upgrade", Plan: "pro"}
	}
	if allowed == body {
		return dto.ReadingAccess{}
	}
	return dto.ReadingAccess{Locked: true, Reason: "sign_in", Preview: allowed != ""}
}
func (s *ContentServiceImpl) GetBook(ctx context.Context, slug string, reader entity.Reader) (dto.BookDetail, error) {
	if !slugPattern.MatchString(slug) {
		return dto.BookDetail{}, apperr.ErrNotFound
	}
	grant, err := s.entitlement(ctx, reader)
	if err != nil {
		return dto.BookDetail{}, err
	}
	b, err := s.repo.GetPublishedBookBySlug(ctx, slug)
	if err != nil {
		return dto.BookDetail{}, err
	}
	out := dto.BookDetail{Book: bookDTO(b), Chapters: []dto.ChapterSummary{}}
	if reader.UserID == "" {
		chapters, err := s.repo.ListPublishedChapters(ctx, b.ID)
		if err != nil {
			return dto.BookDetail{}, err
		}
		allowed := guestBodies(chapters, b.PreviewRatio)
		for _, c := range chapters {
			written := len(c.BodyMD) > 0
			out.Chapters = append(out.Chapters, dto.ChapterSummary{Slug: c.Slug, Title: c.Title, Written: written, AccessLevel: string(c.AccessLevel), Access: chapterAccess(c.AccessLevel, reader, grant, c.BodyMD, allowed[c.Slug])})
			if written {
				out.WrittenCount++
			}
		}
	} else {
		chapters, err := s.repo.ListPublishedChapterSummaries(ctx, b.ID)
		if err != nil {
			return dto.BookDetail{}, err
		}
		for _, c := range chapters {
			out.Chapters = append(out.Chapters, dto.ChapterSummary{Slug: c.Slug, Title: c.Title, Written: c.Written, AccessLevel: string(c.AccessLevel), Access: chapterAccess(c.AccessLevel, reader, grant, "", "")})
			if c.Written {
				out.WrittenCount++
			}
		}
	}
	out.ChapterCount = int32(len(out.Chapters))
	return out, nil
}
func (s *ContentServiceImpl) GetChapter(ctx context.Context, slug, chapterSlug string, reader entity.Reader) (dto.Chapter, error) {
	if !slugPattern.MatchString(slug) || !slugPattern.MatchString(chapterSlug) {
		return dto.Chapter{}, apperr.ErrNotFound
	}
	grant, err := s.entitlement(ctx, reader)
	if err != nil {
		return dto.Chapter{}, err
	}
	b, err := s.repo.GetPublishedBookBySlug(ctx, slug)
	if err != nil {
		return dto.Chapter{}, err
	}
	c, err := s.repo.GetPublishedChapterBySlug(ctx, repository.ChapterLookup{BookID: b.ID, Slug: chapterSlug})
	if err != nil {
		return dto.Chapter{}, err
	}
	allowed := c.BodyMD
	if reader.UserID == "" && c.AccessLevel != enum.AccessPreview {
		chapters, err := s.repo.ListPublishedChapters(ctx, b.ID)
		if err != nil {
			return dto.Chapter{}, err
		}
		allowed = guestBodies(chapters, b.PreviewRatio)[c.Slug]
	}
	access := chapterAccess(c.AccessLevel, reader, grant, c.BodyMD, allowed)
	if access.Locked && !access.Preview {
		allowed = ""
	}
	if access.Locked && access.Reason == "upgrade" {
		allowed = ""
	}
	var level *string
	if c.Level != nil {
		v := string(*c.Level)
		level = &v
	}
	return dto.Chapter{Slug: c.Slug, Title: c.Title, Level: level, Tags: c.Tags, BodyMD: allowed, UpdatedAt: c.UpdatedAt, AccessLevel: string(c.AccessLevel), Access: access}, nil
}
