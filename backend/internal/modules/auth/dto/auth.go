package dto

import "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"

type LoginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

type UserResponse struct {
	ID   string    `json:"id"`
	Name string    `json:"name"`
	Role enum.Role `json:"role"`
}
