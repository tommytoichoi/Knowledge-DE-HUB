package entity

import "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/reading/enum"

// Event is one analytics fact. It carries ids and a duration only: no reader
// content and no personal text.
type Event struct {
	BookSlug    string
	ChapterSlug string // empty for a book-level event
	Kind        enum.EventKind
	Seconds     int32
}

// EventBatch is what one browser sends in one request.
type EventBatch struct {
	UserID string // from the session; empty for a guest. Never taken from the request body.
	AnonID string // random id the browser keeps, so guest events can be grouped
	Events []Event
}
