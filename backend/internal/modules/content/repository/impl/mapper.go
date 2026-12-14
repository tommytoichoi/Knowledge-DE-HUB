package impl

import (
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
)

func bookEntity(row dbgen.Book) entity.Book {
	return entity.Book{
		PreviewRatio: row.PreviewRatio, ID: postgres.UUIDString(row.ID), Slug: row.Slug, Title: row.Title,
		Subtitle: row.Subtitle, Eyebrow: row.Eyebrow, CoverColor: row.CoverColor,
		CoverTextColor: row.CoverTextColor, CoverImageURL: row.CoverImageUrl,
		SpineWidth: row.SpineWidth, Height: row.Height, Tilt: row.Tilt,
		Position: row.Position, Status: enum.PublicationStatus(row.Status),
		CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
	}
}

func chapterEntity(row dbgen.Chapter) entity.Chapter {
	var level *enum.Level
	if row.Level != nil {
		value := enum.Level(*row.Level)
		level = &value
	}
	return entity.Chapter{
		AccessLevel: enum.AccessLevel(row.AccessLevel), ID: postgres.UUIDString(row.ID), BookID: postgres.UUIDString(row.BookID),
		Slug: row.Slug, Title: row.Title, Level: level, Tags: row.Tags, BodyMD: row.BodyMd,
		Position: row.Position, Status: enum.PublicationStatus(row.Status),
		CreatedAt: row.CreatedAt.Time, UpdatedAt: row.UpdatedAt.Time,
	}
}
