// Package repository declares what the reading module needs from storage.
package repository

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/entity"
)

type SaveProgressParams struct {
	UserID      string
	BookSlug    string
	ChapterSlug string
	BlockID     string
	Offset      int32
	Percent     float64
}

// ReadingRepository only ever sees published books and chapters. It does not
// authenticate callers and does not validate input; the service does both.
type ReadingRepository interface {
	// ListProgress returns the newest position first.
	ListProgress(ctx context.Context, userID string) ([]entity.Progress, error)
	// SaveProgress keeps one row per (user, book). It returns apperr.ErrNotFound when
	// the book or chapter is not published, or the chapter is not in that book.
	SaveProgress(ctx context.Context, params SaveProgressParams) (entity.Progress, error)
	// InsertEvents skips events whose book or chapter is not published.
	InsertEvents(ctx context.Context, batch entity.EventBatch) error
}
