package impl

import (
	"context"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/service"
)

type HealthServiceImpl struct {
	repo    repository.HealthRepository
	version string
}

var _ service.HealthService = (*HealthServiceImpl)(nil)

func NewHealthService(repo repository.HealthRepository, version string) *HealthServiceImpl {
	return &HealthServiceImpl{repo: repo, version: version}
}

func (s *HealthServiceImpl) Check(ctx context.Context) entity.Health {
	result := entity.Health{Status: "ok", Database: "up", Version: s.version}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if s.repo == nil || s.repo.Ping(ctx) != nil {
		result.Status, result.Database = "degraded", "down"
	}
	return result
}
