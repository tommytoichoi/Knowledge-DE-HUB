package service

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
)

// Controllers mount this read service behind RequireUser; guest preview is ACC-02.
type ContentService interface {
	ListBooks(context.Context) ([]dto.Book, error)
	GetBook(context.Context, string) (dto.BookDetail, error)
	GetChapter(context.Context, string, string) (dto.Chapter, error)
}
