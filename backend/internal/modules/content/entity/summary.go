package entity

import "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"

type BookSummary struct {
	Book         Book
	ChapterCount int32
	WrittenCount int32
}
type ChapterSummary struct {
	AccessLevel enum.AccessLevel
	Slug        string
	Title       string
	Written     bool
}
