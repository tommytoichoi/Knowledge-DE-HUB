package repository

import (
	"context"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
)

type CreateBookParams struct {
	Slug     string
	Title    string
	Position int32
	Status   enum.PublicationStatus
}

type CreateChapterParams struct {
	BookID   string
	Slug     string
	Title    string
	Level    *enum.Level
	Tags     []string
	BodyMD   string
	Position int32
	Status   enum.PublicationStatus
}

type ChapterLookup struct {
	BookID string
	Slug   string
}

// ContentRepository includes unrestricted reads for imports/admin workflows and
// Published reads for reader services. It does not authenticate or authorize callers.
type ContentRepository interface {
	ReaderEntitlement(context.Context, string) (entity.ReaderEntitlement, error)
	ListPublishedBookSummaries(context.Context) ([]entity.BookSummary, error)
	ListPublishedChapterSummaries(context.Context, string) ([]entity.ChapterSummary, error)
	CreateBook(context.Context, CreateBookParams) (entity.Book, error)
	GetBookBySlug(context.Context, string) (entity.Book, error)
	ListPublishedBooks(context.Context) ([]entity.Book, error)
	GetPublishedBookBySlug(context.Context, string) (entity.Book, error)
	CreateChapter(context.Context, CreateChapterParams) (entity.Chapter, error)
	GetChapterBySlug(context.Context, ChapterLookup) (entity.Chapter, error)
	ListPublishedChapters(context.Context, string) ([]entity.Chapter, error)
	GetPublishedChapterBySlug(context.Context, ChapterLookup) (entity.Chapter, error)
}
