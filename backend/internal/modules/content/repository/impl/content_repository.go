// Package impl provides persistence for books and chapters using sqlc and pgx.
// Published methods filter both book and chapter status; future read services
// must also enforce access tiers (ACC-02).
package impl

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

type ContentRepositoryImpl struct{ queries *dbgen.Queries }

var _ repository.ContentRepository = (*ContentRepositoryImpl)(nil)

// New accepts a pool or the transaction supplied by postgres.WithTx.
func New(conn dbgen.DBTX) *ContentRepositoryImpl {
	return &ContentRepositoryImpl{queries: dbgen.New(conn)}
}

func (r *ContentRepositoryImpl) CreateBook(ctx context.Context, params repository.CreateBookParams) (entity.Book, error) {
	row, err := r.queries.CreateBook(ctx, dbgen.CreateBookParams{
		Slug: params.Slug, Title: params.Title, Position: params.Position, Status: string(params.Status),
	})
	return bookEntity(dbgen.Book(row)), postgres.WrapError("create book", err)
}

func (r *ContentRepositoryImpl) GetBookBySlug(ctx context.Context, slug string) (entity.Book, error) {
	row, err := r.queries.GetBookBySlug(ctx, slug)
	return bookEntity(dbgen.Book(row)), postgres.WrapError("get book by slug", err)
}

func (r *ContentRepositoryImpl) ListPublishedBooks(ctx context.Context) ([]entity.Book, error) {
	rows, err := r.queries.ListPublishedBooks(ctx)
	if err != nil {
		return nil, postgres.WrapError("list published books", err)
	}
	books := make([]entity.Book, 0, len(rows))
	for _, row := range rows {
		books = append(books, bookEntity(dbgen.Book(row)))
	}
	return books, nil
}

func (r *ContentRepositoryImpl) GetPublishedBookBySlug(ctx context.Context, slug string) (entity.Book, error) {
	row, err := r.queries.GetPublishedBookBySlug(ctx, slug)
	return bookEntity(dbgen.Book(row)), postgres.WrapError("get published book by slug", err)
}

func (r *ContentRepositoryImpl) CreateChapter(ctx context.Context, params repository.CreateChapterParams) (entity.Chapter, error) {
	id, err := postgres.UUID(params.BookID)
	if err != nil {
		return entity.Chapter{}, postgres.WrapError("parse book id", err)
	}
	var level *string
	if params.Level != nil {
		value := string(*params.Level)
		level = &value
	}
	row, err := r.queries.CreateChapter(ctx, dbgen.CreateChapterParams{
		BookID: id, Slug: params.Slug, Title: params.Title, Level: level, Tags: params.Tags,
		BodyMd: params.BodyMD, Position: params.Position, Status: string(params.Status),
	})
	return chapterEntity(dbgen.Chapter(row)), postgres.WrapError("create chapter", err)
}

func (r *ContentRepositoryImpl) GetChapterBySlug(ctx context.Context, params repository.ChapterLookup) (entity.Chapter, error) {
	id, err := postgres.UUID(params.BookID)
	if err != nil {
		return entity.Chapter{}, postgres.WrapError("parse book id", err)
	}
	row, err := r.queries.GetChapterBySlug(ctx, dbgen.GetChapterBySlugParams{BookID: id, Slug: params.Slug})
	return chapterEntity(dbgen.Chapter(row)), postgres.WrapError("get chapter by slug", err)
}

func (r *ContentRepositoryImpl) ListPublishedChapters(ctx context.Context, bookID string) ([]entity.Chapter, error) {
	id, err := postgres.UUID(bookID)
	if err != nil {
		return nil, postgres.WrapError("parse book id", err)
	}
	rows, err := r.queries.ListPublishedChapters(ctx, id)
	if err != nil {
		return nil, postgres.WrapError("list published chapters", err)
	}
	chapters := make([]entity.Chapter, 0, len(rows))
	for _, row := range rows {
		chapters = append(chapters, chapterEntity(dbgen.Chapter(row)))
	}
	return chapters, nil
}

func (r *ContentRepositoryImpl) GetPublishedChapterBySlug(ctx context.Context, params repository.ChapterLookup) (entity.Chapter, error) {
	id, err := postgres.UUID(params.BookID)
	if err != nil {
		return entity.Chapter{}, postgres.WrapError("parse book id", err)
	}
	row, err := r.queries.GetPublishedChapterBySlug(ctx, dbgen.GetPublishedChapterBySlugParams{BookID: id, Slug: params.Slug})
	return chapterEntity(dbgen.Chapter(row)), postgres.WrapError("get published chapter by slug", err)
}
