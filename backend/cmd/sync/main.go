// Command sync copies application data from PostgreSQL (OLTP) into the DuckDB
// warehouse (OLAP) as a star schema — ticket ANA-02.
//
//	sync          add what is new since the last run
//	sync --full   empty the fact table and load everything again
//
// It prints a JSON report that compares row counts on both sides.
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app/analyticswire"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/analytics/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/config"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "sync:", err)
		os.Exit(1)
	}
}

func run() error {
	full := flag.Bool("full", false, "empty the fact table and load everything again")
	flag.Parse()
	if flag.NArg() != 0 {
		return fmt.Errorf("unexpected arguments; use --help")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	// The first run downloads the postgres extension (about 60 MB), so the limit is generous.
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()

	cfg := config.Load()
	analytics, err := analyticswire.New(analyticswire.Options{DatabaseURL: cfg.DatabaseURL, DuckDBPath: cfg.DuckDBPath, ExtensionDir: cfg.DuckDBExtensionDir, TimeZone: cfg.AnalyticsTimeZone})
	if err != nil {
		return err
	}

	mode := entity.SyncIncremental
	if *full {
		mode = entity.SyncFull
	}
	report, err := analytics.Sync.Run(ctx, mode)
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	if err := encoder.Encode(report); err != nil {
		return err
	}
	if !report.InSync {
		fmt.Fprintln(os.Stderr, "sync: row counts differ (rows were deleted in PostgreSQL after they were copied); run with --full to rebuild")
	}
	return nil
}
