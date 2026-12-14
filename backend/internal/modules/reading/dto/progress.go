// Package dto defines the JSON shapes of the reading endpoints.
package dto

import "time"

// Progress is one item of GET /api/v1/me/progress and the answer of
// PUT /api/v1/me/books/{slug}/progress.
type Progress struct {
	BookSlug     string    `json:"bookSlug"`
	BookTitle    string    `json:"bookTitle"`
	ChapterSlug  string    `json:"chapterSlug"`
	ChapterTitle string    `json:"chapterTitle"`
	BlockID      string    `json:"blockId"`
	Offset       int32     `json:"offset"`
	Percent      float64   `json:"percent"`
	UpdatedAt    time.Time `json:"updatedAt"` // encoded as an RFC 3339 string
}

// SaveProgressRequest is the body of PUT /api/v1/me/books/{slug}/progress.
//
// Offset and Percent are pointers so the service can tell "field missing" (nil)
// from "field sent as 0". A plain int64 would be 0 in both cases.
type SaveProgressRequest struct {
	ChapterSlug string   `json:"chapterSlug"`
	BlockID     string   `json:"blockId"`
	Offset      *int64   `json:"offset"`
	Percent     *float64 `json:"percent"`
}
