package repository

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/entity"
)

type PlanRepository interface {
	Assign(context.Context, string, string) (entity.Assignment, error)
}
