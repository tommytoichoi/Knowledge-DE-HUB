package app

import (
	"database/sql"

	warehouseimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/service"
	syncimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/service/impl"
)

// NewSyncService wires the PostgreSQL → DuckDB sync (ANA-02). warehouse is an open
// DuckDB database that already has PostgreSQL attached under the alias sourceAlias
// (see platform/duckdb.AttachPostgres).
func NewSyncService(warehouse *sql.DB, sourceAlias string) service.SyncService {
	return syncimpl.NewSyncService(warehouseimpl.New(warehouse, sourceAlias))
}
