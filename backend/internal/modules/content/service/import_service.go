package service

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
)

type ImportService interface {
	Import(context.Context, string, entity.ImportOptions) (entity.ImportReport, error)
}
