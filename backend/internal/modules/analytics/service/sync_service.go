// Package service declares the analytics use cases.
package service

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
)

// SyncService copies application data from PostgreSQL (OLTP) into the DuckDB
// warehouse (OLAP) — ticket ANA-02.
type SyncService interface {
	// Run performs one sync. Running it again without new data adds nothing.
	Run(ctx context.Context, mode entity.SyncMode) (entity.SyncReport, error)
}
