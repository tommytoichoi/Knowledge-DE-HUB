// Package repository declares what the analytics module needs from the warehouse.
package repository

import (
	"context"
	"errors"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
)

// ErrNotSynced means the warehouse has never been loaded, so there is nothing to report on.
var ErrNotSynced = errors.New("the warehouse has not been synced yet")

// LoadOptions controls one load of the warehouse.
type LoadOptions struct {
	Mode entity.SyncMode
	// Lookback is how many event ids below the newest copied id are read again.
	// Rows that are already in the warehouse are skipped, so reading them twice is
	// harmless; it catches an event whose transaction committed late.
	Lookback int64
}

// WarehouseRepository owns the star schema in DuckDB.
type WarehouseRepository interface {
	// Sync creates missing tables and copies from PostgreSQL in one transaction:
	// either the whole run is stored or nothing is. StartedAt and FinishedAt of
	// the report are left empty.
	Sync(ctx context.Context, opts LoadOptions) (entity.SyncReport, error)
	// Insights answers the dashboard questions for a period. The lists hold at
	// most top rows. It returns ErrNotSynced before the first Sync.
	Insights(ctx context.Context, period entity.Period, top int) (entity.Insights, error)
}
