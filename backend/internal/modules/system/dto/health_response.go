package dto

// HealthResponse preserves the existing public GET /api/v1/health contract.
type HealthResponse struct {
	Status   string `json:"status"`
	Database string `json:"database"`
	Version  string `json:"version"`
}
