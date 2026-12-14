package dto

import "time"

type Book struct {
	PreviewRatio   float64 `json:"previewRatio"`
	Slug           string  `json:"slug"`
	Title          string  `json:"title"`
	Subtitle       *string `json:"subtitle,omitempty"`
	Eyebrow        *string `json:"eyebrow,omitempty"`
	CoverColor     string  `json:"coverColor"`
	CoverTextColor string  `json:"coverTextColor"`
	CoverImageURL  *string `json:"coverImageUrl,omitempty"`
	SpineWidth     int16   `json:"spineWidth"`
	Height         int16   `json:"height"`
	Tilt           float32 `json:"tilt"`
	ChapterCount   int32   `json:"chapterCount"`
	WrittenCount   int32   `json:"writtenCount"`
}
type ChapterSummary struct {
	AccessLevel string        `json:"accessLevel"`
	Access      ReadingAccess `json:"access"`
	Slug        string        `json:"slug"`
	Title       string        `json:"title"`
	Written     bool          `json:"written"`
}
type BookDetail struct {
	Book
	Chapters []ChapterSummary `json:"chapters"`
}
type Chapter struct {
	AccessLevel string        `json:"accessLevel"`
	Access      ReadingAccess `json:"access"`
	Slug        string        `json:"slug"`
	Title       string        `json:"title"`
	Level       *string       `json:"level,omitempty"`
	Tags        []string      `json:"tags"`
	BodyMD      string        `json:"bodyMd"`
	UpdatedAt   time.Time     `json:"updatedAt"`
}

// ReadingAccess is decided on the server. A locked response never includes restricted Markdown.
type ReadingAccess struct {
	Locked  bool   `json:"locked"`
	Reason  string `json:"reason,omitempty"`
	Plan    string `json:"plan,omitempty"`
	Preview bool   `json:"preview,omitempty"`
}
