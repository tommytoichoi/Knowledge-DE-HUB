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

type SaveBookmarkParams struct {
	UserID      string
	BookSlug    string
	ChapterSlug string
	BlockID     string
	Offset      int32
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

	// GetBookmark returns the learner's bookmark in one book. found is false, with a
	// nil error, when there is none or when its chapter is not published right now.
	// It returns apperr.ErrNotFound only when the book itself is not published.
	GetBookmark(ctx context.Context, userID, bookSlug string) (bookmark entity.Bookmark, found bool, err error)
	// SaveBookmark keeps one row per (user, book). It returns apperr.ErrNotFound when
	// the book or chapter is not published, or the chapter is not in that book.
	SaveBookmark(ctx context.Context, params SaveBookmarkParams) (entity.Bookmark, error)
	// DeleteBookmark succeeds whether or not a bookmark existed. It returns
	// apperr.ErrNotFound only when the book itself is not published.
	DeleteBookmark(ctx context.Context, userID, bookSlug string) error

	// GetSettings returns the learner's saved reading settings. found is false, with
	// a nil error, when they have never been saved.
	GetSettings(ctx context.Context, userID string) (settings entity.Settings, found bool, err error)
	// SaveSettings keeps one row per user and returns what was stored.
	SaveSettings(ctx context.Context, userID string, settings entity.Settings) (entity.Settings, error)
}
