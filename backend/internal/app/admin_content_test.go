package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"testing"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
	authdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	userrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	userimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/platform/postgres"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
	"golang.org/x/crypto/bcrypt"
)

func decodeAdmin[T any](t *testing.T, w *httptest.ResponseRecorder) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(w.Body.Bytes(), &value); err != nil {
		t.Fatal(err, w.Body.String())
	}
	return value
}
func TestAdminContentMainFlow(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx := context.Background()
	hash, err := bcrypt.GenerateFromPassword([]byte("fixture-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	hashed := string(hash)
	for _, role := range []enum.Role{enum.RoleAdmin, enum.RoleUser} {
		if _, err := userimpl.New(pool).Create(ctx, userrepo.CreateUserParams{Email: string(role) + "@example.com", Name: string(role), Role: role, PasswordHash: &hashed}); err != nil {
			t.Fatal(err)
		}
	}
	auth, err := app.NewAuthService(pool)
	if err != nil {
		t.Fatal(err)
	}
	router := app.NewRouter(app.Deps{DB: pool, Auth: auth, Content: app.NewContentService(pool), AdminContent: app.NewAdminContentService(pool)})
	login := func(role string) *http.Cookie {
		t.Helper()
		w := authRequest(t, router, "POST", "/api/v1/auth/login", authdto.LoginRequest{Email: role + "@example.com", Password: "fixture-password"}, nil, nil)
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		return w.Result().Cookies()[0]
	}
	admin, reader := login("admin"), login("user")
	request := func(method, path string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := authRequest(t, router, method, path, body, admin, nil)
		if w.Code != want {
			t.Fatalf("%s %s: got %d want %d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	const root = "/api/v1/admin/books"
	t.Run("admin endpoints reject guests and learners before reading bodies", func(t *testing.T) {
		for _, item := range []struct{ method, path string }{{"GET", root}, {"POST", root}, {"PATCH", root + "/x"}, {"DELETE", root + "/x"}, {"PUT", root + "/reorder"}, {"POST", root + "/x/chapters"}, {"GET", root + "/x/chapters/y"}, {"PATCH", root + "/x/chapters/y"}, {"DELETE", root + "/x/chapters/y"}, {"PUT", root + "/x/chapters/reorder"}, {"GET", root + "/x/chapters/y/revisions"}, {"GET", root + "/x/chapters/y/revisions/z"}, {"POST", root + "/x/chapters/y/revisions/z/restore"}} {
			for _, tc := range []struct {
				cookie *http.Cookie
				code   int
			}{{nil, 401}, {reader, 403}} {
				w := authRequest(t, router, item.method, item.path, nil, tc.cookie, nil)
				if w.Code != tc.code {
					t.Fatalf("%s %s got %d", item.method, item.path, w.Code)
				}
			}
		}
	})
	book := decodeAdmin[dto.AdminBookDetail](t, request("POST", root, map[string]any{"slug": "new-book", "title": "New Book", "subtitle": "Remove me"}, 201))
	if book.Status != "draft" || len(book.Chapters) != 0 {
		t.Fatal("book not created as draft")
	}
	chapter := decodeAdmin[dto.AdminChapter](t, request("POST", root+"/new-book/chapters", map[string]any{"updatedAt": book.UpdatedAt, "slug": "new-chapter", "title": "New Chapter", "tags": []string{"sql"}, "bodyMd": "# New Chapter\n\nLearner-visible content."}, 201))
	if chapter.Status != "draft" {
		t.Fatal("chapter not created as draft")
	}
	book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
	// Null clears nullable fields; omitted title and other metadata stay intact.
	book = decodeAdmin[dto.AdminBookDetail](t, request("PATCH", root+"/new-book", map[string]any{"updatedAt": book.UpdatedAt, "subtitle": nil}, 200))
	if book.Subtitle != nil || book.Title != "New Book" {
		t.Fatal("PATCH null/omitted semantics broken")
	}
	request("PATCH", root+"/new-book", map[string]any{"updatedAt": book.UpdatedAt, "title": nil}, 422)
	chapter = decodeAdmin[dto.AdminChapter](t, request("POST", root+"/new-book/chapters/new-chapter/publish", map[string]any{"updatedAt": chapter.UpdatedAt}, 200))
	if w := authRequest(t, router, "GET", "/api/v1/books/new-book/chapters/new-chapter", nil, reader, nil); w.Code != 404 {
		t.Fatal("chapter of a draft book leaked")
	}
	book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
	book = decodeAdmin[dto.AdminBookDetail](t, request("POST", root+"/new-book/publish", map[string]any{"updatedAt": book.UpdatedAt}, 200))
	w := authRequest(t, router, "GET", "/api/v1/books/new-book/chapters/new-chapter", nil, reader, nil)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "Learner-visible content") {
		t.Fatal("published content missing")
	}
	t.Run("drafts stay private until explicit publication", func(t *testing.T) {
		request("PATCH", root+"/new-book/chapters/new-chapter", map[string]any{"updatedAt": chapter.UpdatedAt, "status": "published", "bodyMd": "MUST_NOT_LEAK"}, 422)
		before := decodeAdmin[dto.Chapter](t, authRequest(t, router, "GET", "/api/v1/books/new-book/chapters/new-chapter", nil, reader, nil))
		stale := chapter.UpdatedAt
		chapter = decodeAdmin[dto.AdminChapter](t, request("PATCH", root+"/new-book/chapters/new-chapter", map[string]any{"updatedAt": chapter.UpdatedAt, "title": "Saved private draft", "bodyMd": "PRIVATE_DRAFT_SENTINEL", "level": "advanced", "tags": []string{"private"}}, 200))
		if !chapter.HasUnpublishedChanges || chapter.Status != "published" {
			t.Fatal("saving a draft changed publication visibility")
		}
		live := decodeAdmin[dto.Chapter](t, authRequest(t, router, "GET", "/api/v1/books/new-book/chapters/new-chapter", nil, reader, nil))
		if live.BodyMD != before.BodyMD || live.Title != before.Title || !live.UpdatedAt.Equal(before.UpdatedAt) {
			t.Fatal("saved draft leaked to learner")
		}
		book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
		book = decodeAdmin[dto.AdminBookDetail](t, request("PATCH", root+"/new-book", map[string]any{"updatedAt": book.UpdatedAt, "title": "Private cover title", "coverColor": "#FFFFFF", "coverTextColor": "#111111"}, 200))
		publicBook := decodeAdmin[dto.BookDetail](t, authRequest(t, router, "GET", "/api/v1/books/new-book", nil, reader, nil))
		if publicBook.Title == book.Title || publicBook.CoverColor == book.CoverColor {
			t.Fatal("draft cover metadata leaked")
		}
		request("POST", root+"/new-book/chapters/new-chapter/publish", map[string]any{"updatedAt": stale}, 409)
		chapter = decodeAdmin[dto.AdminChapter](t, request("POST", root+"/new-book/chapters/new-chapter/publish", map[string]any{"updatedAt": chapter.UpdatedAt}, 200))
		live = decodeAdmin[dto.Chapter](t, authRequest(t, router, "GET", "/api/v1/books/new-book/chapters/new-chapter", nil, reader, nil))
		if live.BodyMD != "PRIVATE_DRAFT_SENTINEL" || chapter.HasUnpublishedChanges {
			t.Fatal("publish did not release saved chapter")
		}
		// Publishing a chapter does not publish a pending book-cover draft.
		publicBook = decodeAdmin[dto.BookDetail](t, authRequest(t, router, "GET", "/api/v1/books/new-book", nil, reader, nil))
		if publicBook.Title == "Private cover title" {
			t.Fatal("chapter publish released unrelated book draft")
		}
		book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
		book = decodeAdmin[dto.AdminBookDetail](t, request("POST", root+"/new-book/publish", map[string]any{"updatedAt": book.UpdatedAt}, 200))
		publicBook = decodeAdmin[dto.BookDetail](t, authRequest(t, router, "GET", "/api/v1/books/new-book", nil, reader, nil))
		if publicBook.Title != book.Title || publicBook.CoverColor != book.CoverColor || book.HasUnpublishedChanges {
			t.Fatal("book publication failed")
		}
	})
	t.Run("revision history and versioned restore never publish a draft", func(t *testing.T) {
		path := root + "/new-book/chapters/new-chapter"
		history := decodeAdmin[dto.ChapterRevisionPage](t, request("GET", path+"/revisions", nil, 200))
		if len(history.Items) != 2 || history.Items[0].AuthorName == nil || *history.Items[0].AuthorName != "admin" {
			t.Fatalf("missing publish history/actor: %+v", history)
		}
		old := history.Items[1]
		original := decodeAdmin[dto.ChapterRevision](t, request("GET", path+"/revisions/"+old.ID, nil, 200))
		if !strings.Contains(original.BodyMD, "Learner-visible content") {
			t.Fatal("revision did not preserve original content")
		}
		live := decodeAdmin[dto.Chapter](t, authRequest(t, router, "GET", "/api/v1/books/new-book/chapters/new-chapter", nil, reader, nil))
		chapter = decodeAdmin[dto.AdminChapter](t, request("PATCH", path, map[string]any{"updatedAt": chapter.UpdatedAt, "bodyMd": "AUTOSAVED_PRIVATE_COPY"}, 200))
		unchanged := decodeAdmin[dto.ChapterRevisionPage](t, request("GET", path+"/revisions", nil, 200))
		if len(unchanged.Items) != 2 {
			t.Fatal("draft saves should not flood publication history")
		}
		stale := chapter.UpdatedAt
		chapter = decodeAdmin[dto.AdminChapter](t, request("POST", path+"/revisions/"+old.ID+"/restore", map[string]any{"updatedAt": chapter.UpdatedAt}, 200))
		if chapter.BodyMD != original.BodyMD || chapter.Title != original.Title || !chapter.HasUnpublishedChanges || chapter.Status != "published" {
			t.Fatal("restore must update draft only")
		}
		after := decodeAdmin[dto.Chapter](t, authRequest(t, router, "GET", "/api/v1/books/new-book/chapters/new-chapter", nil, reader, nil))
		if after.BodyMD != live.BodyMD || !after.UpdatedAt.Equal(live.UpdatedAt) {
			t.Fatal("restored draft leaked to learner")
		}
		request("POST", path+"/revisions/"+old.ID+"/restore", map[string]any{"updatedAt": stale}, 409)
		history = decodeAdmin[dto.ChapterRevisionPage](t, request("GET", path+"/revisions", nil, 200))
		if len(history.Items) != 3 || history.Items[0].Kind != "restored" {
			t.Fatal("restore snapshot missing")
		}
		request("GET", path+"/revisions?offset=-1", nil, 422)
		request("GET", path+"/revisions?offset=bad", nil, 422)
		request("GET", path+"/revisions/not-a-uuid", nil, 404)
		var audits int
		if err := pool.QueryRow(ctx, "SELECT count(*) FROM audit_log WHERE action='chapter.restore' AND details->>'revisionId'=$1", old.ID).Scan(&audits); err != nil || audits != 1 {
			t.Fatal("restore audit missing", err)
		}
	})
	t.Run("duplicate slug and cross-book access cannot mutate another chapter", func(t *testing.T) {
		request("POST", root, map[string]any{"slug": "new-book", "title": "Duplicate"}, 409)
		other := decodeAdmin[dto.AdminBookDetail](t, request("POST", root, map[string]any{"slug": "other-book", "title": "Other"}, 201))
		request("POST", root+"/other-book/chapters", map[string]any{"updatedAt": other.UpdatedAt, "slug": "new-chapter", "title": "Duplicate"}, 409)
		request("PATCH", root+"/other-book/chapters/new-chapter", map[string]any{"updatedAt": chapter.UpdatedAt, "bodyMd": "Wrong parent"}, 404)
		revisions := decodeAdmin[dto.ChapterRevisionPage](t, request("GET", root+"/new-book/chapters/new-chapter/revisions", nil, 200))
		id := revisions.Items[0].ID
		request("GET", root+"/other-book/chapters/new-chapter/revisions/"+id, nil, 404)
		request("POST", root+"/other-book/chapters/new-chapter/revisions/"+id+"/restore", map[string]any{"updatedAt": chapter.UpdatedAt}, 404)
	})
	t.Run("two admins saving one version produce one success and one conflict", func(t *testing.T) {
		base := decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
		var wg sync.WaitGroup
		codes := make(chan int, 2)
		for _, title := range []string{"Concurrent one", "Concurrent two"} {
			wg.Add(1)
			go func(title string) {
				defer wg.Done()
				w := authRequest(t, router, "PATCH", root+"/new-book", map[string]any{"updatedAt": base.UpdatedAt, "title": title}, admin, nil)
				codes <- w.Code
			}(title)
		}
		wg.Wait()
		close(codes)
		result := []int{}
		for code := range codes {
			result = append(result, code)
		}
		sort.Ints(result)
		if len(result) != 2 || result[0] != 200 || result[1] != 409 {
			t.Fatalf("concurrent writes: %v", result)
		}
	})
	book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
	stale := book.UpdatedAt
	second := decodeAdmin[dto.AdminChapter](t, request("POST", root+"/new-book/chapters", map[string]any{"updatedAt": book.UpdatedAt, "slug": "second-chapter", "title": "Second"}, 201))
	request("DELETE", root+"/new-book?confirm=true", map[string]any{"updatedAt": stale}, 409)
	book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
	order := []dto.OrderItem{{Slug: second.Slug, UpdatedAt: second.UpdatedAt}, {Slug: chapter.Slug, UpdatedAt: chapter.UpdatedAt}}
	book = decodeAdmin[dto.AdminBookDetail](t, request("PUT", root+"/new-book/chapters/reorder", map[string]any{"updatedAt": book.UpdatedAt, "items": order}, 200))
	if book.Chapters[0].Slug != second.Slug {
		t.Fatal("chapter reorder failed")
	}
	request("PUT", root+"/new-book/chapters/reorder", map[string]any{"updatedAt": book.UpdatedAt, "items": order}, 409)
	books := decodeAdmin[[]dto.AdminBook](t, request("GET", root, nil, 200))
	items := []dto.OrderItem{}
	for i := len(books) - 1; i >= 0; i-- {
		items = append(items, dto.OrderItem{Slug: books[i].Slug, UpdatedAt: books[i].UpdatedAt})
	}
	reordered := decodeAdmin[[]dto.AdminBook](t, request("PUT", root+"/reorder", map[string]any{"items": items}, 200))
	if reordered[0].Slug != items[0].Slug {
		t.Fatal("book reorder failed")
	}
	chapter = decodeAdmin[dto.AdminChapter](t, request("GET", root+"/new-book/chapters/new-chapter", nil, 200))
	chapter = decodeAdmin[dto.AdminChapter](t, request("POST", root+"/new-book/chapters/new-chapter/unpublish", map[string]any{"updatedAt": chapter.UpdatedAt}, 200))
	if w := authRequest(t, router, "GET", "/api/v1/books/new-book/chapters/new-chapter", nil, reader, nil); w.Code != 404 {
		t.Fatal("unpublished chapter leaked")
	}
	t.Run("audit failure rolls back content and version", func(t *testing.T) {
		before := decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
		if _, err := pool.Exec(ctx, `CREATE FUNCTION reject_content_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture audit error'; END; $$; CREATE TRIGGER reject_content BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION reject_content_audit();`); err != nil {
			t.Fatal(err)
		}
		path := root + "/new-book/chapters/new-chapter"
		current := decodeAdmin[dto.AdminChapter](t, request("GET", path, nil, 200))
		history := decodeAdmin[dto.ChapterRevisionPage](t, request("GET", path+"/revisions", nil, 200))
		request("POST", path+"/publish", map[string]any{"updatedAt": current.UpdatedAt}, 500)
		request("POST", path+"/revisions/"+history.Items[len(history.Items)-1].ID+"/restore", map[string]any{"updatedAt": current.UpdatedAt}, 500)
		next := decodeAdmin[dto.AdminChapter](t, request("GET", path, nil, 200))
		nextHistory := decodeAdmin[dto.ChapterRevisionPage](t, request("GET", path+"/revisions", nil, 200))
		if !next.UpdatedAt.Equal(current.UpdatedAt) || next.BodyMD != current.BodyMD || len(nextHistory.Items) != len(history.Items) {
			t.Fatal("failed audit left a partial revision or restore")
		}
		request("PATCH", root+"/new-book", map[string]any{"updatedAt": before.UpdatedAt, "title": "Should roll back"}, 500)
		after := decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
		if after.Title != before.Title || !after.UpdatedAt.Equal(before.UpdatedAt) {
			t.Fatal("audit error left a partial content write")
		}
		if _, err := pool.Exec(ctx, "DROP TRIGGER reject_content ON audit_log; DROP FUNCTION reject_content_audit()"); err != nil {
			t.Fatal(err)
		}
	})
	chapter = decodeAdmin[dto.AdminChapter](t, request("GET", root+"/new-book/chapters/new-chapter", nil, 200))
	request("DELETE", root+"/new-book/chapters/new-chapter", map[string]any{"updatedAt": chapter.UpdatedAt}, 422)
	request("DELETE", root+"/new-book/chapters/new-chapter?confirm=true", map[string]any{"updatedAt": chapter.UpdatedAt}, 204)
	book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root+"/new-book", nil, 200))
	request("DELETE", root+"/new-book", map[string]any{"updatedAt": book.UpdatedAt}, 422)
	request("DELETE", root+"/new-book?confirm=true", map[string]any{"updatedAt": book.UpdatedAt}, 204)
	request("GET", root+"/new-book", nil, 404)
	var remaining int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM chapters WHERE book_id=$1", book.ID).Scan(&remaining); err != nil || remaining != 0 {
		t.Fatal("chapter cascade missing", err)
	}
	var audits int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM audit_log WHERE action LIKE 'book.%' OR action LIKE 'chapter.%'").Scan(&audits); err != nil || audits < 10 {
		t.Fatal("content audit missing", err)
	}
}

// A database upgraded from the previous release must keep its existing publication.
func TestChapterRevisionBaselineMigration(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx := context.Background()
	migrator, err := postgres.NewMigrator(ctx, pool.Config().ConnConfig.ConnString())
	if err != nil {
		t.Fatal(err)
	}
	defer migrator.Close()
	if _, err = migrator.DownTo(ctx, 3); err != nil {
		t.Fatal(err)
	}
	var chapterID string
	if err = pool.QueryRow(ctx, `WITH b AS (INSERT INTO books(slug,title,position,status) VALUES('baseline-book','Baseline',0,'draft') RETURNING id)
        INSERT INTO chapters(book_id,slug,title,position,status,body_md) SELECT id,'baseline-chapter','Editable draft',0,'draft','PRIVATE_DRAFT' FROM b RETURNING id::text`).Scan(&chapterID); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.Exec(ctx, `INSERT INTO chapter_publications(chapter_id,slug,title,tags,body_md)
        VALUES($1,'baseline-chapter','Previously published','{}','PUBLIC_BASELINE')`, chapterID); err != nil {
		t.Fatal(err)
	}
	if _, err = migrator.Up(ctx); err != nil {
		t.Fatal(err)
	}
	var kind, body string
	var sameTimestamp bool
	if err = pool.QueryRow(ctx, `SELECT r.kind,r.body_md,r.created_at=p.published_at FROM chapter_revisions r JOIN chapter_publications p ON p.chapter_id=r.chapter_id WHERE r.chapter_id=$1`, chapterID).Scan(&kind, &body, &sameTimestamp); err != nil {
		t.Fatal(err)
	}
	if kind != "baseline" || body != "PUBLIC_BASELINE" || !sameTimestamp {
		t.Fatal("migration did not preserve the previous publication")
	}
	// Imports have no transaction-local admin actor and are still recorded distinctly.
	if _, err = pool.Exec(ctx, `UPDATE chapter_publications SET body_md='IMPORTED_PUBLICATION' WHERE chapter_id=$1`, chapterID); err != nil {
		t.Fatal(err)
	}
	if err = pool.QueryRow(ctx, `SELECT kind,body_md FROM chapter_revisions WHERE chapter_id=$1 ORDER BY created_at DESC LIMIT 1`, chapterID).Scan(&kind, &body); err != nil {
		t.Fatal(err)
	}
	if kind != "imported" || body != "IMPORTED_PUBLICATION" {
		t.Fatal("import publication bypassed history")
	}
}
