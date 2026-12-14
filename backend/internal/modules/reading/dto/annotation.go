package dto

import "time"

// Annotation is one item of GET /api/v1/me/annotations and the answer of POST and PATCH.
type Annotation struct {
	ID           string    `json:"id"`
	BookSlug     string    `json:"bookSlug"`
	ChapterSlug  string    `json:"chapterSlug"`
	ChapterTitle string    `json:"chapterTitle"`
	StartBlockID string    `json:"startBlockId"`
	StartOffset  int32     `json:"startOffset"`
	EndBlockID   string    `json:"endBlockId"`
	EndOffset    int32     `json:"endOffset"`
	Quote        string    `json:"quote"`
	Color        string    `json:"color"`
	Note         string    `json:"note"`
	CreatedAt    time.Time `json:"createdAt"` // encoded as an RFC 3339 string
	UpdatedAt    time.Time `json:"updatedAt"`
}

// CreateAnnotationRequest is the body of POST /api/v1/me/annotations.
//
// The offsets are pointers so a missing field (nil) can be told apart from 0.
// Note is a plain string: leaving it out and sending "" mean the same thing.
type CreateAnnotationRequest struct {
	BookSlug     string `json:"bookSlug"`
	ChapterSlug  string `json:"chapterSlug"`
	StartBlockID string `json:"startBlockId"`
	StartOffset  *int64 `json:"startOffset"`
	EndBlockID   string `json:"endBlockId"`
	EndOffset    *int64 `json:"endOffset"`
	Quote        string `json:"quote"`
	Color        string `json:"color"`
	Note         string `json:"note"`
}

// UpdateAnnotationRequest is the body of PATCH /api/v1/me/annotations/{id}.
//
// PATCH changes only the fields that are present, so both are pointers: nil means
// "not sent, keep the stored value". A pointer to "" is a real value: it clears the note.
type UpdateAnnotationRequest struct {
	Color *string `json:"color"`
	Note  *string `json:"note"`
}
