package app

import (
	"github.com/jackc/pgx/v5/pgxpool"
	contentrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service"
	contentimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/service/impl"
)

func NewContentService(pool *pgxpool.Pool) service.ContentService {
	return contentimpl.NewContentService(contentrepo.New(pool))
}
func NewImportService(pool *pgxpool.Pool) service.ImportService {
	return contentimpl.NewImportService(contentrepo.NewImportRepository(pool))
}

func NewAdminContentService(pool *pgxpool.Pool) service.AdminContentService {
	return contentimpl.NewAdminContentService(contentrepo.NewAdminContentRepository(pool))
}
