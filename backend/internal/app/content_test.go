package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
	authdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository"
	contentrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository/impl"
	userenum "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	userrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	userimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
	"golang.org/x/crypto/bcrypt"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
)

func contentDir(t *testing.T) string {
	t.Helper()
	_, file, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(file), "../../..", "content")
}
func TestContentImportSafety(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx := context.Background()
	svc := app.NewImportService(pool)
	repo := contentrepo.New(pool)
	run := func(options entity.ImportOptions) entity.ImportReport {
		t.Helper()
		report, err := svc.Import(ctx, contentDir(t), options)
		if err != nil {
			t.Fatal(err)
		}
		return report
	}
	count := func(table string) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, "SELECT count(*) FROM "+table).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	dry := run(entity.ImportOptions{DryRun: true})
	if len(dry.Changes) != 57 || count("books") != 0 || count("chapters") != 0 {
		t.Fatalf("dry run changed data or wrong plan: %d", len(dry.Changes))
	}
	run(entity.ImportOptions{})
	if count("books") != 11 || count("chapters") != 46 {
		t.Fatal("catalog counts wrong")
	}
	original, err := repo.GetBookBySlug(ctx, "foundations")
	if err != nil {
		t.Fatal(err)
	}
	lookup := repository.ChapterLookup{BookID: original.ID, Slug: "oltp-vs-olap"}
	note, err := repo.GetChapterBySlug(ctx, lookup)
	if err != nil {
		t.Fatal(err)
	}
	if original.SpineWidth != 48 || original.Height != 360 || original.CoverColor != "#1E293B" || note.BodyMD == "" || len(note.Tags) != 5 {
		t.Fatal("cover or Markdown fields lost")
	}
	t.Run("repeated imports preserve identities and timestamps", func(t *testing.T) {
		for _, options := range []entity.ImportOptions{{}, {Overwrite: true}} {
			for _, c := range run(options).Changes {
				if c.Action != "skip" {
					t.Fatalf("unexpected %s: %s", c.Action, c.Slug)
				}
			}
		}
		after, _ := repo.GetBookBySlug(ctx, original.Slug)
		chapter, _ := repo.GetChapterBySlug(ctx, lookup)
		if !reflect.DeepEqual(original, after) || !reflect.DeepEqual(note, chapter) {
			t.Fatal("no-op changed data or timestamps")
		}
	})
	t.Run("default protects edits; dry run writes nothing; overwrite restores fields", func(t *testing.T) {
		for _, sql := range []string{"UPDATE books SET title='Edited title' WHERE slug='foundations'", "UPDATE chapters SET body_md='Edited body',status='draft' WHERE slug='oltp-vs-olap'"} {
			if _, err := pool.Exec(ctx, sql); err != nil {
				t.Fatal(err)
			}
		}
		edited, _ := repo.GetBookBySlug(ctx, original.Slug)
		editedNote, _ := repo.GetChapterBySlug(ctx, lookup)
		run(entity.ImportOptions{})
		run(entity.ImportOptions{DryRun: true, Overwrite: true})
		after, _ := repo.GetBookBySlug(ctx, original.Slug)
		chapter, _ := repo.GetChapterBySlug(ctx, lookup)
		if !reflect.DeepEqual(after, edited) || !reflect.DeepEqual(chapter, editedNote) {
			t.Fatal("default/dry-run overwrote edits")
		}
		if _, err := pool.Exec(ctx, "INSERT INTO books(slug,title,position,status) VALUES('custom','Custom',-1,'draft'); INSERT INTO chapters(book_id,slug,title,position,status) SELECT id,'custom-chapter','Custom chapter',-1,'draft' FROM books WHERE slug='foundations'"); err != nil {
			t.Fatal(err)
		}
		run(entity.ImportOptions{Overwrite: true})
		after, _ = repo.GetBookBySlug(ctx, original.Slug)
		chapter, _ = repo.GetChapterBySlug(ctx, lookup)
		custom, _ := repo.GetBookBySlug(ctx, "custom")
		customChapter, _ := repo.GetChapterBySlug(ctx, repository.ChapterLookup{BookID: original.ID, Slug: "custom-chapter"})
		if after.Title != original.Title || chapter.BodyMD != note.BodyMD || chapter.Status != note.Status || chapter.ID != note.ID || custom.Position != 11 || customChapter.Position != 5 {
			t.Fatal("overwrite fields/order incorrect or DB-only content lost")
		}
	})
	t.Run("global chapter slug cannot move books", func(t *testing.T) {
		if _, err := pool.Exec(ctx, "UPDATE chapters SET book_id=(SELECT id FROM books WHERE slug='sql'),position=99 WHERE slug='oltp-vs-olap'"); err != nil {
			t.Fatal(err)
		}
		for _, options := range []entity.ImportOptions{{}, {Overwrite: true}, {DryRun: true}} {
			if _, err := svc.Import(ctx, contentDir(t), options); err == nil {
				t.Fatal("cross-book slug collision accepted")
			}
		}
	})
}
func TestContentImportRollsBackOnWriteFailure(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `CREATE FUNCTION reject_chapter() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture failure'; END; $$; CREATE TRIGGER reject BEFORE INSERT ON chapters FOR EACH ROW EXECUTE FUNCTION reject_chapter();`); err != nil {
		t.Fatal(err)
	}
	if _, err := app.NewImportService(pool).Import(ctx, contentDir(t), entity.ImportOptions{}); err == nil {
		t.Fatal("expected write failure")
	}
	var n int
	if err := pool.QueryRow(ctx, "SELECT count(*) FROM books").Scan(&n); err != nil || n != 0 {
		t.Fatalf("partial import persisted: %d %v", n, err)
	}
}
func TestPublishedContentHTTP(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx := context.Background()
	if _, err := app.NewImportService(pool).Import(ctx, contentDir(t), entity.ImportOptions{}); err != nil {
		t.Fatal(err)
	}
	hash, err := bcrypt.GenerateFromPassword([]byte("fixture-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	hashed := string(hash)
	repo := userimpl.New(pool)
	for _, role := range []userenum.Role{userenum.RoleUser, userenum.RoleAdmin} {
		if _, err := repo.Create(ctx, userrepo.CreateUserParams{Email: string(role) + "@example.com", Name: string(role), Role: role, PasswordHash: &hashed}); err != nil {
			t.Fatal(err)
		}
	}
	auth, err := app.NewAuthService(pool)
	if err != nil {
		t.Fatal(err)
	}
	router := app.NewRouter(app.Deps{DB: pool, Auth: auth, Content: app.NewContentService(pool)})
	login := func(role string) *http.Cookie {
		t.Helper()
		w := authRequest(t, router, "POST", "/api/v1/auth/login", authdto.LoginRequest{Email: role + "@example.com", Password: "fixture-password"}, nil, nil)
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		return w.Result().Cookies()[0]
	}
	learner, admin := login("user"), login("admin")
	paths := []string{"/api/v1/books", "/api/v1/books/foundations", "/api/v1/books/foundations/chapters/oltp-vs-olap"}
	for _, path := range paths {
		for _, tc := range []struct {
			cookie *http.Cookie
			code   int
		}{{nil, 200}, {admin, 403}, {learner, 200}} {
			w := authRequest(t, router, "GET", path, nil, tc.cookie, nil)
			if w.Code != tc.code {
				t.Fatalf("%s: %d want %d: %s", path, w.Code, tc.code, w.Body.String())
			}
			if tc.code == 200 && w.Header().Get("Cache-Control") != "private, no-store" {
				t.Fatal("missing cache policy")
			}
		}
	}
	w := authRequest(t, router, "GET", paths[0], nil, learner, nil)
	var books []dto.Book
	if err := json.Unmarshal(w.Body.Bytes(), &books); err != nil {
		t.Fatal(err)
	}
	if len(books) != 11 || books[0].Slug != "foundations" || books[0].ChapterCount != 5 || books[0].WrittenCount != 1 {
		t.Fatalf("wrong counts: %s", w.Body.String())
	}
	w = authRequest(t, router, "GET", paths[1], nil, learner, nil)
	var book dto.BookDetail
	if err := json.Unmarshal(w.Body.Bytes(), &book); err != nil {
		t.Fatal(err)
	}
	if len(book.Chapters) != 5 || !book.Chapters[0].Written || book.Chapters[1].Written || strings.Contains(w.Body.String(), "bodyMd") {
		t.Fatal("wrong chapter metadata")
	}
	w = authRequest(t, router, "GET", paths[2], nil, learner, nil)
	var chapter dto.Chapter
	if err := json.Unmarshal(w.Body.Bytes(), &chapter); err != nil {
		t.Fatal(err)
	}
	if chapter.BodyMD == "" || len(chapter.Tags) != 5 {
		t.Fatal("body/tags missing")
	}
	for _, path := range []string{"/api/v1/books/unknown", "/api/v1/books/foundations/chapters/unknown", "/api/v1/books/sql/chapters/oltp-vs-olap"} {
		if w := authRequest(t, router, "GET", path, nil, learner, nil); w.Code != 404 {
			t.Fatalf("%s: %d", path, w.Code)
		}
	}
	if _, err := pool.Exec(ctx, "UPDATE chapters SET status='draft' WHERE slug='oltp-vs-olap'"); err != nil {
		t.Fatal(err)
	}
	if w := authRequest(t, router, "GET", paths[2], nil, learner, nil); w.Code != 404 {
		t.Fatal("draft chapter leaked")
	}
	w = authRequest(t, router, "GET", paths[1], nil, learner, nil)
	if err := json.Unmarshal(w.Body.Bytes(), &book); err != nil {
		t.Fatal(err)
	}
	if book.ChapterCount != 4 || book.WrittenCount != 0 || strings.Contains(w.Body.String(), "oltp-vs-olap") {
		t.Fatal("draft metadata leaked")
	}
	if _, err := pool.Exec(ctx, "UPDATE books SET status='draft' WHERE slug='foundations'"); err != nil {
		t.Fatal(err)
	}
	for _, path := range paths[1:] {
		if w := authRequest(t, router, "GET", path, nil, learner, nil); w.Code != 404 {
			t.Fatal("draft book leaked")
		}
	}
	w = authRequest(t, router, "GET", paths[0], nil, learner, nil)
	if strings.Contains(w.Body.String(), "foundations") {
		t.Fatal("draft book listed")
	}
	for _, mutation := range []struct {
		sql  string
		code int
	}{{"role='admin'", 403}, {"role='user',is_active=false", 200}} {
		if _, err := pool.Exec(ctx, fmt.Sprintf("UPDATE users SET %s WHERE email='user@example.com'", mutation.sql)); err != nil {
			t.Fatal(err)
		}
		w := authRequest(t, router, "GET", paths[0], nil, learner, nil)
		if w.Code != mutation.code {
			t.Fatalf("stale role/active accepted: %d want %d", w.Code, mutation.code)
		}
		if mutation.code != 200 {
			continue
		}
		// Reading routes take an optional session (ADR-0007): a deactivated account is
		// not signed in any more, so it is served exactly what an anonymous guest gets.
		if guest := authRequest(t, router, "GET", paths[0], nil, nil, nil); w.Body.String() != guest.Body.String() {
			t.Fatal("inactive session read more than a guest")
		}
		if me := authRequest(t, router, "GET", "/api/v1/auth/me", nil, learner, nil); me.Code != 401 {
			t.Fatalf("inactive session still signed in: %d", me.Code)
		}
	}
}
func TestInvalidCatalogWritesNothing(t *testing.T) {
	pool := testutil.Postgres(t)
	dir := t.TempDir()
	for _, file := range []string{"books.yaml", "oltp-vs-olap.md"} {
		data, err := os.ReadFile(filepath.Join(contentDir(t), file))
		if err != nil {
			t.Fatal(err)
		}
		if file == "oltp-vs-olap.md" {
			data = []byte(strings.Replace(string(data), "status: published", "status: typo", 1))
		}
		if err := os.WriteFile(filepath.Join(dir, file), data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := app.NewImportService(pool).Import(context.Background(), dir, entity.ImportOptions{}); err == nil {
		t.Fatal("invalid frontmatter accepted")
	}
	var n int
	if err := pool.QueryRow(context.Background(), "SELECT count(*) FROM books").Scan(&n); err != nil || n != 0 {
		t.Fatal("invalid input wrote data")
	}
}
