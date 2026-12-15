// Package duckdb opens the analytics store (the OLAP side of the hub).
//
// DuckDB is not a server: it is a library that runs inside this process and keeps
// its tables in one file. The file is locked while it is open (checked with
// DuckDB v2.0.1): a process that has it open for writing shuts everyone else out,
// and while readers have it open nobody can write. The sync job and the API
// therefore never keep the file open: they go through a Store, which opens the
// file, does one piece of work and closes it again.
package duckdb

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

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
	// ReadOnly opens an existing file without the right to change it. Several
	// read-only processes may have the file open at the same time.
	ReadOnly bool
}

// ErrBusy means another process kept the file locked for the whole wait.
var ErrBusy = errors.New("duckdb: the analytics store is in use by another process")

// ErrNoFile means the store was opened read-only before anything was written.
var ErrNoFile = errors.New("duckdb: the analytics store does not exist yet")

// Open opens the analytics store, creating the file unless opts.ReadOnly is set.
// The caller closes the returned database.
func Open(ctx context.Context, opts Options) (*sql.DB, error) {
	dsn := opts.Path
	if opts.ReadOnly {
		if _, err := os.Stat(opts.Path); errors.Is(err, os.ErrNotExist) {
			return nil, ErrNoFile
		}
		// Settings follow the path like the query part of a URL.
		dsn += "?access_mode=read_only"
	} else if opts.Path != "" {
		if err := os.MkdirAll(filepath.Dir(opts.Path), 0o750); err != nil {
			return nil, fmt.Errorf("create analytics folder: %w", err)
		}
	}
	db, err := sql.Open("duckdb", dsn)
	if err != nil {
		return nil, openError(err)
	}
	// database/sql is a connection pool. SET and ATTACH below belong to a
	// connection, so the pool is limited to one: every later statement then runs
	// on the connection that was prepared here.
	db.SetMaxOpenConns(1)
	// Ping makes sure there is a live connection, so a locked file is reported
	// here and not by the first query.
	if err := db.PingContext(ctx); err != nil {
		_ = db.Close()
		return nil, openError(err)
	}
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

// openError turns DuckDB's "file is locked" message into ErrBusy.
func openError(err error) error {
	if strings.Contains(err.Error(), "Could not set lock on file") {
		return ErrBusy
	}
	return fmt.Errorf("open duckdb: %w", err)
}

// lockWait is how long a Store waits for another process to let go of the file.
// A sync of the hub's data takes well under a second.
const lockWait = 8 * time.Second

// Store gives short visits to the analytics store: each visit opens the file,
// runs one function and closes the file again, so no process keeps it locked.
type Store struct {
	opts Options
	// mu lets one visit at a time through inside this process. A sync.Mutex is
	// a lock: Lock waits until the previous holder calls Unlock.
	mu sync.Mutex
}

// NewStore remembers where the store lives; it does not open anything yet.
func NewStore(opts Options) *Store { return &Store{opts: opts} }

// Read runs fn on the store opened read-only. It returns ErrNoFile when the
// store has never been written and ErrBusy when a writer did not finish in time.
func (s *Store) Read(ctx context.Context, fn func(db *sql.DB) error) error {
	return s.visit(ctx, true, fn)
}

// Write runs fn on the store opened for writing; the file is created if needed.
func (s *Store) Write(ctx context.Context, fn func(db *sql.DB) error) error {
	return s.visit(ctx, false, fn)
}

func (s *Store) visit(ctx context.Context, readOnly bool, fn func(db *sql.DB) error) (err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	opts := s.opts
	opts.ReadOnly = readOnly
	deadline := time.Now().Add(lockWait)
	var db *sql.DB
	for {
		db, err = Open(ctx, opts)
		if !errors.Is(err, ErrBusy) || time.Now().After(deadline) {
			break
		}
		// Another process has the file: wait a moment and try again, unless the
		// caller gave up (ctx is cancelled when the HTTP request ends).
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(150 * time.Millisecond):
		}
	}
	if err != nil {
		return err
	}
	// Closing writes everything to the file and releases the lock. A failed close
	// after a successful fn is reported, because the data may not be on disk.
	defer func() {
		if closeErr := db.Close(); closeErr != nil && err == nil {
			err = fmt.Errorf("close duckdb: %w", closeErr)
		}
	}()
	return fn(db)
}

// Literal quotes a string for the few statements that do not accept bind
// parameters (SET, ATTACH). A single quote inside is doubled, the SQL way.
func Literal(s string) string {
	return "'" + strings.ReplaceAll(s, "'", "''") + "'"
}
