package service

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
)

// Controllers supply trusted reader identity. The service enforces published access policy.
type ContentService interface {
	ListBooks(context.Context) ([]dto.Book, error)
	GetBook(context.Context, string, entity.Reader) (dto.BookDetail, error)
	GetChapter(context.Context, string, string, entity.Reader) (dto.Chapter, error)
}
