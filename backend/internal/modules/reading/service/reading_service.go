// Package service declares the reading use cases the HTTP layer may call.
package service

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/dto"
)

// ReadingService stores reading positions (RDR-06) and reading events (ANA-01).
// userID always comes from the session loaded by the auth middleware, never from
// request input.
type ReadingService interface {
	// ListProgress returns the learner's positions in published books, newest first.
	ListProgress(ctx context.Context, userID string) ([]dto.Progress, error)
	// SaveProgress upserts the learner's position in one book.
	SaveProgress(ctx context.Context, userID, bookSlug string, in dto.SaveProgressRequest) (dto.Progress, error)
	// RecordEvents stores a batch of events; userID is empty for a guest.
	RecordEvents(ctx context.Context, userID string, in dto.EventBatch) error
}
