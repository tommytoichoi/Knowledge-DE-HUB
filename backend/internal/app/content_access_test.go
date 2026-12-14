package app_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/app"
	authdto "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/auth/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/dto"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/entity"
	contentrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/content/repository/impl"
	userenum "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/enum"
	userrepo "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository"
	userimpl "github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/modules/users/repository/impl"
	"github.com/tommytoichoi/Knowledge-DE-HUB/backend/internal/testutil"
	"golang.org/x/crypto/bcrypt"
)

func TestContentAccessMainFlow(t *testing.T) {
	pool := testutil.Postgres(t)
	ctx := context.Background()
	hash, err := bcrypt.GenerateFromPassword([]byte("fixture-password"), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	hashed := string(hash)
	for _, role := range []userenum.Role{userenum.RoleAdmin, userenum.RoleUser} {
		if _, err = userimpl.New(pool).Create(ctx, userrepo.CreateUserParams{Email: string(role) + "@example.com", Name: string(role), Role: role, PasswordHash: &hashed}); err != nil {
			t.Fatal(err)
		}
	}
	auth, err := app.NewAuthService(pool)
	if err != nil {
		t.Fatal(err)
	}
	router := app.NewRouter(app.Deps{DB: pool, Auth: auth, Content: app.NewContentService(pool), AdminContent: app.NewAdminContentService(pool)})
	login := func(role string) *http.Cookie {
		w := authRequest(t, router, "POST", "/api/v1/auth/login", authdto.LoginRequest{Email: role + "@example.com", Password: "fixture-password"}, nil, nil)
		if w.Code != 200 {
			t.Fatal(w.Body.String())
		}
		return w.Result().Cookies()[0]
	}
	admin, member := login("admin"), login("user")
	request := func(method, path string, body any, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := authRequest(t, router, method, path, body, admin, nil)
		if w.Code != want {
			t.Fatalf("%s %s got%d want%d: %s", method, path, w.Code, want, w.Body.String())
		}
		return w
	}
	const root = "/api/v1/admin/books/access-book"
	book := decodeAdmin[dto.AdminBookDetail](t, request("POST", "/api/v1/admin/books", map[string]any{"slug": "access-book", "title": "Access book", "previewRatio": 0.4}, 201))
	if book.PreviewRatio != 0.4 {
		t.Fatal("create preview ratio ignored")
	}
	chapters := map[string]dto.AdminChapter{}
	bodies := map[string]string{"member-one": "OPENING allowed words.\n\nMEMBER_SECRET " + strings.Repeat("private words ", 25), "paid": "PLAN_SECRET " + strings.Repeat("paid words ", 100), "explicit": "PUBLIC_PREVIEW " + strings.Repeat("free words ", 100), "member-later": "LATER_MEMBER_SECRET"}
	for _, item := range []struct{ slug, level string }{{"member-one", "member"}, {"paid", "plan"}, {"explicit", "preview"}, {"member-later", "member"}} {
		book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root, nil, 200))
		c := decodeAdmin[dto.AdminChapter](t, request("POST", root+"/chapters", map[string]any{"updatedAt": book.UpdatedAt, "slug": item.slug, "title": item.slug, "bodyMd": bodies[item.slug], "accessLevel": item.level}, 201))
		if c.AccessLevel != item.level {
			t.Fatal("create access level ignored")
		}
		c = decodeAdmin[dto.AdminChapter](t, request("POST", root+"/chapters/"+item.slug+"/publish", map[string]any{"updatedAt": c.UpdatedAt}, 200))
		chapters[item.slug] = c
	}
	book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root, nil, 200))
	book = decodeAdmin[dto.AdminBookDetail](t, request("POST", root+"/publish", map[string]any{"updatedAt": book.UpdatedAt}, 200))
	read := func(slug string, cookie *http.Cookie) dto.Chapter {
		t.Helper()
		w := authRequest(t, router, "GET", "/api/v1/books/access-book/chapters/"+slug, nil, cookie, nil)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		return decodeAdmin[dto.Chapter](t, w)
	}
	t.Run("guest sees only allowed published prefixes and explicit previews", func(t *testing.T) {
		c := read("member-one", nil)
		if !strings.Contains(c.BodyMD, "OPENING") || strings.Contains(c.BodyMD, "MEMBER_SECRET") || !c.Access.Locked || !c.Access.Preview || c.Access.Reason != "sign_in" {
			t.Fatalf("bad guest prefix: %+v", c)
		}
		if c := read("member-later", nil); c.BodyMD != "" || !c.Access.Locked {
			t.Fatal("guest skipped the first cutoff")
		}
		if c := read("paid", nil); c.BodyMD != "" || !c.Access.Locked || c.Access.Reason != "upgrade" {
			t.Fatal("guest got plan content")
		}
		if c := read("explicit", nil); c.BodyMD != bodies["explicit"] || c.Access.Locked {
			t.Fatal("explicit preview should be free")
		}
		w := authRequest(t, router, "GET", "/api/v1/books/access-book", nil, nil, nil)
		if strings.Contains(w.Body.String(), "MEMBER_SECRET") || strings.Contains(w.Body.String(), "PLAN_SECRET") {
			t.Fatal("TOC leaked body text")
		}
		detail := decodeAdmin[dto.BookDetail](t, w)
		if !detail.Chapters[0].Access.Preview || !detail.Chapters[1].Access.Locked {
			t.Fatal("TOC policy differs from read endpoint")
		}
	})
	t.Run("member and effective current DB plan grant", func(t *testing.T) {
		if c := read("member-one", member); c.BodyMD != bodies["member-one"] || c.Access.Locked {
			t.Fatal("member cannot read member text")
		}
		if c := read("paid", member); c.BodyMD != "" || !c.Access.Locked {
			t.Fatal("free user received paid body")
		}
		if _, err = app.NewPlanService(pool).Assign(ctx, "user@example.com", "pro"); err != nil {
			t.Fatal(err)
		}
		if c := read("paid", member); c.BodyMD != bodies["paid"] || c.Access.Locked {
			t.Fatal("current pro grant not applied")
		}
		if _, err = pool.Exec(ctx, "UPDATE user_plans SET started_at=clock_timestamp()-interval '2 hours',ends_at=clock_timestamp()-interval '1 hour' WHERE plan_code='pro'"); err != nil {
			t.Fatal(err)
		}
		if c := read("paid", member); c.BodyMD != "" {
			t.Fatal("expired entitlement used stale session grant")
		}
		if _, err = app.NewPlanService(pool).Assign(ctx, "user@example.com", "pro"); err != nil {
			t.Fatal(err)
		}
		if _, err = pool.Exec(ctx, "UPDATE plans SET is_active=false WHERE code='pro'"); err != nil {
			t.Fatal(err)
		}
		if c := read("paid", member); c.BodyMD != "" {
			t.Fatal("inactive plan unlocked content")
		}
		if _, err = pool.Exec(ctx, "UPDATE plans SET is_active=true WHERE code='pro'"); err != nil {
			t.Fatal(err)
		}
		if _, err = app.NewPlanService(pool).Assign(ctx, "user@example.com", "free"); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("saved policy and restored policy stay private until publish", func(t *testing.T) {
		c := chapters["paid"]
		path := root + "/chapters/paid"
		history := decodeAdmin[dto.ChapterRevisionPage](t, request("GET", path+"/revisions", nil, 200))
		revision := history.Items[0]
		old := decodeAdmin[dto.ChapterRevision](t, request("GET", path+"/revisions/"+revision.ID, nil, 200))
		if old.AccessLevel != "plan" {
			t.Fatal("history lost access policy")
		}
		c = decodeAdmin[dto.AdminChapter](t, request("PATCH", path, map[string]any{"updatedAt": c.UpdatedAt, "accessLevel": "preview"}, 200))
		if !c.HasUnpublishedChanges || read("paid", nil).BodyMD != "" {
			t.Fatal("draft access change leaked")
		}
		stale := c.UpdatedAt
		c = decodeAdmin[dto.AdminChapter](t, request("POST", path+"/publish", map[string]any{"updatedAt": c.UpdatedAt}, 200))
		if read("paid", nil).BodyMD != bodies["paid"] {
			t.Fatal("published preview access ineffective")
		}
		request("POST", path+"/revisions/"+revision.ID+"/restore", map[string]any{"updatedAt": stale}, 409)
		c = decodeAdmin[dto.AdminChapter](t, request("POST", path+"/revisions/"+revision.ID+"/restore", map[string]any{"updatedAt": c.UpdatedAt}, 200))
		if c.AccessLevel != "plan" || !c.HasUnpublishedChanges || read("paid", nil).BodyMD != bodies["paid"] {
			t.Fatal("restore should affect only draft policy")
		}
		c = decodeAdmin[dto.AdminChapter](t, request("POST", path+"/publish", map[string]any{"updatedAt": c.UpdatedAt}, 200))
		if read("paid", nil).BodyMD != "" {
			t.Fatal("republished lock ineffective")
		}
		chapters["paid"] = c
		book = decodeAdmin[dto.AdminBookDetail](t, request("GET", root, nil, 200))
		book = decodeAdmin[dto.AdminBookDetail](t, request("PATCH", root, map[string]any{"updatedAt": book.UpdatedAt, "previewRatio": 1}, 200))
		if !book.HasUnpublishedChanges || strings.Contains(read("member-one", nil).BodyMD, "MEMBER_SECRET") {
			t.Fatal("draft ratio leaked")
		}
		book = decodeAdmin[dto.AdminBookDetail](t, request("POST", root+"/publish", map[string]any{"updatedAt": book.UpdatedAt}, 200))
		if read("member-one", nil).BodyMD != bodies["member-one"] {
			t.Fatal("ratio1 publish not applied")
		}
		request("PATCH", root, map[string]any{"updatedAt": book.UpdatedAt, "previewRatio": 1.1}, 422)
		request("PATCH", root, map[string]any{"updatedAt": book.UpdatedAt, "previewRatio": nil}, 422)
		request("PATCH", path, map[string]any{"updatedAt": c.UpdatedAt, "accessLevel": "invalid"}, 422)
	})
	t.Run("seed overwrite preserves admin-owned policy", func(t *testing.T) {
		// Import input intentionally omits policy fields. It may replace text, never unlock policy.
		catalog := entity.Catalog{Books: []entity.CatalogBook{{Book: entity.Book{Slug: "access-book", Title: "Imported book", Status: "published", CoverColor: "#1E293B", CoverTextColor: "#F1F5F9", SpineWidth: 40, Height: 340}, Chapters: []entity.Chapter{{Slug: "paid", Title: "Imported chapter", Status: "published", Tags: []string{}, BodyMD: "IMPORTED_PLAN_SECRET"}}}}}
		// Exercise the same repository transaction without creating unrelated YAML fixtures.
		importer := contentrepo.NewImportRepository(pool)
		if _, err = importer.ImportCatalog(ctx, catalog, entity.ImportOptions{Overwrite: true}); err != nil {
			t.Fatal(err)
		}
		got := decodeAdmin[dto.AdminBookDetail](t, request("GET", root, nil, 200))
		if got.PreviewRatio != 1 {
			t.Fatal("overwrite reset preview ratio")
		}
		gotChapter := decodeAdmin[dto.AdminChapter](t, request("GET", root+"/chapters/paid", nil, 200))
		if gotChapter.AccessLevel != "plan" || read("paid", member).BodyMD != "" {
			t.Fatal("overwrite opened a plan chapter")
		}
		again, err := importer.ImportCatalog(ctx, catalog, entity.ImportOptions{Overwrite: true})
		if err != nil {
			t.Fatal(err)
		}
		for _, change := range again.Changes {
			if change.Action != "skip" {
				t.Fatalf("repeat overwrite not idempotent: %+v", again)
			}
		}
	})
	if w := authRequest(t, router, "GET", "/api/v1/books/access-book", nil, admin, nil); w.Code != 403 {
		t.Fatal("admin entered learner route")
	}
}
