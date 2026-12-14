// Package impl stores reading progress and reading events using sqlc and pgx.
package impl

import (
	"context"

	"github.com/jackc/pgx/v5/pgtype"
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
