package repository

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
)

type ImportRepository interface {
	ImportCatalog(context.Context, entity.Catalog, entity.ImportOptions) (entity.ImportReport, error)
}
