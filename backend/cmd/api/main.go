// Command api runs the DE Knowledge Hub HTTP API.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app/analyticswire"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

// version is overridden at build time: go build -ldflags "-X main.version=v0.1.0"
var version = "dev"

func main() {
	if err := run(); err != nil {
		slog.Error("api stopped with error", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg := config.Load()
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stdout, nil)))

	// Cancel ctx on Ctrl+C / SIGTERM so we can shut down gracefully.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := postgres.NewPostgresPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	auth, err := app.NewAuthService(pool)
	if err != nil {
		return err
	}
	cleanupCtx, cancelCleanup := context.WithCancel(ctx)
	defer cancelCleanup()
	cleanupDone := make(chan struct{})
	go func() { defer close(cleanupDone); app.RunSessionCleanup(cleanupCtx, auth, slog.Default()) }()
	defer func() { cancelCleanup(); <-cleanupDone }()

	analytics, err := analyticswire.New(analyticswire.Options{DatabaseURL: cfg.DatabaseURL, DuckDBPath: cfg.DuckDBPath, ExtensionDir: cfg.DuckDBExtensionDir, TimeZone: cfg.AnalyticsTimeZone})
	if err != nil {
		return err
	}

	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           app.NewRouter(app.Deps{DB: pool, Version: version, Auth: auth, Content: app.NewContentService(pool), Reading: app.NewReadingService(pool), AdminContent: app.NewAdminContentService(pool), Analytics: analytics, SecureCookies: cfg.Env == "prod"}),
		ReadHeaderTimeout: 5 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		slog.Info("api listening", "addr", cfg.HTTPAddr, "env", cfg.Env, "version", version)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		return err
	case <-ctx.Done():
	}

	slog.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdownCtx)
}
