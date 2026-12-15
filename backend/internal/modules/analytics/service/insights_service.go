package service

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/dto"
)

// InsightsService answers the admin dashboard from the DuckDB warehouse — ticket ANA-03.
type InsightsService interface {
	// Get returns the numbers for a period. from and to are days like
	// "2026-12-31" in the reporting time zone, both included. Leaving both empty
	// means the last 30 days. The numbers are as fresh as the last sync; the very
	// first call runs a sync itself.
	Get(ctx context.Context, from, to string) (dto.InsightsResponse, error)
}
