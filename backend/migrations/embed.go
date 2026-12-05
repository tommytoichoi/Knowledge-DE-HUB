// Package migrations holds the versioned SQL schema changes, embedded into the Go binaries
// so the deployed program always carries the migrations that match its code.
//
// Add a change: create the next numbered file, e.g. 00002_add_reading_tier.sql, with
// "-- +goose Up" and "-- +goose Down" sections. Never edit a migration that already ran
// anywhere — write a new one instead.
package migrations

import "embed"

// FS contains every *.sql file in this folder (go:embed reads them at compile time).
//
//go:embed *.sql
var FS embed.FS
