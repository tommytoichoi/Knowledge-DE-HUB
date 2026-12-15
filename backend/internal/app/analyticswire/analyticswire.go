// Package analyticswire builds the analytics module on top of DuckDB.
//
// It is separate from package app on purpose: only programs that import this
// package (cmd/api, cmd/sync) link DuckDB and need cgo.
package analyticswire

import (
	"fmt"
	"time"
	// Embeds the time zone database in the binary, so time.LoadLocation works on
	// a system that has none installed.
	_ "time/tzdata"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
	warehouseimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/repository/impl"
	analyticsimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/service/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/duckdb"
)

// Options says where the two stores are.
type Options struct {
	DatabaseURL  string // PostgreSQL, the source
	DuckDBPath   string // file of the DuckDB warehouse
	ExtensionDir string // where DuckDB keeps downloaded extensions; "" = its default
	TimeZone     string // reporting time zone, e.g. "Asia/Ho_Chi_Minh"
}

// New wires the analytics module. It opens nothing: the warehouse file is
// opened for each sync or report and closed right after.
func New(opts Options) (*app.Analytics, error) {
	location, err := time.LoadLocation(opts.TimeZone)
	if err != nil {
		return nil, fmt.Errorf("ANALYTICS_TIMEZONE %q: %w", opts.TimeZone, err)
	}
	store := duckdb.NewStore(duckdb.Options{Path: opts.DuckDBPath, ExtensionDir: opts.ExtensionDir, TimeZone: opts.TimeZone})
	warehouse := warehouseimpl.New(store, opts.DatabaseURL)
	sync := analyticsimpl.NewSyncService(warehouse)
	return &app.Analytics{Sync: sync, Insights: analyticsimpl.NewInsightsService(warehouse, sync, location, time.Now)}, nil
}
