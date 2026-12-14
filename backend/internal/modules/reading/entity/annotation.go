package entity

import "time"

// Annotation is one highlight a learner made in a chapter, with an optional note.
// The range runs from the start anchor to the end anchor (block id + character
// offset). Quote is the text that was selected: the reader uses it to find the
// passage again when the chapter was edited and the offsets no longer fit.
type Annotation struct {
	ID           string
	BookSlug     string
	ChapterSlug  string
	ChapterTitle string
	StartBlockID string
	StartOffset  int32
	EndBlockID   string
	EndOffset    int32
	Quote        string
	Color        string // yellow | green | blue | pink
	Note         string // "" = a highlight without a note
	CreatedAt    time.Time
	UpdatedAt    time.Time
}
