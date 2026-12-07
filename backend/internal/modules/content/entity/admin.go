package entity

import "time"

// VersionedSlug identifies the exact snapshot an admin reordered.
type VersionedSlug struct {
	Slug      string
	UpdatedAt time.Time
}
type AdminChapterSummary struct {
	Chapter Chapter
	Written bool
}
