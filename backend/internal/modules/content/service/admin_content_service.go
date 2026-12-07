package service

import (
	"context"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
)

type AdminContentService interface {
	ListBooks(context.Context, string) ([]dto.AdminBook, error)
	GetBook(context.Context, string) (dto.AdminBookDetail, error)
	GetChapter(context.Context, string, string) (dto.AdminChapter, error)
	CreateBook(context.Context, string, dto.CreateAdminBook) (dto.AdminBookDetail, error)
	UpdateBook(context.Context, string, string, dto.PatchAdminBook) (dto.AdminBookDetail, error)
	DeleteBook(context.Context, string, string, dto.ContentVersion, bool) error
	CreateChapter(context.Context, string, string, dto.CreateAdminChapter) (dto.AdminChapter, error)
	UpdateChapter(context.Context, string, string, string, dto.PatchAdminChapter) (dto.AdminChapter, error)
	DeleteChapter(context.Context, string, string, string, dto.ContentVersion, bool) error
	ReorderBooks(context.Context, string, dto.ReorderContent) ([]dto.AdminBook, error)
	ReorderChapters(context.Context, string, string, dto.ReorderContent) (dto.AdminBookDetail, error)
}
