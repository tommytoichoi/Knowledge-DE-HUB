package service

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/entity"
)

type HealthService interface {
	Check(context.Context) entity.Health
}
