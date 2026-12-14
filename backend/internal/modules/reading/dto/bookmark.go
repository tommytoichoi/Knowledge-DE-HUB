package dto

import "time"

// Bookmark is the answer of GET and PUT /api/v1/me/books/{slug}/bookmark.
type Bookmark struct {
	BookSlug     string    `json:"bookSlug"`
	ChapterSlug  string    `json:"chapterSlug"`
	ChapterTitle string    `json:"chapterTitle"`
	BlockID      string    `json:"blockId"`
	Offset       int32     `json:"offset"`
	UpdatedAt    time.Time `json:"updatedAt"` // encoded as an RFC 3339 string
}

// SaveBookmarkRequest is the body of PUT /api/v1/me/books/{slug}/bookmark.
//
// Offset is a pointer for the same reason as in SaveProgressRequest: nil means the
// field was missing, which a plain int64 could not tell apart from 0.
type SaveBookmarkRequest struct {
	ChapterSlug string `json:"chapterSlug"`
	BlockID     string `json:"blockId"`
	Offset      *int64 `json:"offset"`
}
