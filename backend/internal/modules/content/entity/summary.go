package entity

type BookSummary struct {
	Book         Book
	ChapterCount int32
	WrittenCount int32
}
type ChapterSummary struct {
	Slug    string
	Title   string
	Written bool
}
