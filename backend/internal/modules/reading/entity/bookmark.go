package entity

import "time"

// Bookmark is the one ribbon a learner keeps in one book. It uses the same kind of
// content anchor as Progress, but it is a separate record: Progress follows the
// reader automatically, a Bookmark only moves when the reader places it.
type Bookmark struct {
	BookSlug     string
	ChapterSlug  string
	ChapterTitle string
	BlockID      string // id of the paragraph/heading/code block inside the chapter
	Offset       int32  // character offset inside that block
	UpdatedAt    time.Time
}
