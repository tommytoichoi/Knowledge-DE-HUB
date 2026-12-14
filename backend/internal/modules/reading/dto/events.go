package dto

// EventBatch is the body of POST /api/v1/events. There is deliberately no user id
// field: the server takes the user from the session cookie.
type EventBatch struct {
	AnonID string  `json:"anonId"`
	Events []Event `json:"events"`
}

type Event struct {
	BookSlug    string `json:"bookSlug"`
	ChapterSlug string `json:"chapterSlug"` // may be empty or omitted for a book-level event
	Kind        string `json:"kind"`        // open | page | complete
	Seconds     int64  `json:"seconds"`
}
