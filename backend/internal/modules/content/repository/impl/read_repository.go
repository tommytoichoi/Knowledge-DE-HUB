package impl

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

func (r *ContentRepositoryImpl) ListPublishedBookSummaries(ctx context.Context) ([]entity.BookSummary, error) {
	rows, err := r.queries.ListPublishedBookSummaries(ctx)
	if err != nil {
		return nil, postgres.WrapError("list books", err)
	}
	out := make([]entity.BookSummary, 0, len(rows))
	for _, b := range rows {
		out = append(out, entity.BookSummary{Book: entity.Book{PreviewRatio: b.PreviewRatio, ID: postgres.UUIDString(b.ID), Slug: b.Slug, Title: b.Title, Subtitle: b.Subtitle, Eyebrow: b.Eyebrow, CoverColor: b.CoverColor, CoverTextColor: b.CoverTextColor, CoverImageURL: b.CoverImageUrl, SpineWidth: b.SpineWidth, Height: b.Height, Tilt: b.Tilt, Position: b.Position, Status: enum.PublicationStatus(b.Status), CreatedAt: b.CreatedAt.Time, UpdatedAt: b.UpdatedAt.Time}, ChapterCount: b.ChapterCount, WrittenCount: b.WrittenCount})
	}
	return out, nil
}
func (r *ContentRepositoryImpl) ListPublishedChapterSummaries(ctx context.Context, bookID string) ([]entity.ChapterSummary, error) {
	id, err := postgres.UUID(bookID)
	if err != nil {
		return nil, err
	}
	rows, err := r.queries.ListPublishedChapterSummaries(ctx, id)
	if err != nil {
		return nil, postgres.WrapError("list chapters", err)
	}
	out := make([]entity.ChapterSummary, 0, len(rows))
	for _, c := range rows {
		out = append(out, entity.ChapterSummary{AccessLevel: enum.AccessLevel(c.AccessLevel), Slug: c.Slug, Title: c.Title, Written: c.Written})
	}
	return out, nil
}

func (r *ContentRepositoryImpl) ReaderEntitlement(ctx context.Context, userID string) (entity.ReaderEntitlement, error) {
	id, err := postgres.UUID(userID)
	if err != nil {
		return entity.ReaderEntitlement{}, err
	}
	row, err := r.queries.ReaderEntitlement(ctx, id)
	return entity.ReaderEntitlement{GrantsPlanContent: row.GrantsPlanContent}, postgres.WrapError("load reader entitlement", err)
}
