package entity

import (
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
)

type Chapter struct {
	AccessLevel enum.AccessLevel

	ID                    string
	BookID                string
	Slug                  string
	Title                 string
	Level                 *enum.Level
	Tags                  []string
	BodyMD                string
	Position              int32
	Status                enum.PublicationStatus
	CreatedAt             time.Time
	UpdatedAt             time.Time
	PublishedAt           *time.Time
	HasUnpublishedChanges bool
}
