package dto

import "time"

type ChapterRevisionSummary struct {
	ID         string    `json:"id"`
	Title      string    `json:"title"`
	AuthorName *string   `json:"authorName"`
	Kind       string    `json:"kind"`
	CreatedAt  time.Time `json:"createdAt"`
}
type ChapterRevision struct {
	AccessLevel string `json:"accessLevel"`
	ChapterRevisionSummary
	Level  *string  `json:"level"`
	Tags   []string `json:"tags"`
	BodyMD string   `json:"bodyMd"`
}
type ChapterRevisionPage struct {
	Items      []ChapterRevisionSummary `json:"items"`
	NextOffset *int                     `json:"nextOffset"`
}
