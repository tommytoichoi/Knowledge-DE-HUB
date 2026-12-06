// Command migrate applies or inspects the database schema migrations.
//
//	migrate up        apply every pending migration (safe to run repeatedly)
//	migrate down      roll back the latest migration
//	migrate status    list migrations and whether they are applied
//	migrate version   print the current schema version
//
// It reads DATABASE_URL like the API does.
package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage: migrate up|down|status|version")
		os.Exit(2)
	}
	if err := run(os.Args[1]); err != nil {
		fmt.Fprintln(os.Stderr, "migrate:", err)
		os.Exit(1)
	}
}

func run(command string) error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	m, err := postgres.NewMigrator(ctx, config.Load().DatabaseURL)
	if err != nil {
		return err
	}
	defer m.Close()

	switch command {
	case "up":
		results, err := m.Up(ctx)
		for _, r := range results {
			fmt.Printf("applied  %05d  %s  (%s)\n", r.Source.Version, r.Source.Path, r.Duration.Round(time.Millisecond))
		}
		if err != nil {
			return err
		}
		if len(results) == 0 {
			fmt.Println("schema is up to date")
		}
	case "down":
		r, err := m.Down(ctx)
		if err != nil {
			return err
		}
		fmt.Printf("rolled back  %05d  %s\n", r.Source.Version, r.Source.Path)
	case "status":
		statuses, err := m.Status(ctx)
		if err != nil {
			return err
		}
		for _, s := range statuses {
			applied := "pending"
			if !s.AppliedAt.IsZero() {
				applied = "applied " + s.AppliedAt.Format(time.DateTime)
			}
			fmt.Printf("%05d  %-40s  %s\n", s.Source.Version, s.Source.Path, applied)
		}
	case "version":
		v, err := m.Version(ctx)
		if err != nil {
			return err
		}
		fmt.Println(v)
	default:
		return fmt.Errorf("unknown command %q (want up|down|status|version)", command)
	}
	return nil
}
