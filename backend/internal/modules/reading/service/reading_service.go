// Package service declares the reading use cases the HTTP layer may call.
package service

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/dto"
)

// ReadingService stores reading positions (RDR-06), bookmarks (RDR-03), reading
// settings (RDR-05), highlights and notes (RDR-04) and reading events (ANA-01). userID always comes from the session loaded by the auth
// middleware, never from request input.
type ReadingService interface {
	// ListProgress returns the learner's positions in published books, newest first.
	ListProgress(ctx context.Context, userID string) ([]dto.Progress, error)
	// SaveProgress upserts the learner's position in one book.
	SaveProgress(ctx context.Context, userID, bookSlug string, in dto.SaveProgressRequest) (dto.Progress, error)
	// RecordEvents stores a batch of events; userID is empty for a guest.
	RecordEvents(ctx context.Context, userID string, in dto.EventBatch) error

	// GetBookmark returns the learner's bookmark in one book. found is false, with a
	// nil error, when there is nothing to show: no bookmark, or its chapter is not
	// published right now. An unknown or unpublished book is apperr.ErrNotFound.
	GetBookmark(ctx context.Context, userID, bookSlug string) (bookmark dto.Bookmark, found bool, err error)
	// SaveBookmark places or moves the learner's one bookmark in a book.
	SaveBookmark(ctx context.Context, userID, bookSlug string, in dto.SaveBookmarkRequest) (dto.Bookmark, error)
	// DeleteBookmark removes it; deleting a bookmark that does not exist is not an error.
	DeleteBookmark(ctx context.Context, userID, bookSlug string) error

	// GetSettings returns the learner's saved reading settings. found is false, with
	// a nil error, when they have never been saved.
	GetSettings(ctx context.Context, userID string) (settings dto.Settings, found bool, err error)
	// SaveSettings validates and stores the whole set of reading settings.
	SaveSettings(ctx context.Context, userID string, in dto.SaveSettingsRequest) (dto.Settings, error)

	// ListAnnotations returns the learner's highlights in one published book, oldest first.
	ListAnnotations(ctx context.Context, userID, bookSlug string) ([]dto.Annotation, error)
	// CreateAnnotation validates and stores a new highlight.
	CreateAnnotation(ctx context.Context, userID string, in dto.CreateAnnotationRequest) (dto.Annotation, error)
	// UpdateAnnotation changes the colour and/or the note of the learner's own highlight.
	UpdateAnnotation(ctx context.Context, userID, id string, in dto.UpdateAnnotationRequest) (dto.Annotation, error)
	// DeleteAnnotation removes the learner's own highlight.
	DeleteAnnotation(ctx context.Context, userID, id string) error
}
