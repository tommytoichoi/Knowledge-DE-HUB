// Package impl implements the analytics use cases.
package impl

import (
	"context"
	"fmt"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/service"
)

// eventLookback is how many of the newest event ids every incremental run reads
// again. The reader sends events in small batches, so 1000 ids is far more than
// could be "in flight" at one moment.
const eventLookback = 1000

type SyncServiceImpl struct {
	warehouse repository.WarehouseRepository
}

// Compile-time check that the struct implements the interface.
var _ service.SyncService = (*SyncServiceImpl)(nil)

func NewSyncService(warehouse repository.WarehouseRepository) *SyncServiceImpl {
	return &SyncServiceImpl{warehouse: warehouse}
}

func (s *SyncServiceImpl) Run(ctx context.Context, mode entity.SyncMode) (entity.SyncReport, error) {
	if mode != entity.SyncIncremental && mode != entity.SyncFull {
		return entity.SyncReport{}, fmt.Errorf("unknown sync mode %q", mode)
	}
	started := time.Now()
	if err := s.warehouse.Prepare(ctx); err != nil {
		return entity.SyncReport{}, err
	}
	report, err := s.warehouse.Load(ctx, repository.LoadOptions{Mode: mode, Lookback: eventLookback})
	if err != nil {
		return entity.SyncReport{}, err
	}
	report.StartedAt, report.FinishedAt = started.UTC(), time.Now().UTC()
	return report, nil
}
