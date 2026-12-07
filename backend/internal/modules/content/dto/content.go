package dto

import "time"

type Book struct {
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
	Slug    string `json:"slug"`
	Title   string `json:"title"`
	Written bool   `json:"written"`
}
type BookDetail struct {
	Book
	Chapters []ChapterSummary `json:"chapters"`
}
type Chapter struct {
	Slug      string    `json:"slug"`
	Title     string    `json:"title"`
	Level     *string   `json:"level,omitempty"`
	Tags      []string  `json:"tags"`
	BodyMD    string    `json:"bodyMd"`
	UpdatedAt time.Time `json:"updatedAt"`
}
