package app

import (
	"context"
	"flag"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	plansrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/repository/impl"
	plansservice "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/service"
	plansimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/service/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/config"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
	"io"
	"time"
)

func NewPlanService(pool *pgxpool.Pool) plansservice.PlanService {
	return plansimpl.New(plansrepo.New(pool))
}
func runSetPlan(args []string, out io.Writer) error {
	flags := flag.NewFlagSet("set-plan", flag.ContinueOnError)
	flags.SetOutput(out)
	email := flags.String("email", "", "reader account email")
	plan := flags.String("plan", "", "free or pro")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 {
		return fmt.Errorf("usage: admin set-plan --email EMAIL --plan free|pro")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := postgres.NewPostgresPool(ctx, config.Load().DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	value, err := NewPlanService(pool).Assign(ctx, *email, *plan)
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "Assigned %s plan to reader %s\n", value.PlanCode, value.UserID)
	return nil
}
