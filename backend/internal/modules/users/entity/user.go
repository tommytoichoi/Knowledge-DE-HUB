// Package entity defines the user fields used by business logic.
package entity

import (
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
)

// User is a domain object, not an automatically persisted JPA entity.
// HTTP responses must use DTOs; the hash also has an explicit serialization guard.
type User struct {
	ID           string
	Email        string
	Name         string
	PasswordHash *string `json:"-"`
	Role         enum.Role
	IsActive     bool
	LastLoginAt  *time.Time
	CreatedAt    time.Time
	UpdatedAt    time.Time
}
