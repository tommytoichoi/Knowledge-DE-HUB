package app

import (
	"github.com/jackc/pgx/v5/pgxpool"
	readingrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/service"
	readingimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/service/impl"
)

// NewReadingService wires reading progress (RDR-06), bookmarks (RDR-03), reading settings (RDR-05),
// highlights and notes (RDR-04) and reading events (ANA-01).
func NewReadingService(pool *pgxpool.Pool) service.ReadingService {
	return readingimpl.NewReadingService(readingrepo.New(pool))
}
