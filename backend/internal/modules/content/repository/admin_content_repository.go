package repository

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"time"
)

type AdminContentRepository interface {
	SetBookPublication(context.Context, string, string, time.Time, bool) error
	SetChapterPublication(context.Context, string, string, string, time.Time, bool) error
	ListBooks(context.Context, string) ([]entity.BookSummary, error)
	GetBook(context.Context, string) (entity.Book, error)
	ListChapters(context.Context, string) ([]entity.AdminChapterSummary, error)
	GetChapter(context.Context, ChapterLookup) (entity.Chapter, error)
	CreateBook(context.Context, string, entity.Book) (entity.Book, error)
	UpdateBook(context.Context, string, string, time.Time, entity.Book) (entity.Book, error)
	DeleteBook(context.Context, string, string, time.Time) error
	CreateChapter(context.Context, string, string, time.Time, entity.Chapter) (entity.Chapter, error)
	UpdateChapter(context.Context, string, string, string, time.Time, entity.Chapter) (entity.Chapter, error)
	DeleteChapter(context.Context, string, string, string, time.Time) error
	ReorderBooks(context.Context, string, []entity.VersionedSlug) error
	ReorderChapters(context.Context, string, string, time.Time, []entity.VersionedSlug) error
}
