package impl

import (
	"context"
	"regexp"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
)

var revisionIDPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func revisionSummary(r entity.ChapterRevision) dto.ChapterRevisionSummary {
	return dto.ChapterRevisionSummary{ID: r.ID, Title: r.Title, AuthorName: r.AuthorName, Kind: r.Kind, CreatedAt: r.CreatedAt}
}
func (s *AdminContentServiceImpl) ListChapterRevisions(ctx context.Context, book, chapter string, offset int) (dto.ChapterRevisionPage, error) {
	if offset < 0 || offset > 10_000_000 {
		return dto.ChapterRevisionPage{}, &apperr.ValidationError{Fields: map[string]string{"offset": "must be between 0 and 10000000"}}
	}
	if _, err := s.chapter(ctx, book, chapter); err != nil {
		return dto.ChapterRevisionPage{}, err
	}
	const size = 20
	rows, err := s.repo.ListChapterRevisions(ctx, book, chapter, offset, size+1)
	if err != nil {
		return dto.ChapterRevisionPage{}, err
	}
	out := dto.ChapterRevisionPage{Items: make([]dto.ChapterRevisionSummary, 0, len(rows))}
	if len(rows) > size {
		next := offset + size
		out.NextOffset = &next
		rows = rows[:size]
	}
	for _, row := range rows {
		out.Items = append(out.Items, revisionSummary(row))
	}
	return out, nil
}
func (s *AdminContentServiceImpl) GetChapterRevision(ctx context.Context, book, chapter, revision string) (dto.ChapterRevision, error) {
	if !slugPattern.MatchString(book) || !slugPattern.MatchString(chapter) || !revisionIDPattern.MatchString(revision) {
		return dto.ChapterRevision{}, apperr.ErrNotFound
	}
	row, err := s.repo.GetChapterRevision(ctx, book, chapter, revision)
	if err != nil {
		return dto.ChapterRevision{}, err
	}
	return dto.ChapterRevision{AccessLevel: row.AccessLevel, ChapterRevisionSummary: revisionSummary(row), Level: row.Level, Tags: row.Tags, BodyMD: row.BodyMD}, nil
}
func (s *AdminContentServiceImpl) RestoreChapterRevision(ctx context.Context, actor, book, chapter, revision string, in dto.ContentVersion) (dto.AdminChapter, error) {
	v := apperr.NewValidation()
	checkVersion(v, in.UpdatedAt)
	if err := v.Err(); err != nil {
		return dto.AdminChapter{}, err
	}
	if !slugPattern.MatchString(book) || !slugPattern.MatchString(chapter) || !revisionIDPattern.MatchString(revision) {
		return dto.AdminChapter{}, apperr.ErrNotFound
	}
	if err := s.repo.RestoreChapterRevision(ctx, actor, book, chapter, revision, in.UpdatedAt); err != nil {
		return dto.AdminChapter{}, err
	}
	return s.GetChapter(ctx, book, chapter)
}
