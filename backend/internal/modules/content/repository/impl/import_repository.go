package impl

import (
	"context"
	"fmt"
	"github.com/jackc/pgx/v5"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/dbgen"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
	"reflect"
)

type ImportRepositoryImpl struct{ pool postgres.Beginner }

var _ repository.ImportRepository = (*ImportRepositoryImpl)(nil)

func NewImportRepository(pool postgres.Beginner) *ImportRepositoryImpl {
	return &ImportRepositoryImpl{pool: pool}
}

type importBook struct {
	book     entity.Book
	chapters []entity.Chapter
	save     bool
}

func (r *ImportRepositoryImpl) ImportCatalog(ctx context.Context, catalog entity.Catalog, options entity.ImportOptions) (entity.ImportReport, error) {
	report := entity.ImportReport{DryRun: options.DryRun, Changes: []entity.ImportChange{}}
	err := postgres.WithTx(ctx, r.pool, func(tx pgx.Tx) error {
		q := dbgen.New(tx)
		if err := q.LockContentImport(ctx); err != nil {
			return postgres.WrapError("lock import", err)
		}
		// Also serialize with admin writes: a missing row must stay missing between planning and insert.
		if _, err := tx.Exec(ctx, "LOCK TABLE books, chapters IN SHARE ROW EXCLUSIVE MODE"); err != nil {
			return postgres.WrapError("lock content tables", err)
		}
		bookRows, err := q.ListImportBooks(ctx)
		if err != nil {
			return err
		}
		chapterRows, err := q.ListImportChapters(ctx)
		if err != nil {
			return err
		}
		books := map[string]entity.Book{}
		bookSlugs := map[string]string{}
		chapters := map[string]entity.Chapter{}
		bookNext := int32(0)
		chapterNext := map[string]int32{}
		for _, row := range bookRows {
			b := bookEntity(row)
			books[b.Slug] = b
			bookSlugs[b.ID] = b.Slug
			if b.Position >= bookNext {
				bookNext = b.Position + 1
			}
		}
		for _, row := range chapterRows {
			c := chapterEntity(row)
			chapters[c.Slug] = c
			if c.Position >= chapterNext[c.BookID] {
				chapterNext[c.BookID] = c.Position + 1
			}
		}
		incomingBooks := map[string]bool{}
		incomingChapters := map[string]bool{}
		plan := []importBook{}
		record := func(kind, slug, action string) {
			report.Changes = append(report.Changes, entity.ImportChange{Entity: kind, Slug: slug, Action: action})
		}
		for _, item := range catalog.Books {
			b := item.Book
			old, exists := books[b.Slug]
			incomingBooks[b.Slug] = true
			if exists {
				b.ID = old.ID
				b.PreviewRatio = old.PreviewRatio
			}
			if !options.Overwrite {
				if exists {
					b = old
				} else {
					b.Position = bookNext
					bookNext++
				}
			}
			save := !exists || (options.Overwrite && !sameBook(old, b))
			action := "skip"
			if !exists {
				action = "insert"
			} else if save {
				action = "update"
			}
			record("book", b.Slug, action)
			next := chapterNext[b.ID]
			if !exists {
				next = 0
			}
			entry := importBook{book: b, save: save}
			for _, c := range item.Chapters {
				previous, found := chapters[c.Slug]
				incomingChapters[c.Slug] = true
				if found && bookSlugs[previous.BookID] != b.Slug {
					return fmt.Errorf("chapter %q already belongs to book %q: %w", c.Slug, bookSlugs[previous.BookID], apperr.ErrConflict)
				}
				c.BookID = b.ID
				if found {
					c.AccessLevel = previous.AccessLevel
				}
				if !options.Overwrite {
					if found {
						c = previous
					} else {
						c.Position = next
						next++
					}
				}
				action := "skip"
				if !found {
					action = "insert"
				} else if options.Overwrite && !sameChapter(previous, c) {
					action = "update"
				}
				record("chapter", c.Slug, action)
				if action != "skip" {
					entry.chapters = append(entry.chapters, c)
				}
			}
			// Keep DB-only chapters, following the imported chapters, in their current relative order.
			if options.Overwrite && exists {
				next = int32(len(item.Chapters))
				for _, row := range chapterRows {
					c := chapterEntity(row)
					if c.BookID == b.ID && !incomingChapters[c.Slug] {
						if c.Position != next {
							c.Position = next
							entry.chapters = append(entry.chapters, c)
							record("chapter", c.Slug, "reorder")
						}
						next++
					}
				}
			}
			plan = append(plan, entry)
		}
		if options.Overwrite {
			next := int32(len(catalog.Books))
			for _, row := range bookRows {
				b := bookEntity(row)
				if !incomingBooks[b.Slug] {
					if b.Position != next {
						b.Position = next
						plan = append(plan, importBook{book: b, save: true})
						record("book", b.Slug, "reorder")
					}
					next++
				}
			}
		}
		if options.DryRun {
			return nil
		}
		for _, item := range plan {
			b := item.book
			if item.save {
				row, err := q.SaveImportedBook(ctx, dbgen.SaveImportedBookParams{Slug: b.Slug, Title: b.Title, Subtitle: b.Subtitle, Eyebrow: b.Eyebrow, CoverColor: b.CoverColor, CoverTextColor: b.CoverTextColor, CoverImageUrl: b.CoverImageURL, SpineWidth: b.SpineWidth, Height: b.Height, Tilt: b.Tilt, Position: b.Position, Status: string(b.Status)})
				if err != nil {
					return postgres.WrapError("save imported book", err)
				}
				b = bookEntity(dbgen.Book(row))
			}
			for _, c := range item.chapters {
				id, err := postgres.UUID(b.ID)
				if err != nil {
					return err
				}
				var level *string
				if c.Level != nil {
					value := string(*c.Level)
					level = &value
				}
				_, err = q.SaveImportedChapter(ctx, dbgen.SaveImportedChapterParams{BookID: id, Slug: c.Slug, Title: c.Title, Level: level, Tags: c.Tags, BodyMd: c.BodyMD, Position: c.Position, Status: string(c.Status)})
				if err != nil {
					return postgres.WrapError("save imported chapter", err)
				}
			}
		}
		return nil
	})
	return report, err
}
func sameBook(a, b entity.Book) bool {
	a.ID = ""
	b.ID = ""
	a.CreatedAt = b.CreatedAt
	a.UpdatedAt = b.UpdatedAt
	return reflect.DeepEqual(a, b)
}
func sameChapter(a, b entity.Chapter) bool {
	a.ID = ""
	b.ID = ""
	a.CreatedAt = b.CreatedAt
	a.UpdatedAt = b.UpdatedAt
	return reflect.DeepEqual(a, b)
}
