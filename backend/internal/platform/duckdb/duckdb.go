// Package duckdb opens the analytics store (the OLAP side of the hub).
//
// DuckDB is not a server: it is a library that runs inside this process and keeps
// its tables in one file. Only one process may have that file open for writing, so
// the sync job and (later) the API must not write to it at the same time.
package duckdb

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	// The blank import runs the driver's init function, which registers the name
	// "duckdb" with database/sql. The driver wraps the DuckDB C++ library through
	// cgo, so building this package needs a C toolchain.
	_ "github.com/duckdb/duckdb-go/v2"
)

// Options says where the analytics store lives and how it reads time.
type Options struct {
	// Path of the database file. "" keeps everything in memory (tests).
	Path string
	// ExtensionDir is where downloaded extensions are kept. "" uses DuckDB's
	// default (~/.duckdb). Pointing it at a persistent folder avoids downloading
	// the postgres extension again in every new container.
	ExtensionDir string
	// TimeZone decides which calendar day a timestamp belongs to, e.g.
	// "Asia/Ho_Chi_Minh". "" keeps DuckDB's default.
	TimeZone string
}

// Open opens (or creates) the analytics store.
func Open(ctx context.Context, opts Options) (*sql.DB, error) {
	if opts.Path != "" {
		if err := os.MkdirAll(filepath.Dir(opts.Path), 0o750); err != nil {
			return nil, fmt.Errorf("create analytics folder: %w", err)
		}
	}
	db, err := sql.Open("duckdb", opts.Path)
	if err != nil {
		return nil, fmt.Errorf("open duckdb: %w", err)
	}
	// database/sql is a connection pool. SET and ATTACH below belong to a
	// connection, so the pool is limited to one: every later statement then runs
	// on the connection that was prepared here.
	db.SetMaxOpenConns(1)
	settings := map[string]string{"extension_directory": opts.ExtensionDir, "TimeZone": opts.TimeZone}
	for name, value := range settings {
		if value == "" {
			continue
		}
		if name == "extension_directory" {
			if err := os.MkdirAll(value, 0o750); err != nil {
				_ = db.Close()
				return nil, fmt.Errorf("create extension folder: %w", err)
			}
		}
		if _, err := db.ExecContext(ctx, "SET "+name+" = "+Literal(value)); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("duckdb: set %s: %w", name, err)
		}
	}
	return db, nil
}

// AttachPostgres makes a PostgreSQL database readable from DuckDB under the given
// alias: afterwards "SELECT ... FROM <alias>.public.users" reads the live table.
// It uses DuckDB's postgres extension, which is downloaded on first use.
// The attachment is read-only: the sync can never change the application data.
func AttachPostgres(ctx context.Context, db *sql.DB, alias, databaseURL string) error {
	statements := []string{
		"INSTALL postgres", // no-op when the extension is already in the extension folder
		"LOAD postgres",
		// ATTACH takes no bind parameters, so the URL is written as a quoted literal.
		"ATTACH " + Literal(databaseURL) + " AS " + alias + " (TYPE postgres, READ_ONLY)",
	}
	for _, statement := range statements {
		if _, err := db.ExecContext(ctx, statement); err != nil {
			// Report the operation, not the statement: the URL holds the password.
			return fmt.Errorf("duckdb: %s: %w", strings.Fields(statement)[0]+" postgres", err)
		}
	}
	return nil
}

// Literal quotes a string for the few statements that do not accept bind
// parameters (SET, ATTACH). A single quote inside is doubled, the SQL way.
func Literal(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}
