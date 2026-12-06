package impl_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/apperr"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/enum"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	contentimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
)

func TestContentVisibilityAndScope(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	store := contentimpl.New(pool)
	empty, err := store.ListPublishedBooks(ctx)
	if err != nil || empty == nil || len(empty) != 0 {
		t.Fatalf("empty shelf should return an empty slice, got %v, %v", empty, err)
	}
	createBook := func(slug string, status enum.PublicationStatus, position int32) entity.Book {
		t.Helper()
		book, err := store.CreateBook(ctx, repository.CreateBookParams{Slug: slug, Title: slug, Status: status, Position: position})
		if err != nil {
			t.Fatal(err)
		}
		return book
	}
	// Insert out of position order to check the SQL ORDER BY.
	second := createBook("second", "published", 2)
	first := createBook("first", "published", 1)
	draft := createBook("draft", "draft", 3)
	books, err := store.ListPublishedBooks(ctx)
	if err != nil || len(books) != 2 || books[0].ID != first.ID || books[1].ID != second.ID {
		t.Fatalf("published shelf order/filter incorrect: %v, err=%v", books, err)
	}
	if _, err := store.GetPublishedBookBySlug(ctx, first.Slug); err != nil {
		t.Fatal(err)
	}
	if _, err := store.GetBookBySlug(ctx, draft.Slug); err != nil {
		t.Fatalf("unrestricted lookup should include drafts: %v", err)
	}
	for _, slug := range []string{draft.Slug, "missing"} {
		if _, err := store.GetPublishedBookBySlug(ctx, slug); !errors.Is(err, apperr.ErrNotFound) {
			t.Fatalf("published book %q should be not found, got %v", slug, err)
		}
	}
	createChapter := func(book entity.Book, slug string, status enum.PublicationStatus, position int32, tags []string) entity.Chapter {
		t.Helper()
		chapter, err := store.CreateChapter(ctx, repository.CreateChapterParams{
			BookID: book.ID, Slug: slug, Title: slug, BodyMD: "## Data\n\nSome **Markdown**.",
			Tags: tags, Position: position, Status: status,
		})
		if err != nil {
			t.Fatal(err)
		}
		return chapter
	}
	c2 := createChapter(first, "chapter-two", "published", 2, nil)
	c1 := createChapter(first, "chapter-one", "published", 1, []string{"sql", "oltp"})
	hidden := createChapter(first, "draft-chapter", "draft", 3, nil)
	parentHidden := createChapter(draft, "published-in-draft", "published", 1, nil)
	chapters, err := store.ListPublishedChapters(ctx, first.ID)
	if err != nil || len(chapters) != 2 || chapters[0].ID != c1.ID || chapters[1].ID != c2.ID {
		t.Fatalf("published chapter order/filter incorrect: %v, err=%v", chapters, err)
	}
	got, err := store.GetPublishedChapterBySlug(ctx, repository.ChapterLookup{BookID: first.ID, Slug: c1.Slug})
	if err != nil || got.BodyMD != c1.BodyMD || !slices.Equal(got.Tags, c1.Tags) || got.Level != nil {
		t.Fatalf("chapter content, tags or nullable level changed: %v, err=%v", got, err)
	}
	if c2.Tags == nil || len(c2.Tags) != 0 {
		t.Fatal("nil input tags should be persisted as an empty array")
	}
	for _, tc := range []repository.ChapterLookup{
		{BookID: first.ID, Slug: hidden.Slug},
		{BookID: draft.ID, Slug: parentHidden.Slug},
		{BookID: second.ID, Slug: c1.Slug}, // a slug must belong to the requested book
		{BookID: first.ID, Slug: "missing"},
	} {
		if _, err := store.GetPublishedChapterBySlug(ctx, tc); !errors.Is(err, apperr.ErrNotFound) {
			t.Fatalf("locked/missing chapter %q should be not found, got %v", tc.Slug, err)
		}
	}
	chapters, err = store.ListPublishedChapters(ctx, draft.ID)
	if err != nil || len(chapters) != 0 {
		t.Fatalf("draft book leaked chapters: %v, err=%v", chapters, err)
	}
	if _, err := store.GetChapterBySlug(ctx, repository.ChapterLookup{BookID: first.ID, Slug: hidden.Slug}); err != nil {
		t.Fatalf("unrestricted lookup should include draft chapter: %v", err)
	}
	if _, err := store.GetChapterBySlug(ctx, repository.ChapterLookup{BookID: second.ID, Slug: c1.Slug}); !errors.Is(err, apperr.ErrNotFound) {
		t.Fatalf("unrestricted lookup must still respect book scope: %v", err)
	}
	// The new mapping boundary must preserve nullable fields and enum values too.
	if _, err := pool.Exec(ctx, `UPDATE books SET subtitle = 'Data systems', eyebrow = 'Vol. 1',
		cover_image_url = 'https://example.com/cover.png' WHERE id = $1`, first.ID); err != nil {
		t.Fatal(err)
	}
	mappedBook, err := store.GetBookBySlug(ctx, first.Slug)
	if err != nil || mappedBook.Subtitle == nil || *mappedBook.Subtitle != "Data systems" ||
		mappedBook.Eyebrow == nil || *mappedBook.Eyebrow != "Vol. 1" ||
		mappedBook.CoverImageURL == nil || *mappedBook.CoverImageURL != "https://example.com/cover.png" ||
		mappedBook.CreatedAt.IsZero() || mappedBook.Status != enum.StatusPublished {
		t.Fatalf("book mapping lost optional fields, timestamps or status: %+v, err=%v", mappedBook, err)
	}
	level := enum.LevelIntermediate
	withLevel, err := store.CreateChapter(ctx, repository.CreateChapterParams{
		BookID: second.ID, Slug: "typed-level", Title: "Typed level", Level: &level,
		BodyMD: "Text", Position: 1, Status: enum.StatusPublished,
	})
	if err != nil {
		t.Fatal(err)
	}
	mappedChapter, err := store.GetChapterBySlug(ctx, repository.ChapterLookup{BookID: second.ID, Slug: withLevel.Slug})
	if err != nil || mappedChapter.Level == nil || *mappedChapter.Level != level || mappedChapter.BookID != second.ID || mappedChapter.CreatedAt.IsZero() {
		t.Fatalf("chapter mapping lost level, book id or timestamp: %+v, err=%v", mappedChapter, err)
	}
}
