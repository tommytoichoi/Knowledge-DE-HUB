// Package impl stores reading progress, bookmarks, reading settings, annotations and reading events using sqlc and pgx.
package impl

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

type ReadingRepositoryImpl struct{ queries *dbgen.Queries }

// Compile-time check that the struct implements the interface.
var _ repository.ReadingRepository = (*ReadingRepositoryImpl)(nil)

// New accepts a pool or the transaction supplied by postgres.WithTx.
func New(conn dbgen.DBTX) *ReadingRepositoryImpl {
	return &ReadingRepositoryImpl{queries: dbgen.New(conn)}
}

func (r *ReadingRepositoryImpl) ListProgress(ctx context.Context, userID string) ([]entity.Progress, error) {
	id, err := postgres.UUID(userID)
	if err != nil {
		return nil, postgres.WrapError("parse user id", err)
	}
	rows, err := r.queries.ListReadingProgress(ctx, id)
	if err != nil {
		return nil, postgres.WrapError("list reading progress", err)
	}
	out := make([]entity.Progress, 0, len(rows))
	for _, row := range rows {
		// The two generated row structs have identical fields, so Go allows a direct
		// conversion from one to the other and a single mapper serves both queries.
		out = append(out, progressEntity(dbgen.UpsertReadingProgressRow(row)))
	}
	return out, nil
}

func (r *ReadingRepositoryImpl) SaveProgress(ctx context.Context, params repository.SaveProgressParams) (entity.Progress, error) {
	id, err := postgres.UUID(params.UserID)
	if err != nil {
		return entity.Progress{}, postgres.WrapError("parse user id", err)
	}
	row, err := r.queries.UpsertReadingProgress(ctx, dbgen.UpsertReadingProgressParams{
		UserID: id, BookSlug: params.BookSlug, ChapterSlug: params.ChapterSlug,
		BlockID: params.BlockID, CharOffset: params.Offset, Percent: params.Percent,
	})
	// The query returns no row when the target is not published; WrapError turns
	// that into apperr.ErrNotFound.
	if err != nil {
		return entity.Progress{}, postgres.WrapError("save reading progress", err)
	}
	return progressEntity(row), nil
}

func (r *ReadingRepositoryImpl) GetBookmark(ctx context.Context, userID, bookSlug string) (entity.Bookmark, bool, error) {
	id, err := postgres.UUID(userID)
	if err != nil {
		return entity.Bookmark{}, false, postgres.WrapError("parse user id", err)
	}
	row, err := r.queries.GetBookmark(ctx, dbgen.GetBookmarkParams{UserID: id, BookSlug: bookSlug})
	// No row at all means the book is not published: WrapError makes that ErrNotFound.
	if err != nil {
		return entity.Bookmark{}, false, postgres.WrapError("get bookmark", err)
	}
	// The book exists but there is nothing to show. That is a normal answer, not an
	// error, so it travels in the bool ("comma ok" style, like a map lookup).
	if !row.HasBookmark {
		return entity.Bookmark{}, false, nil
	}
	return entity.Bookmark{
		BookSlug: row.BookSlug, ChapterSlug: row.ChapterSlug, ChapterTitle: row.ChapterTitle,
		BlockID: row.BlockID, Offset: row.CharOffset, UpdatedAt: row.UpdatedAt.Time,
	}, true, nil
}

func (r *ReadingRepositoryImpl) SaveBookmark(ctx context.Context, params repository.SaveBookmarkParams) (entity.Bookmark, error) {
	id, err := postgres.UUID(params.UserID)
	if err != nil {
		return entity.Bookmark{}, postgres.WrapError("parse user id", err)
	}
	row, err := r.queries.UpsertBookmark(ctx, dbgen.UpsertBookmarkParams{
		UserID: id, BookSlug: params.BookSlug, ChapterSlug: params.ChapterSlug,
		BlockID: params.BlockID, CharOffset: params.Offset,
	})
	// As in SaveProgress: no row means the target is not published.
	if err != nil {
		return entity.Bookmark{}, postgres.WrapError("save bookmark", err)
	}
	return entity.Bookmark{
		BookSlug: row.BookSlug, ChapterSlug: row.ChapterSlug, ChapterTitle: row.ChapterTitle,
		BlockID: row.BlockID, Offset: row.CharOffset, UpdatedAt: row.UpdatedAt.Time,
	}, nil
}

func (r *ReadingRepositoryImpl) DeleteBookmark(ctx context.Context, userID, bookSlug string) error {
	id, err := postgres.UUID(userID)
	if err != nil {
		return postgres.WrapError("parse user id", err)
	}
	// The query answers with the book id when the book is published, even if there
	// was no bookmark to remove. Only the error matters here, so the id is dropped
	// with the blank identifier "_".
	_, err = r.queries.DeleteBookmark(ctx, dbgen.DeleteBookmarkParams{UserID: id, BookSlug: bookSlug})
	return postgres.WrapError("delete bookmark", err)
}

func (r *ReadingRepositoryImpl) GetSettings(ctx context.Context, userID string) (entity.Settings, bool, error) {
	id, err := postgres.UUID(userID)
	if err != nil {
		return entity.Settings{}, false, postgres.WrapError("parse user id", err)
	}
	row, err := r.queries.GetReadingSettings(ctx, id)
	err = postgres.WrapError("get reading settings", err)
	// "No row" is a normal answer here (the learner never changed a setting), so it
	// becomes found == false and not an error. errors.Is looks through the wrapping
	// that WrapError added.
	if errors.Is(err, apperr.ErrNotFound) {
		return entity.Settings{}, false, nil
	}
	if err != nil {
		return entity.Settings{}, false, err
	}
	return entity.Settings{
		Theme: row.Theme, Font: row.Font, FontSize: row.FontSize, LineHeight: row.LineHeight,
		Margins: row.Margins, Layout: row.Layout, UpdatedAt: row.UpdatedAt.Time,
	}, true, nil
}

func (r *ReadingRepositoryImpl) SaveSettings(ctx context.Context, userID string, settings entity.Settings) (entity.Settings, error) {
	id, err := postgres.UUID(userID)
	if err != nil {
		return entity.Settings{}, postgres.WrapError("parse user id", err)
	}
	row, err := r.queries.UpsertReadingSettings(ctx, dbgen.UpsertReadingSettingsParams{
		UserID: id, Theme: settings.Theme, Font: settings.Font, FontSize: settings.FontSize,
		LineHeight: settings.LineHeight, Margins: settings.Margins, Layout: settings.Layout,
	})
	if err != nil {
		return entity.Settings{}, postgres.WrapError("save reading settings", err)
	}
	return entity.Settings{
		Theme: row.Theme, Font: row.Font, FontSize: row.FontSize, LineHeight: row.LineHeight,
		Margins: row.Margins, Layout: row.Layout, UpdatedAt: row.UpdatedAt.Time,
	}, nil
}

// annotationEntity maps a database row to the domain type. sqlc generates one row
// struct per query (ListAnnotationsRow, InsertAnnotationRow, UpdateAnnotationRow).
// They have exactly the same fields, and Go lets one such struct be converted to
// another with T(value), so this single function serves all three queries.
func annotationEntity(row dbgen.ListAnnotationsRow) entity.Annotation {
	return entity.Annotation{
		ID: postgres.UUIDString(row.ID), BookSlug: row.BookSlug,
		ChapterSlug: row.ChapterSlug, ChapterTitle: row.ChapterTitle,
		StartBlockID: row.StartBlockID, StartOffset: row.StartOffset,
		EndBlockID: row.EndBlockID, EndOffset: row.EndOffset,
		Quote: row.Quote, Color: row.Color, Note: row.Note,
		CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
	}
}

func (r *ReadingRepositoryImpl) ListAnnotations(ctx context.Context, userID, bookSlug string) ([]entity.Annotation, error) {
	id, err := postgres.UUID(userID)
	if err != nil {
		return nil, postgres.WrapError("parse user id", err)
	}
	// An empty list could mean "no annotations" or "no such book": ask which.
	published, err := r.queries.PublishedBookExists(ctx, bookSlug)
	if err != nil {
		return nil, postgres.WrapError("find published book", err)
	}
	if !published {
		return nil, apperr.ErrNotFound
	}
	rows, err := r.queries.ListAnnotations(ctx, dbgen.ListAnnotationsParams{UserID: id, BookSlug: bookSlug})
	if err != nil {
		return nil, postgres.WrapError("list annotations", err)
	}
	out := make([]entity.Annotation, 0, len(rows))
	for _, row := range rows {
		out = append(out, annotationEntity(row))
	}
	return out, nil
}

func (r *ReadingRepositoryImpl) CountAnnotations(ctx context.Context, userID, bookSlug string) (int64, error) {
	id, err := postgres.UUID(userID)
	if err != nil {
		return 0, postgres.WrapError("parse user id", err)
	}
	n, err := r.queries.CountAnnotationsInBook(ctx, dbgen.CountAnnotationsInBookParams{UserID: id, BookSlug: bookSlug})
	return n, postgres.WrapError("count annotations", err)
}

func (r *ReadingRepositoryImpl) CreateAnnotation(ctx context.Context, userID string, a entity.Annotation) (entity.Annotation, error) {
	id, err := postgres.UUID(userID)
	if err != nil {
		return entity.Annotation{}, postgres.WrapError("parse user id", err)
	}
	row, err := r.queries.InsertAnnotation(ctx, dbgen.InsertAnnotationParams{
		UserID: id, BookSlug: a.BookSlug, ChapterSlug: a.ChapterSlug,
		StartBlockID: a.StartBlockID, StartOffset: a.StartOffset,
		EndBlockID: a.EndBlockID, EndOffset: a.EndOffset,
		Quote: a.Quote, Color: a.Color, Note: a.Note,
	})
	// As in SaveProgress: no row means the target is not published.
	if err != nil {
		return entity.Annotation{}, postgres.WrapError("create annotation", err)
	}
	return annotationEntity(dbgen.ListAnnotationsRow(row)), nil
}

func (r *ReadingRepositoryImpl) UpdateAnnotation(ctx context.Context, params repository.UpdateAnnotationParams) (entity.Annotation, error) {
	userID, err := postgres.UUID(params.UserID)
	if err != nil {
		return entity.Annotation{}, postgres.WrapError("parse user id", err)
	}
	// The annotation id comes from the URL. Text that is not a UUID cannot be the id
	// of anything, so it is "not found" and not a server error.
	id, err := postgres.UUID(params.ID)
	if err != nil {
		return entity.Annotation{}, apperr.ErrNotFound
	}
	row, err := r.queries.UpdateAnnotation(ctx, dbgen.UpdateAnnotationParams{
		ID: id, UserID: userID, Color: params.Color, Note: params.Note,
	})
	if err != nil {
		return entity.Annotation{}, postgres.WrapError("update annotation", err)
	}
	return annotationEntity(dbgen.ListAnnotationsRow(row)), nil
}

func (r *ReadingRepositoryImpl) DeleteAnnotation(ctx context.Context, userID, annotationID string) error {
	owner, err := postgres.UUID(userID)
	if err != nil {
		return postgres.WrapError("parse user id", err)
	}
	id, err := postgres.UUID(annotationID)
	if err != nil {
		return apperr.ErrNotFound
	}
	// No row deleted = pgx.ErrNoRows, which WrapError turns into apperr.ErrNotFound.
	_, err = r.queries.DeleteAnnotation(ctx, dbgen.DeleteAnnotationParams{ID: id, UserID: owner})
	return postgres.WrapError("delete annotation", err)
}

func (r *ReadingRepositoryImpl) InsertEvents(ctx context.Context, batch entity.EventBatch) error {
	// The zero value of pgtype.UUID has Valid == false, which pgx sends as SQL NULL:
	// exactly what a guest's user_id must be.
	var userID pgtype.UUID
	if batch.UserID != "" {
		id, err := postgres.UUID(batch.UserID)
		if err != nil {
			return postgres.WrapError("parse user id", err)
		}
		userID = id
	}
	// One parallel array per column lets a single INSERT store the whole batch.
	params := dbgen.InsertReadingEventsParams{
		UserID:       userID,
		AnonID:       batch.AnonID,
		BookSlugs:    make([]string, 0, len(batch.Events)),
		ChapterSlugs: make([]string, 0, len(batch.Events)),
		Kinds:        make([]string, 0, len(batch.Events)),
		Seconds:      make([]int32, 0, len(batch.Events)),
	}
	for _, event := range batch.Events {
		params.BookSlugs = append(params.BookSlugs, event.BookSlug)
		params.ChapterSlugs = append(params.ChapterSlugs, event.ChapterSlug)
		params.Kinds = append(params.Kinds, string(event.Kind))
		params.Seconds = append(params.Seconds, event.Seconds)
	}
	return postgres.WrapError("insert reading events", r.queries.InsertReadingEvents(ctx, params))
}

func progressEntity(row dbgen.UpsertReadingProgressRow) entity.Progress {
	return entity.Progress{
		BookSlug: row.BookSlug, BookTitle: row.BookTitle,
		ChapterSlug: row.ChapterSlug, ChapterTitle: row.ChapterTitle,
		BlockID: row.BlockID, Offset: row.CharOffset, Percent: row.Percent,
		UpdatedAt: row.UpdatedAt.Time,
	}
}
