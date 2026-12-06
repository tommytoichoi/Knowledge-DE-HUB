package entity

import (
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
)

type SessionUser struct {
	ID   string
	Name string
	Role enum.Role
}

type ClientInfo struct {
	IP        string
	UserAgent string
}

type LoginResult struct {
	User      SessionUser
	Token     string `json:"-"`
	ExpiresAt time.Time
}
