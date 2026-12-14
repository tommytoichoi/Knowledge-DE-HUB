package impl

import (
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

type PlanRepositoryImpl struct{ pool postgres.Beginner }

var _ repository.PlanRepository = (*PlanRepositoryImpl)(nil)

func New(pool postgres.Beginner) *PlanRepositoryImpl { return &PlanRepositoryImpl{pool: pool} }

// This repository is exposed only to the privileged local CLI, not an unauthenticated endpoint.
func (r *PlanRepositoryImpl) Assign(ctx context.Context, email, code string) (out entity.Assignment, err error) {
	err = postgres.WithTx(ctx, r.pool, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		row, err := q.AssignReaderPlan(ctx, dbgen.AssignReaderPlanParams{Email: email, Code: code})
		if err != nil {
			return postgres.WrapError("assign reader plan", err)
		}
		out = entity.Assignment{UserID: postgres.UUIDString(row.UserID), PlanCode: row.PlanCode}
		data, _ := json.Marshal(map[string]string{"plan": out.PlanCode, "source": "local-cli"})
		id := out.UserID
		return q.WriteContentAudit(ctx, dbgen.WriteContentAuditParams{ActorID: pgtype.UUID{}, Action: "user.plan.assign", Entity: "user", EntityID: &id, Details: data})
	})
	return
}
