// Command ingest adds the seed catalog to PostgreSQL. Existing rows are preserved
// unless --overwrite is explicitly provided. --dry-run never writes content.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
	"os"
	"os/signal"
	"time"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "ingest:", err)
		os.Exit(1)
	}
}
func run() error {
	dir := flag.String("content-dir", "../content", "directory containing books.yaml and chapter Markdown")
	overwrite := flag.Bool("overwrite", false, "replace catalog fields of existing books/chapters; keep DB-only entries")
	dryRun := flag.Bool("dry-run", false, "print planned actions without writing content")
	flag.Parse()
	if flag.NArg() != 0 {
		return fmt.Errorf("unexpected arguments; use --help")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	pool, err := postgres.NewPostgresPool(ctx, config.Load().DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	report, err := app.NewImportService(pool).Import(ctx, *dir, entity.ImportOptions{Overwrite: *overwrite, DryRun: *dryRun})
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	return encoder.Encode(report)
}
