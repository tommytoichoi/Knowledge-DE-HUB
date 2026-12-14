// Package repository declares what the analytics module needs from the warehouse.
package repository

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
)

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
	// Prepare creates the warehouse tables if they do not exist yet.
	Prepare(ctx context.Context) error
	// Load copies from PostgreSQL in one transaction: either the whole run is
	// stored or nothing is. StartedAt and FinishedAt of the report are left empty.
	Load(ctx context.Context, opts LoadOptions) (entity.SyncReport, error)
}
