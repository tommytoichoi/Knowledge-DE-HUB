package impl

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

type adminConnection interface {
	postgres.Beginner
	dbgen.DBTX
}
type AdminContentRepositoryImpl struct {
	pool    postgres.Beginner
	queries *dbgen.Queries
}

var _ repository.AdminContentRepository = (*AdminContentRepositoryImpl)(nil)

func NewAdminContentRepository(conn adminConnection) *AdminContentRepositoryImpl {
	return &AdminContentRepositoryImpl{pool: conn, queries: dbgen.New(conn)}
}

func (r *AdminContentRepositoryImpl) ListBooks(ctx context.Context, search string) ([]entity.BookSummary, error) {
	rows, err := r.queries.ListAdminBookSummaries(ctx, search)
	if err != nil {
		return nil, postgres.WrapError("list admin books", err)
	}
	result := make([]entity.BookSummary, 0, len(rows))
	for _, row := range rows {
		b := bookEntity(row.Book)
		b.PublishedAt = postgres.OptionalTime(row.PublishedAt)
		b.HasUnpublishedChanges = publicationChanged(row.HasUnpublishedChanges)
		result = append(result, entity.BookSummary{Book: b, ChapterCount: row.ChapterCount, WrittenCount: row.WrittenCount})
	}
	return result, nil
}
func (r *AdminContentRepositoryImpl) GetBook(ctx context.Context, slug string) (entity.Book, error) {
	row, err := r.queries.GetAdminBook(ctx, slug)
	b := bookEntity(row.Book)
	b.PublishedAt = postgres.OptionalTime(row.PublishedAt)
	b.HasUnpublishedChanges = publicationChanged(row.HasUnpublishedChanges)
	return b, postgres.WrapError("get admin book", err)
}
func (r *AdminContentRepositoryImpl) GetChapter(ctx context.Context, lookup repository.ChapterLookup) (entity.Chapter, error) {
	id, err := postgres.UUID(lookup.BookID)
	if err != nil {
		return entity.Chapter{}, err
	}
	row, err := r.queries.GetAdminChapter(ctx, dbgen.GetAdminChapterParams{BookID: id, Slug: lookup.Slug})
	c := chapterEntity(row.Chapter)
	c.PublishedAt = postgres.OptionalTime(row.PublishedAt)
	c.HasUnpublishedChanges = publicationChanged(row.HasUnpublishedChanges)
	return c, postgres.WrapError("get admin chapter", err)
}
func (r *AdminContentRepositoryImpl) ListChapters(ctx context.Context, bookID string) ([]entity.AdminChapterSummary, error) {
	id, err := postgres.UUID(bookID)
	if err != nil {
		return nil, err
	}
	rows, err := r.queries.ListAdminChapterSummaries(ctx, id)
	if err != nil {
		return nil, postgres.WrapError("list admin chapters", err)
	}
	result := make([]entity.AdminChapterSummary, 0, len(rows))
	for _, c := range rows {
		result = append(result, entity.AdminChapterSummary{Chapter: entity.Chapter{AccessLevel: enum.AccessLevel(c.AccessLevel), ID: postgres.UUIDString(c.ID), BookID: bookID, Slug: c.Slug, Title: c.Title, Position: c.Position, Status: enum.PublicationStatus(c.Status), UpdatedAt: c.UpdatedAt.Time, PublishedAt: postgres.OptionalTime(c.PublishedAt), HasUnpublishedChanges: publicationChanged(c.HasUnpublishedChanges)}, Written: c.Written})
	}
	return result, nil
}

// The same advisory lock as ingest serializes catalog mutations, including empty
// lists (where SELECT FOR UPDATE cannot lock a row). Normal reader queries stay free.
func (r *AdminContentRepositoryImpl) write(ctx context.Context, actor string, fn func(*dbgen.Queries, pgtype.UUID) error) error {
	return postgres.WithTx(ctx, r.pool, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		if err := q.LockContentImport(ctx); err != nil {
			return err
		}
		id, err := postgres.UUID(actor)
		if err != nil {
			return apperr.ErrUnauthorized
		}
		if _, err = q.CheckContentAdmin(ctx, id); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return apperr.ErrForbidden
			}
			return err
		}
		if err = q.SetContentActor(ctx, actor); err != nil {
			return err
		}
		return postgres.WrapError("admin content mutation", fn(q, id))
	})
}
func contentAudit(ctx context.Context, q *dbgen.Queries, actor pgtype.UUID, action, kind, id string, details any) error {
	data, err := json.Marshal(details)
	if err != nil {
		return err
	}
	return q.WriteContentAudit(ctx, dbgen.WriteContentAuditParams{ActorID: actor, Action: action, Entity: kind, EntityID: &id, Details: data})
}
func versionMatches(stored pgtype.Timestamptz, expected time.Time) error {
	if expected.IsZero() || !stored.Time.Equal(expected) {
		return apperr.ErrConflict
	}
	return nil
}
func lockBook(ctx context.Context, q *dbgen.Queries, slug string) (dbgen.Book, error) {
	return q.GetAdminBookForUpdate(ctx, slug)
}
func lockChapter(ctx context.Context, q *dbgen.Queries, b dbgen.Book, slug string) (dbgen.Chapter, error) {
	return q.GetAdminChapterForUpdate(ctx, dbgen.GetAdminChapterForUpdateParams{BookID: b.ID, Slug: slug})
}
func levelValue(level *enum.Level) *string {
	if level == nil {
		return nil
	}
	s := string(*level)
	return &s
}

func (r *AdminContentRepositoryImpl) CreateBook(ctx context.Context, actor string, b entity.Book) (result entity.Book, err error) {
	err = r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		row, err := q.CreateAdminBook(ctx, dbgen.CreateAdminBookParams{Slug: b.Slug, Title: b.Title, Subtitle: b.Subtitle, Eyebrow: b.Eyebrow, PreviewRatio: b.PreviewRatio})
		if err != nil {
			return err
		}
		result = bookEntity(row)
		return contentAudit(ctx, q, a, "book.create", "book", result.ID, map[string]any{"slug": result.Slug})
	})
	return
}
func (r *AdminContentRepositoryImpl) UpdateBook(ctx context.Context, actor, slug string, expected time.Time, b entity.Book) (result entity.Book, err error) {
	err = r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		old, err := lockBook(ctx, q, slug)
		if err != nil {
			return err
		}
		if err = versionMatches(old.UpdatedAt, expected); err != nil {
			return err
		}
		row, err := q.UpdateAdminBook(ctx, dbgen.UpdateAdminBookParams{ID: old.ID, Slug: b.Slug, Title: b.Title, Subtitle: b.Subtitle, Eyebrow: b.Eyebrow, CoverColor: b.CoverColor, CoverTextColor: b.CoverTextColor, CoverImageUrl: b.CoverImageURL, SpineWidth: b.SpineWidth, Height: b.Height, Tilt: b.Tilt, PreviewRatio: b.PreviewRatio})
		if err != nil {
			return err
		}
		result = bookEntity(row)
		return contentAudit(ctx, q, a, "book.update", "book", result.ID, map[string]any{"slug": result.Slug, "previousSlug": slug, "fromStatus": old.Status, "toStatus": result.Status})
	})
	return
}
func (r *AdminContentRepositoryImpl) DeleteBook(ctx context.Context, actor, slug string, expected time.Time) error {
	return r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		b, err := lockBook(ctx, q, slug)
		if err != nil {
			return err
		}
		if err = versionMatches(b.UpdatedAt, expected); err != nil {
			return err
		}
		children, err := q.ListAdminChapterSummaries(ctx, b.ID)
		if err != nil {
			return err
		}
		if err = q.DeleteAdminBook(ctx, b.ID); err != nil {
			return err
		}
		return contentAudit(ctx, q, a, "book.delete", "book", postgres.UUIDString(b.ID), map[string]any{"slug": slug, "deletedChapters": len(children)})
	})
}
func (r *AdminContentRepositoryImpl) CreateChapter(ctx context.Context, actor, bookSlug string, expected time.Time, c entity.Chapter) (result entity.Chapter, err error) {
	err = r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		b, err := lockBook(ctx, q, bookSlug)
		if err != nil {
			return err
		}
		if err = versionMatches(b.UpdatedAt, expected); err != nil {
			return err
		}
		row, err := q.CreateAdminChapter(ctx, dbgen.CreateAdminChapterParams{BookID: b.ID, Slug: c.Slug, Title: c.Title, Level: levelValue(c.Level), Tags: c.Tags, BodyMd: c.BodyMD, AccessLevel: string(c.AccessLevel)})
		if err != nil {
			return err
		}
		result = chapterEntity(row)
		if _, err = q.TouchAdminBook(ctx, b.ID); err != nil {
			return err
		}
		return contentAudit(ctx, q, a, "chapter.create", "chapter", result.ID, map[string]any{"slug": c.Slug, "bookId": result.BookID})
	})
	return
}
func (r *AdminContentRepositoryImpl) UpdateChapter(ctx context.Context, actor, bookSlug, slug string, expected time.Time, c entity.Chapter) (result entity.Chapter, err error) {
	err = r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		b, err := lockBook(ctx, q, bookSlug)
		if err != nil {
			return err
		}
		old, err := lockChapter(ctx, q, b, slug)
		if err != nil {
			return err
		}
		if err = versionMatches(old.UpdatedAt, expected); err != nil {
			return err
		}
		row, err := q.UpdateAdminChapter(ctx, dbgen.UpdateAdminChapterParams{ID: old.ID, BookID: b.ID, Slug: c.Slug, Title: c.Title, Level: levelValue(c.Level), Tags: c.Tags, BodyMd: c.BodyMD, AccessLevel: string(c.AccessLevel)})
		if err != nil {
			return err
		}
		result = chapterEntity(row)
		if _, err = q.TouchAdminBook(ctx, b.ID); err != nil {
			return err
		}
		return contentAudit(ctx, q, a, "chapter.update", "chapter", result.ID, map[string]any{"slug": c.Slug, "previousSlug": slug, "bookId": result.BookID, "fromStatus": old.Status, "toStatus": c.Status})
	})
	return
}
func (r *AdminContentRepositoryImpl) DeleteChapter(ctx context.Context, actor, bookSlug, slug string, expected time.Time) error {
	return r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		b, err := lockBook(ctx, q, bookSlug)
		if err != nil {
			return err
		}
		c, err := lockChapter(ctx, q, b, slug)
		if err != nil {
			return err
		}
		if err = versionMatches(c.UpdatedAt, expected); err != nil {
			return err
		}
		if err = q.DeleteAdminChapter(ctx, dbgen.DeleteAdminChapterParams{ID: c.ID, BookID: b.ID}); err != nil {
			return err
		}
		if _, err = q.TouchAdminBook(ctx, b.ID); err != nil {
			return err
		}
		return contentAudit(ctx, q, a, "chapter.delete", "chapter", postgres.UUIDString(c.ID), map[string]any{"slug": slug, "bookId": postgres.UUIDString(b.ID)})
	})
}
func (r *AdminContentRepositoryImpl) ReorderBooks(ctx context.Context, actor string, items []entity.VersionedSlug) error {
	return r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		rows, err := q.ListAdminBooksForUpdate(ctx)
		if err != nil {
			return err
		}
		if len(rows) != len(items) {
			return apperr.ErrConflict
		}
		existing := map[string]dbgen.Book{}
		for _, row := range rows {
			existing[row.Slug] = row
		}
		changed := false
		for i, item := range items {
			row, ok := existing[item.Slug]
			if !ok {
				return apperr.ErrConflict
			}
			if err = versionMatches(row.UpdatedAt, item.UpdatedAt); err != nil {
				return err
			}
			if row.Position != int32(i) {
				changed = true
			}
			if err = q.ReorderAdminBook(ctx, dbgen.ReorderAdminBookParams{ID: row.ID, Position: int32(i)}); err != nil {
				return err
			}
			delete(existing, item.Slug)
		}
		if changed {
			return contentAudit(ctx, q, a, "book.reorder", "book", "catalog", items)
		}
		return nil
	})
}
func (r *AdminContentRepositoryImpl) ReorderChapters(ctx context.Context, actor, bookSlug string, expected time.Time, items []entity.VersionedSlug) error {
	return r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		b, err := lockBook(ctx, q, bookSlug)
		if err != nil {
			return err
		}
		if err = versionMatches(b.UpdatedAt, expected); err != nil {
			return err
		}
		rows, err := q.ListAdminChaptersForUpdate(ctx, b.ID)
		if err != nil {
			return err
		}
		if len(rows) != len(items) {
			return apperr.ErrConflict
		}
		existing := map[string]dbgen.Chapter{}
		for _, row := range rows {
			existing[row.Slug] = row
		}
		changed := false
		for i, item := range items {
			row, ok := existing[item.Slug]
			if !ok {
				return apperr.ErrConflict
			}
			if err = versionMatches(row.UpdatedAt, item.UpdatedAt); err != nil {
				return err
			}
			if row.Position != int32(i) {
				changed = true
			}
			if err = q.ReorderAdminChapter(ctx, dbgen.ReorderAdminChapterParams{ID: row.ID, BookID: b.ID, Position: int32(i)}); err != nil {
				return err
			}
			delete(existing, item.Slug)
		}
		if changed {
			if _, err = q.TouchAdminBook(ctx, b.ID); err != nil {
				return err
			}
			return contentAudit(ctx, q, a, "chapter.reorder", "book", postgres.UUIDString(b.ID), items)
		}
		return nil
	})
}

func publicationChanged(value *bool) bool { return value == nil || *value }
func (r *AdminContentRepositoryImpl) SetBookPublication(ctx context.Context, actor, slug string, expected time.Time, publish bool) error {
	return r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		b, err := lockBook(ctx, q, slug)
		if err != nil {
			return err
		}
		if err = versionMatches(b.UpdatedAt, expected); err != nil {
			return err
		}
		status, action := "draft", "book.unpublish"
		if publish {
			status = "published"
			action = "book.publish"
		}
		if _, err = q.SetBookPublicationStatus(ctx, dbgen.SetBookPublicationStatusParams{ID: b.ID, Status: status}); err != nil {
			return err
		}
		if publish {
			if err = q.PublishBookSnapshot(ctx, b.ID); err != nil {
				return err
			}
		}
		return contentAudit(ctx, q, a, action, "book", postgres.UUIDString(b.ID), map[string]any{"slug": slug})
	})
}
func (r *AdminContentRepositoryImpl) SetChapterPublication(ctx context.Context, actor, bookSlug, slug string, expected time.Time, publish bool) error {
	return r.write(ctx, actor, func(q *dbgen.Queries, a pgtype.UUID) error {
		b, err := lockBook(ctx, q, bookSlug)
		if err != nil {
			return err
		}
		c, err := lockChapter(ctx, q, b, slug)
		if err != nil {
			return err
		}
		if err = versionMatches(c.UpdatedAt, expected); err != nil {
			return err
		}
		status, action := "draft", "chapter.unpublish"
		if publish {
			status = "published"
			action = "chapter.publish"
		}
		if _, err = q.SetChapterPublicationStatus(ctx, dbgen.SetChapterPublicationStatusParams{ID: c.ID, BookID: b.ID, Status: status}); err != nil {
			return err
		}
		if publish {
			if err = q.PublishChapterSnapshot(ctx, c.ID); err != nil {
				return err
			}
		}
		if _, err = q.TouchAdminBook(ctx, b.ID); err != nil {
			return err
		}
		return contentAudit(ctx, q, a, action, "chapter", postgres.UUIDString(c.ID), map[string]any{"slug": slug, "bookId": postgres.UUIDString(b.ID)})
	})
}
