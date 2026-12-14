// Package entity holds the data types of the analytics module.
package entity

import "time"

// SyncMode says how much of the warehouse one run rebuilds.
type SyncMode string

const (
	// SyncIncremental refreshes the small dimension tables and adds only the
	// reading events that are not in the warehouse yet.
	SyncIncremental SyncMode = "incremental"
	// SyncFull empties the fact table and loads everything again. It is how the
	// warehouse catches up with rows that were deleted in PostgreSQL.
	SyncFull SyncMode = "full"
)

// TableCount compares one source table with its copy in the warehouse.
type TableCount struct {
	Table     string `json:"table"`     // name in the warehouse, e.g. fact_reading
	Source    int64  `json:"source"`    // rows in PostgreSQL
	Warehouse int64  `json:"warehouse"` // rows in DuckDB
}

// SyncReport is the result of one run.
type SyncReport struct {
	Mode             SyncMode     `json:"mode"`
	StartedAt        time.Time    `json:"startedAt"`
	FinishedAt       time.Time    `json:"finishedAt"`
	FactReadingAdded int64        `json:"factReadingAdded"` // new rows in fact_reading
	DateRows         int64        `json:"dateRows"`         // rows in dim_date after the run
	Tables           []TableCount `json:"tables"`
	// InSync is true when every table has the same number of rows on both sides.
	InSync bool `json:"inSync"`
}
