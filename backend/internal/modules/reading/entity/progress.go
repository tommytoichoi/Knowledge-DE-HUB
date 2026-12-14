// Package entity holds the reading module's domain types.
package entity

import "time"

// Progress is where one learner last stopped in one book. The position is a content
// anchor (chapter + block + character offset), never a page number, so it still
// points at the same sentence after the font size or the window changes.
type Progress struct {
	BookSlug     string
	BookTitle    string
	ChapterSlug  string
	ChapterTitle string
	BlockID      string  // id of the paragraph/heading/code block inside the chapter
	Offset       int32   // character offset inside that block
	Percent      float64 // how far through the book, 0–100
	UpdatedAt    time.Time
}
