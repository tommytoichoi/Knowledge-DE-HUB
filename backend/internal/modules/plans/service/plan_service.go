package service

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/dto"
)

type PlanService interface {
	Assign(context.Context, string, string) (dto.Assignment, error)
}
