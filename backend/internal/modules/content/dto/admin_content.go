package dto

import (
	"encoding/json"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"time"
)

// Field distinguishes omitted PATCH fields from explicit JSON null (clear nullable fields).
type Field[T any] struct {
	Present bool
	Value   *T
}

func (f *Field[T]) UnmarshalJSON(data []byte) error {
	f.Present = true
	return json.Unmarshal(data, &f.Value)
}

type AdminBook struct {
	PublishedAt           *time.Time `json:"publishedAt,omitempty"`
	HasUnpublishedChanges bool       `json:"hasUnpublishedChanges"`
	Book
	ID        string                 `json:"id"`
	Position  int32                  `json:"position"`
	Status    enum.PublicationStatus `json:"status"`
	UpdatedAt time.Time              `json:"updatedAt"`
}
type AdminChapterSummary struct {
	AccessLevel           enum.AccessLevel       `json:"accessLevel"`
	PublishedAt           *time.Time             `json:"publishedAt,omitempty"`
	HasUnpublishedChanges bool                   `json:"hasUnpublishedChanges"`
	ID                    string                 `json:"id"`
	Slug                  string                 `json:"slug"`
	Title                 string                 `json:"title"`
	Position              int32                  `json:"position"`
	Status                enum.PublicationStatus `json:"status"`
	UpdatedAt             time.Time              `json:"updatedAt"`
	Written               bool                   `json:"written"`
}
type AdminBookDetail struct {
	AdminBook
	Chapters []AdminChapterSummary `json:"chapters"`
}
type AdminChapter struct {
	PublishedAt           *time.Time `json:"publishedAt,omitempty"`
	HasUnpublishedChanges bool       `json:"hasUnpublishedChanges"`
	Chapter
	ID       string                 `json:"id"`
	Position int32                  `json:"position"`
	Status   enum.PublicationStatus `json:"status"`
}
type CreateAdminBook struct {
	PreviewRatio *float64 `json:"previewRatio"`
	Slug         string   `json:"slug"`
	Title        string   `json:"title"`
	Subtitle     *string  `json:"subtitle"`
	Eyebrow      *string  `json:"eyebrow"`
}
type PatchAdminBook struct {
	PreviewRatio   Field[float64]                `json:"previewRatio"`
	UpdatedAt      time.Time                     `json:"updatedAt"`
	Slug           Field[string]                 `json:"slug"`
	Title          Field[string]                 `json:"title"`
	Subtitle       Field[string]                 `json:"subtitle"`
	Eyebrow        Field[string]                 `json:"eyebrow"`
	Status         Field[enum.PublicationStatus] `json:"status"`
	CoverColor     Field[string]                 `json:"coverColor"`
	CoverTextColor Field[string]                 `json:"coverTextColor"`
	CoverImageURL  Field[string]                 `json:"coverImageUrl"`
	SpineWidth     Field[int16]                  `json:"spineWidth"`
	Height         Field[int16]                  `json:"height"`
	Tilt           Field[float32]                `json:"tilt"`
}
type CreateAdminChapter struct {
	AccessLevel *enum.AccessLevel `json:"accessLevel"`
	UpdatedAt   time.Time         `json:"updatedAt"` // parent book version guards a stale chapter list
	Slug        string            `json:"slug"`
	Title       string            `json:"title"`
	Level       *enum.Level       `json:"level"`
	Tags        []string          `json:"tags"`
	BodyMD      string            `json:"bodyMd"`
}
type PatchAdminChapter struct {
	AccessLevel Field[enum.AccessLevel]       `json:"accessLevel"`
	UpdatedAt   time.Time                     `json:"updatedAt"`
	Slug        Field[string]                 `json:"slug"`
	Title       Field[string]                 `json:"title"`
	Level       Field[enum.Level]             `json:"level"`
	Tags        Field[[]string]               `json:"tags"`
	BodyMD      Field[string]                 `json:"bodyMd"`
	Status      Field[enum.PublicationStatus] `json:"status"`
}
type ContentVersion struct {
	UpdatedAt time.Time `json:"updatedAt"`
}
type OrderItem struct {
	Slug      string    `json:"slug"`
	UpdatedAt time.Time `json:"updatedAt"`
}
type ReorderContent struct {
	UpdatedAt time.Time   `json:"updatedAt"`
	Items     []OrderItem `json:"items"`
}
