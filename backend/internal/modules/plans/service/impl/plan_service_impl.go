package impl

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/plans/service"
	"strings"
)

type PlanServiceImpl struct{ repo repository.PlanRepository }

var _ service.PlanService = (*PlanServiceImpl)(nil)

func New(repo repository.PlanRepository) *PlanServiceImpl { return &PlanServiceImpl{repo: repo} }
func (s *PlanServiceImpl) Assign(ctx context.Context, email, code string) (dto.Assignment, error) {
	email = strings.TrimSpace(email)
	code = strings.TrimSpace(code)
	v := apperr.NewValidation()
	if email == "" || len(email) > 320 || !strings.Contains(email, "@") {
		v.Add("email", "provide the reader email")
	}
	if code != "free" && code != "pro" {
		v.Add("plan", "must be free or pro")
	}
	if err := v.Err(); err != nil {
		return dto.Assignment{}, err
	}
	row, err := s.repo.Assign(ctx, email, code)
	return dto.Assignment{UserID: row.UserID, PlanCode: row.PlanCode}, err
}
