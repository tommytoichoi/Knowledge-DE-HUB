package impl

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

func (r *AdminContentRepositoryImpl) ListChapterRevisions(ctx context.Context, book, chapter string, offset, size int) ([]entity.ChapterRevision, error) {
	rows, err := r.queries.ListChapterRevisions(ctx, dbgen.ListChapterRevisionsParams{BookSlug: book, ChapterSlug: chapter, PageOffset: int32(offset), PageSize: int32(size)})
	if err != nil {
		return nil, postgres.WrapError("list chapter revisions", err)
	}
	out := make([]entity.ChapterRevision, 0, len(rows))
	for _, row := range rows {
		out = append(out, entity.ChapterRevision{ID: postgres.UUIDString(row.ID), Title: row.Title, AuthorName: row.AuthorName, Kind: row.Kind, CreatedAt: row.CreatedAt.Time})
	}
	return out, nil
}
func revisionLookup(book, chapter, revision string) (dbgen.GetChapterRevisionParams, error) {
	id, err := postgres.UUID(revision)
	return dbgen.GetChapterRevisionParams{BookSlug: book, ChapterSlug: chapter, RevisionID: id}, err
}
func (r *AdminContentRepositoryImpl) GetChapterRevision(ctx context.Context, book, chapter, revision string) (entity.ChapterRevision, error) {
	lookup, err := revisionLookup(book, chapter, revision)
	if err != nil {
		return entity.ChapterRevision{}, err
	}
	row, err := r.queries.GetChapterRevision(ctx, lookup)
	return entity.ChapterRevision{ID: postgres.UUIDString(row.ID), AccessLevel: row.AccessLevel, Title: row.Title, Level: row.Level, Tags: row.Tags, BodyMD: row.BodyMd, AuthorName: row.AuthorName, Kind: row.Kind, CreatedAt: row.CreatedAt.Time}, postgres.WrapError("get chapter revision", err)
}
func (r *AdminContentRepositoryImpl) RestoreChapterRevision(ctx context.Context, actor, book, chapter, revision string, expected time.Time) error {
	return r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		b, err := lockBook(ctx, q, book)
		if err != nil {
			return err
		}
		c, err := lockChapter(ctx, q, b, chapter)
		if err != nil {
			return err
		}
		if err = versionMatches(c.UpdatedAt, expected); err != nil {
			return err
		}
		lookup, err := revisionLookup(book, chapter, revision)
		if err != nil {
			return err
		}
		old, err := q.GetChapterRevision(ctx, lookup)
		if err != nil {
			return err
		}
		// Identity, URL, order and visibility are not restored. Publications stay untouched.
		if _, err = q.UpdateAdminChapter(ctx, dbgen.UpdateAdminChapterParams{ID: c.ID, BookID: b.ID, Slug: c.Slug, Title: old.Title, Level: old.Level, Tags: old.Tags, BodyMd: old.BodyMd, AccessLevel: old.AccessLevel}); err != nil {
			return err
		}
		if err = q.RecordRestoredRevision(ctx, dbgen.RecordRestoredRevisionParams{ActorID: a, ChapterID: c.ID}); err != nil {
			return err
		}
		if _, err = q.TouchAdminBook(ctx, b.ID); err != nil {
			return err
		}
		return contentAudit(ctx, q, a, "chapter.restore", "chapter", postgres.UUIDString(c.ID), map[string]any{"revisionId": revision, "bookId": postgres.UUIDString(b.ID)})
	})
}
