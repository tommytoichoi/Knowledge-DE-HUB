package controller

import (
	"net/http"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/system/service"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/httpx"
)

type HealthController struct{ service service.HealthService }

func NewHealthController(svc service.HealthService) *HealthController {
	return &HealthController{service: svc}
}

// Check is a readiness check. It always answers 200 so the UI can show details;
// the response status describes whether the dependencies are healthy.
func (c *HealthController) Check(w http.ResponseWriter, r *http.Request) {
	health := c.service.Check(r.Context())
	httpx.WriteJSON(w, http.StatusOK, dto.HealthResponse{
		Status: health.Status, Database: health.Database, Version: health.Version,
	})
}
