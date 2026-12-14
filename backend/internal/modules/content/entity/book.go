package entity

import (
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
)

// Book describes a stored book. Nullable fields use pointers.
type Book struct {
	PreviewRatio float64

	ID                    string
	Slug                  string
	Title                 string
	Subtitle              *string
	Eyebrow               *string
	CoverColor            string
	CoverTextColor        string
	CoverImageURL         *string
	SpineWidth            int16
	Height                int16
	Tilt                  float32
	Position              int32
	Status                enum.PublicationStatus
	CreatedAt             time.Time
	UpdatedAt             time.Time
	PublishedAt           *time.Time
	HasUnpublishedChanges bool
}
