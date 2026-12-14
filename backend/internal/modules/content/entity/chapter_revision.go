package entity

import "time"

// ChapterRevision is an immutable content snapshot; restoring it changes only the draft.
type ChapterRevision struct {
	AccessLevel string

	ID         string
	Title      string
	Level      *string
	Tags       []string
	BodyMD     string
	AuthorName *string
	Kind       string
	CreatedAt  time.Time
}
