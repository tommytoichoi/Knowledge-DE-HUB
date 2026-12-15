package app

import (
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/service"
)

// Analytics holds the analytics use cases: the PostgreSQL → DuckDB sync (ANA-02)
// and the dashboard numbers read from DuckDB (ANA-03).
//
// It is built by package internal/app/analyticswire, not here. That package
// imports DuckDB, which is C++ behind cgo. A Go program links every package it
// imports, directly or through others, so if this package imported DuckDB,
// cmd/admin and cmd/ingest (they import this package) could no longer be built
// with CGO_ENABLED=0.
type Analytics struct {
	Sync     service.SyncService
	Insights service.InsightsService
}
