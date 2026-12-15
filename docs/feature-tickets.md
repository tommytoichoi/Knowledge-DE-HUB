# Feature tickets (v1)

> Drafted 2026-12-04 · this file is the tracker for **product features** — tick a box when done.
> Foundation work (Go API skeleton, auth, schema) lives in [backend-tickets.md](backend-tickets.md);
> most features below need its **M1 (sign-in)** and **M2 (read API)** first.

## Decisions behind these tickets (2026-12-04)

| Topic | Decision |
|---|---|
| Reading access | 3 tiers — guest preview (first **1/3**) / member / plan — **enforced by the API** → [ADR-0004](adr/0004-reading-access-tiers.md) |
| Selling | No sales yet. Plans exist with **mock** upgrades (no real payment). "Best-selling" = **most-read** for now |
| Reviews | ⭐ 1–5 + a short review; admins can hide reviews |
| Accounts | Self sign-up with email + password, **plus Google sign-in** |
| Positions | Bookmarks, highlights and notes point at **content anchors** (chapter + block + offset), never at page numbers — pages change with font size and screen |
| Analytics | Events land in Postgres (OLTP), a sync job copies them to DuckDB (OLAP), the admin dashboard queries DuckDB → [ADR-0001](adr/0001-postgres-oltp-duckdb-olap.md) |
| Plan templates | Placeholder **Free / Pro** until your templates arrive |

## Progress

**F1 · Admins publish books** (needs backend M1 + M2)
- [x] CNT-01 Books & chapters admin API — CRUD plus versioned `previewRatio` / `accessLevel`; validated 2026-12-14
- [x] CNT-02 Admin content screens — Book & cover / Write chapters, live previews and explicit save/publish
- [ ] CNT-03 Cover designer + image upload — live cover/colours/shape/image URL done; upload pending
- [ ] CNT-04 Chapter editor — editor/preview/page-source highlight, draft autosave, URL link/image insertion and drag sorting done; access controls and file upload deferred
- [x] CNT-05 Chapter revisions — paginated history, metadata/Markdown diff, versioned draft-only restore and audit

**F2 · Reader v2** (RDR-01, 02, 05 can start **now**, frontend only)
- [x] RDR-01 Pagination engine + content anchors
- [x] RDR-02 Page-flip animation + sequential TOC jumps
- [x] RDR-03 Bookmark ribbon — one ribbon per learner per book, stored as a content anchor; Pages and Scroll; validated 2026-12-14
- [x] RDR-04 Highlights & notes — four colours, notes, a Notes panel; stored as content anchors plus the quoted text; validated 2026-12-15
- [x] RDR-05 Reading settings (themes, fonts) — saved in the browser at once and on the account for signed-in learners; validated 2026-12-14
- [x] RDR-06 Reading progress & "continue reading" — saved per book as a content anchor, resume, Continue cards on the shelf and `/me`; validated 2026-12-14

**F3 · Open to the world**
- [ ] ACCT-01 Self sign-up (email + password)
- [ ] ACCT-02 Sign in with Google
- [x] ACC-01 Access model in the database — migration 00005; validated 2026-12-14
- [x] ACC-02 Enforce access in the read API — guest / member / plan; validated 2026-12-14
- [x] ACC-03 Guest browsing + paywall UI — gates and route guards; the "Upgrade" button waits for PLN-02
- [ ] PLN-01 Plans catalog + assignments
- [ ] PLN-02 Plans page + mock upgrade

**F4 · Library & reviews**
- [ ] LIB-01 My library & collections
- [ ] RVW-01 Ratings & reviews
- [ ] RVW-02 Review moderation

**F5 · Insights (admin dashboard)**
- [x] ANA-01 Reading events — `open` / `page` / `complete` batches from guests and learners; validated 2026-12-14
- [x] ANA-02 Postgres → DuckDB sync (star schema) — `cmd/sync`: `fact_reading` with `dim_user`, `dim_book`, `dim_chapter`, `dim_date`; `fact_review` waits for RVW-01; validated 2026-12-15
- [x] ANA-03 Dashboard API — `GET /api/v1/admin/insights`, `POST /api/v1/admin/insights/sync`; best / worst rated waits for RVW-01; validated 2026-12-15
- [x] ANA-04 Dashboard UI — `/admin/insights`, hand-written SVG charts; validated 2026-12-15

**F6 · Practice — run and watch queries** (idea recorded 2026-12-14, not started)
- [ ] PRC-01 SQL playground in the browser
- [ ] PRC-02 Step-by-step query flow
- [ ] PRC-03 Real execution plan view
- [ ] PRC-04 Exercises with automatic checking

```
backend M1 ─┬─ ACCT-01 ─ ACCT-02
            ├─ M2 ─┬─ CNT-01 ─ CNT-02 ─ CNT-03 ─ CNT-04 ─ CNT-05            (F1)
            │      ├─ ACC-01 ─ ACC-02 ─ ACC-03 ;  PLN-01 ─ PLN-02            (F3)
            │      └─ RDR-03 · RDR-04 · RDR-06 · LIB-01 · RVW-01 ─ RVW-02    (F2/F4)
            └─ ANA-01 (needs RDR-06) ─ ANA-02 ─ ANA-03 ─ ANA-04             (F5)
now (FE only): RDR-01 ─ RDR-02 ;  RDR-05
```

Sizes: **S** ≈ an evening · **M** ≈ 2–3 evenings · **L** ≈ a week of evenings.
Area: **BE** = Go API · **FE** = React · **BE+FE** = both.

## Priority order (decided 2026-12-14)

One reader today, public later: what is used every day comes first, what only matters once the
hub is public comes later. Work top to bottom; reorder here if the plan changes.

| # | Group | Tickets, in order | Why here |
|---|---|---|---|
| 1 | Daily reading | RDR-06 + ANA-01 → RDR-03 → RDR-05 (persist) → RDR-04 | Progress is the base for the bookmark, the library and the stats; events start piling up early |
| 2 | Dashboard (learn DuckDB) | ANA-02 → ANA-03 → ANA-04 | Real reading data exists by then |
| 3 | Practice | PRC-01 → PRC-02 → PRC-03 → PRC-04 | Builds on the DuckDB experience from the dashboard |
| 4 | Library & reviews | LIB-01 → RVW-01 → RVW-02 | RVW-01 also feeds "best / worst rated" in the dashboard |
| 5 | Open to the public | PLN-01 → PLN-02 → ACCT-01 → BE-15 → BE-16 | Only needed once other people use the hub |
| 6 | Later / waiting | CNT-04 leftovers · CNT-03 upload (needs a storage choice) · ACCT-02 Google (needs an OAuth client) · BE-18 | Low priority or blocked on a decision |

---

## Current implementation — Complete F1 except uploads (2026-12-12)

The user now requests every admin F1 feature except image/file upload and external
storage setup. The previous ACC/PLN deferral is lifted for the dependency work needed
to enforce the admin's reading-access settings. [ADR-0007](adr/0007-published-reading-access.md).

| Area | Scope of this completion | Deliberately excluded |
|---|---|---|
| CNT-01 | Versioned book previewRatio and chapter accessLevel, published policy snapshots, server-side reader enforcement | No upload provider |
| CNT-02 | Existing book/chapter management retained; reload operations lock editing/navigation until complete or failed | User-management and monitoring pages are separate BE tickets |
| CNT-03 | All existing live cover controls, colour/contrast, shape and image URL | File upload/MinIO/S3; keep the full upload ticket open |
| CNT-04 | Access controls alongside editor, autosave, page-source highlight, URL insertion, drag sorting; block-level toolbar formatting | File upload only |
| CNT-05 | Access level included in revision snapshot/diff/restore; restore stays private until Publish | No third-party service required |

Dependency work is limited to guest/member/plan enforcement and local Free/Pro
entitlement provisioning. It does not imply self sign-up, Google sign-in, full plan
catalog management, public mock upgrade, billing or the rest of F3 is complete.

**Validation — 2026-12-14.** Checkmarks follow this evidence:

- Backend: `go test -count=1 ./...` against a real Postgres (`TEST_DATABASE_URL`) passes in all
  9 test packages, including `content_access_test.go` (guest / member / plan, expired and inactive
  plans) and the migration up/down tests. One stale assertion was corrected: a deactivated account
  on a reading route is now served as a guest (ADR-0007), not answered with `401`.
- API matrix on a disposable database: guest gets a locked preview of a `member` chapter and
  nothing of a `plan` chapter; a Free member reads `member` chapters in full and gets no `plan`
  body; a Pro reader gets the `plan` body; admins get `403` on reading routes.
- Browser (Edge, 1366×768), 27 checks across guest / member / Pro / admin: shelf and reader open
  to guests, the right gate appears, `/me` and `/admin` stay guarded, admins are kept in `/admin`.
- Found and fixed while checking: the gate card and list blocks were drawn 24px / 9px lower on a
  page than where they were measured, which clipped the card and cut list lines at page breaks.

Still open: the access controls inside the chapter editor were not exercised in the browser
(CNT-04), and plans can only be assigned with the CLI (PLN-01, PLN-02).

## Previous delivery — First-party F1 authoring (2026-12-12)

User direction: finish F1 features which need no third-party provider; defer storage uploads.
[ADR-0006](adr/0006-draft-autosave-and-revisions.md) extends the save/publication decision.

| Area | Implemented | Deferred |
|---|---|---|
| CNT-04 | Book/chapter draft autosave after 1.8s idle, one request at a time, edits preserved during saves, paused on errors with manual retry/reload; link/image URL insertion; drag reorder with button alternative | File upload; access fields require ACC/PLN enforcement |
| CNT-05 | Publication snapshots with actor/time, baseline backfill, import capture, paginated admin history, metadata/Markdown diff, confirmed versioned restore to draft plus audit | No external service needed |
| CNT-03 | Existing local cover editor retained | Object-storage/image upload deliberately deferred |

Validation details are recorded in [admin-content-flow](admin-content-flow.md). These changes
keep learner publications unchanged until an explicit Publish action.

## Previous delivery — Authoring and publication separation (2026-12-09)

Approved behavior: typing previews locally; Save draft persists only the author copy;
Publish releases that saved version. Existing learner content remains visible while
an author edits or saves its replacement. [ADR-0005](adr/0005-drafts-and-publications.md).

| Area | Done | Remaining |
|---|---|---|
| Publication model | Separate book/chapter snapshots and read views; migration preserves existing releases; versioned/audited publish and unpublish endpoints | Revision history/diff/restore (CNT-05) |
| CNT-03 | Shared shelf/preview cover, live title/colours/shape/tilt/image URL, contrast feedback | MinIO upload/type/size validation; keep full ticket unchecked |
| CNT-04 | CodeMirror toolbar, real reader pagination/scroll preview, fullscreen/mobile views, manual draft save + independent publication, word/read-time count | Autosave, image insertion/upload, drag sorting, access controls; keep full ticket unchecked |

Main checks passed against disposable PostgreSQL and real browser accounts: draft
privacy through save/reload, independent publication, live preview without network
writes/focus loss, 409 draft retention and mobile/expanded preview. FE lint/build,
client tests and Go race/build/vet passed locally; remote CI not run.

## Previous delivery — Admin content core (2026-12-07)

Agreed scope: CNT-01 + CNT-02 basic management, without enabling preview/member/plan
controls before access enforcement exists. [Admin content workflow](admin-content-flow.md).

| Ticket | Current result | Remaining |
|---|---|---|
| CNT-01 | Admin-only list/get/create/PATCH/delete, full-list reorder, draft/published, transactional audit, updatedAt conflict protection | access_level / preview_ratio with ACC-01/ACC-02/PLN-01; keep the full ticket unchecked |
| CNT-02 | `/admin/books`, search/cover thumbnails/status, Details/Cover/Chapters, draft creation/basic Markdown input, publish/unpublish, optimistic reorder, toast, unsaved guard, typed delete | Advanced cover/upload in CNT-03; CodeMirror/live preview/autosave in CNT-04 |

Main-flow verification: Go race integration tests cover CRUD → publish → learner read,
401/403, wrong-book scope, 409 concurrent saves/reorder, audit rollback and confirmed
cascade delete. Chromium uses actual CLI-created accounts and a disposable DB to check
admin → learner reading, unpublish, 409 draft retention/navigation guard and typed delete.
FE lint/build and Go vet/build passed; remote CI has not been run.

## F1 — Admins publish books

### CNT-01 · Books & chapters admin API · M · BE
Replaces backend ticket BE-14. Under `/api/v1/admin` (admin only):

**2026-12-07:** basic CRUD/reorder/publication/audit/409 is implemented. Access fields below
remain pending ACC/PLN; the API rejects them rather than offering unenforced plan locks.
- Books: list (incl. drafts), get, create, update, delete (needs `?confirm=true`), reorder, publish / unpublish.
- Chapters: same, scoped to a book; `access_level` (`preview|member|plan`), `position`, `status`.
- Validation: slug lowercase-kebab and unique, required fields, `preview_ratio` between 0 and 1.
- Optimistic locking: clients send `updated_at`; a stale write gets `409` (hai admin không ghi đè nhau).
- Every write → `audit_log`.

**Done when** CRUD + reorder work with table-driven tests, including the 409 case.
**Learn (Go)** `PATCH` with pointer fields (only update what was sent), transactions, `errors.Is` for 404/409.

### CNT-02 · Admin content screens · M · FE
- `/admin/books`: table (cover thumbnail, title, chapters, status, updated), search, "New book".
- `/admin/books/:slug`: tabs **Details · Cover · Chapters**; delete with a typed confirmation.
- TanStack Query mutations with optimistic updates; toast on save; unsaved-changes guard.

**Done when** an admin can create a book, add chapters and publish it without touching the database.

### CNT-03 · Cover designer + image upload · M · BE+FE
**2026-12-09:** live cover editor completed for current fields and image URLs; storage upload remains pending.
- Fields: cover colour, text colour, eyebrow, subtitle, spine width, height, tilt, optional cover image.
- **Live preview** using the real 3D book component from the shelf (what you see = what users see).
- Deferred upload: images will go to object storage — **MinIO**, to be added to `docker-compose.yml` (S3-compatible, so the same
  code works with AWS S3 later). Validate type (`png/jpg/webp`) and size (≤ 2 MB); the API returns a URL.
- Contrast check: warn when text/cover contrast is below 4.5:1.

**Done when** changing the cover in admin changes the book on the shelf after refresh.
**Learn (Go)** multipart uploads, `io.LimitReader`, the S3 SDK (`aws-sdk-go-v2` or `minio-go`).

### CNT-04 · Chapter editor · L · FE (+BE autosave)
**2026-12-09:** CodeMirror/manual draft save/independent publish and shared reader preview completed.
**2026-12-12:** draft autosave, URL link/image insertion and drag sorting completed. Storage upload is deferred; access controls remain with ACC/PLN.
- Markdown editor (**CodeMirror 6**) with a live preview rendered by the reader's own `Markdown` component.
- Toolbar: headings, bold, code block, table, link, image (uses CNT-03 upload).
- Autosave a draft every few seconds (`PATCH`), "Publish" button, word count, reading-time estimate.
- Drag to reorder chapters; set `access_level` per chapter and `preview_ratio` per book.

**Done when** a chapter can be written, previewed, saved as draft and published from the browser.

### CNT-05 · Chapter revisions · S · BE+FE
**2026-12-12:** implemented with publication/baseline/restore snapshots, actor attribution, paginated history, diff and draft-only restore.
Git no longer keeps history ([ADR-0003](adr/0003-postgres-owns-content.md)), so the app does:
`chapter_revisions (chapter_id, body_md, title, author_id, created_at)` written on publish; admin can
view a diff and restore a revision.

**Done when** restoring an old revision brings back its text and records who did it.

---

## F2 — Reader v2

### RDR-01 · Pagination engine + content anchors · L · FE
- Split a chapter into **pages** that fit the reading area: two-page spread on wide screens, one page
  on narrow ones. Measure real DOM height in a hidden container; re-paginate on resize and when
  reading settings change (RDR-05).
- Give every block (paragraph, heading, code, table) a stable `block id`. A **content anchor** =
  `chapter + block id + character offset`. Provide `anchorToPage()` and `pageToAnchor()`.
- Code blocks and tables never split mid-way unless taller than a page.

**Done when** the same anchor lands on the right page at any window size or font size.

### RDR-02 · Page-flip animation + sequential TOC jumps · L · FE
- A page turns like paper (3D curl / fold with shadow), by click, drag/swipe, or ← → keys.
  Evaluate a library (e.g. StPageFlip) vs. own CSS 3D implementation — pick what keeps 60 fps.
- **TOC jump**: choosing a chapter 10 pages away flips the pages **one after another in order**, getting
  faster as it goes (ease-in), total ≤ ~1.5 s. Far jumps (e.g. > 20 pages) riffle quickly through a
  stack, then slow down for the last few pages.
- `prefers-reduced-motion`: cross-fade instead of flipping.

**Done when** jumping across chapters plays the ordered flip and lands on the right page; no jank on a laptop.

### RDR-03 · Bookmark ribbon · M · FE+BE
- A fabric ribbon hangs from the top of the book. Drag it onto the current page (or click "place") to
  mark it; click the ribbon later and the book **flips to that page** (RDR-02).
- One ribbon per user per book, stored as a content anchor: `PUT /api/v1/me/books/{slug}/bookmark`.
- Guests: "Sign in to keep your place".

**Done when** placing the ribbon, closing the browser and clicking it again opens the same passage.

### RDR-04 · Highlights & notes · L · FE+BE
- Select text → small toolbar: highlight colour (4), add note, copy. Notes panel lists them by chapter;
  click one to jump there.
- Stored as `annotations (user_id, chapter_id, start_anchor, end_anchor, quote, color, note, timestamps)`.
  `quote` lets the UI re-attach a highlight if the admin edits the chapter later.
- API: `GET/POST/PATCH/DELETE /api/v1/me/annotations`.

**Done when** highlights survive reload, window resize and a small edit to the chapter text.

### RDR-05 · Reading settings · M · FE (+BE persist)
- Themes: **Day**, **Sepia**, **Night**, **Focus** (dims everything except the text column).
- Font: serif / sans / mono, size, line height, margins. Live preview; re-paginates (RDR-01).
- Saved to `localStorage` immediately; for signed-in users also `PUT /api/v1/me/settings`.

**Done when** settings apply instantly and follow the user to another browser after sign-in.

### RDR-06 · Reading progress & "continue reading" · M · BE+FE
- Save the last anchor + percent per book while reading (debounced).
- `/me` and the shelf show **Continue reading** with a progress bar.
- Emits reading events for analytics (ANA-01).

**Done when** opening a half-read book resumes at the last passage.

---

## F3 — Open to the world

### ACCT-01 · Self sign-up · M · BE+FE
- `POST /api/v1/auth/signup {email, name, password}` → role `user`, plan **Free**, signed in at once.
- Password rules (≥ 10 chars, not in a small common-passwords list), email unique (case-insensitive),
  rate-limited; same error style as login.
- FE: `/signup` page, link from `/login`. (Email verification and "forgot password" come later.)

**Done when** a new visitor can create an account and land on the shelf.
**Learn (Go)** input validation, `citext`, reusing BE-06/BE-07 (bcrypt, sessions).

### ACCT-02 · Sign in with Google · L · BE+FE
- OAuth 2.0 / OpenID Connect: `/api/v1/auth/google/start` → Google → `/api/v1/auth/google/callback`.
  Use `state` + PKCE, verify the ID token (`github.com/coreos/go-oidc` + `golang.org/x/oauth2`).
- `user_identities (user_id, provider, subject)`; first Google sign-in creates the user, or links to an
  existing account **only** when Google says the email is verified.
- **Your action:** create an OAuth client in Google Cloud Console (redirect URI for localhost + prod)
  and put the client ID/secret in `.env` — never commit them.

**Done when** "Continue with Google" works locally and creates/links the account correctly.
**Learn (Go)** OAuth redirects, cookies for `state`, JWT/ID-token verification.

### ACC-01 · Access model in the database · S · BE
Migration: `books.preview_ratio numeric DEFAULT 0.33`, `chapters.access_level` (`preview|member|plan`,
default `member`), and `plans.grants_plan_content bool` (from PLN-01). Seed sensible defaults.

**Done when** the migration applies and existing content is readable by members as before.

### ACC-02 · Enforce access in the read API · M · BE
- Read endpoints accept guests. Compute the reader's tier (guest / member / plan) per request.
- Guests get the first `preview_ratio` of the book's words, cut at a paragraph boundary (never inside
  a code block or table), plus `preview` chapters.
- Locked content is **not sent**; responses carry `access: { locked, reason: "sign_in" | "upgrade", plan }`.

**Done when** tests prove each tier gets exactly what [ADR-0004](adr/0004-reading-access-tiers.md) says — and
nothing locked appears in any response body.

### ACC-03 · Guest browsing + paywall UI · M · FE
- Route guards: shelf and reader open to guests again; `/me` still needs an account; admins still only `/admin`.
- Lock icons in the table of contents; at the cut, the text fades out into a gate card:
  "Sign in to keep reading" or "Upgrade to Pro".
- Update [roles.md](roles.md).

**Done when** a guest can read the preview and hits the right gate.

### PLN-01 · Plans catalog + assignments · M · BE
- `plans (code, name, price_label, perks jsonb, rank, grants_plan_content, is_active)` and
  `user_plans (user_id, plan_id, started_at, ends_at, source: 'signup'|'admin'|'mock_upgrade')`.
- Seed **Free** and **Pro** placeholders — replace with your templates when they arrive.
- Admin: list plans, change a user's plan (audit-logged).

**Done when** every user has exactly one active plan and admins can change it.

### PLN-02 · Plans page + mock upgrade · S · FE+BE
`/plans` comparison cards (bento). "Upgrade" calls `POST /api/v1/me/plan` with source `mock_upgrade`
— clearly labelled **demo, no payment**. Plan badge in the account menu.

**Done when** upgrading unlocks `plan` chapters immediately.

---

## F4 — Library & reviews

### LIB-01 · My library & collections · M · BE+FE
- Favourite a book (♥) from the shelf or reader; create named collections ("Spark deep dive").
- `/me` becomes the workspace: Continue reading (RDR-06), Favourites, Collections, My highlights (RDR-04).
- Tables `favorites (user_id, book_id)`, `collections`, `collection_books (collection_id, book_id, position)`.

**Done when** a user can build their own shelf and it persists across devices.

### RVW-01 · Ratings & reviews · M · BE+FE
- One review per user per book: ⭐ 1–5 + optional text (≤ 1,000 chars); edit/delete your own.
  Only users who opened the book can review.
- Book pages show average rating and count; a reviews list with newest/most helpful sort.

**Done when** ratings update the book's average and appear for other users.

### RVW-02 · Review moderation · S · BE+FE
Admin: list reviews (filter by book, rating, reported), hide/unhide with a reason (audit-logged).
Hidden reviews don't count in averages.

---

## F5 — Insights (admin dashboard)

### ANA-01 · Reading events · M · BE+FE
- `reading_events (id, user_id NULL for guests, anon_id, book_id, chapter_id, kind: open|page|complete,
  seconds, created_at)`. The reader sends small batches (`POST /api/v1/events`), at most every 30 s.
- No content or personal text in events.

**Done when** reading a chapter produces sensible events; batching survives page close (`sendBeacon`).

### ANA-02 · Postgres → DuckDB sync (star schema) · M · BE
- `cmd/sync` (and a scheduled job inside the API later): DuckDB's `postgres` extension `ATTACH`es the
  database and copies new rows incrementally (by `id` / `created_at`).
- Model it as a **star schema** (lược đồ hình sao): `fact_reading`, `fact_review`, `dim_user`, `dim_book`,
  `dim_date` — the OLAP side of [OLTP vs OLAP](../content/oltp-vs-olap.md).
- The Go DuckDB driver needs **cgo**: switch the Docker build stage to a cgo toolchain and the runtime
  image to one with libc (see [architecture.md](architecture.md) → Known constraints).

**Done when** running the sync twice adds nothing new; counts match Postgres.
**Built (2026-12-15)** without `fact_review` (there are no reviews before RVW-01) and with an extra
`dim_chapter`. Events are loaded incrementally by `id`; dimensions are replaced on every run. How it
works, with real output: [knowledge/duckdb](../knowledge/duckdb/duckdb-basics-and-postgres-sync.md).
**Learn** cgo in Docker, incremental loads, dimensional modelling.

### ANA-03 · Dashboard API · M · BE
`GET /api/v1/admin/insights?from&to` →
- **Most-read books** ("best-selling" for now) and **top readers** (by minutes / chapters completed);
- **Best / worst rated** books (only books with ≥ 5 reviews, so one 5⭐ review doesn't win);
- plan distribution, sign-ups and active readers over time.

**Done when** numbers match hand-written SQL checks on a seeded dataset.
**Built (2026-12-15)** without best / worst rated books (there are no reviews before RVW-01). The
answer also carries KPI totals, `syncedAt` and `inSync`; `POST /api/v1/admin/insights/sync`
(`?mode=full` to rebuild) refreshes the DuckDB copy. Contract and metric definitions:
[content-flow.md](content-flow.md) → Insights dashboard. Why nobody keeps the DuckDB file open:
[knowledge/duckdb](../knowledge/duckdb/duckdb-basics-and-postgres-sync.md) section 7.

### ANA-04 · Dashboard UI · M · FE
`/admin/insights`: KPI tiles, trend charts, top-10 tables, period picker; same bento style. Build the
charts following the **dataviz** guidance (accessible colours in both themes).

**Done when** an admin can answer "which book is read most this month?" in one glance.
**Built (2026-12-15)** with no chart library: five KPI tiles, time read per day as a line, three
small bar charts (signed-in readers, chapters completed, sign-ups), two top-10 tables and learners
by plan. Every chart has a table view and can be read with the arrow keys; the colours passed the
dataviz palette validator on the card surface of both themes.

---

## F6 — Practice: run and watch queries

Idea from 2026-12-14, direction agreed, **not scheduled yet**. Reading stays reading: a chapter only
gets a small "See how it runs" button on an example; exercises live in their own practice area.

### PRC-01 · SQL playground in the browser · L · FE
- **DuckDB-WASM** runs inside the reader's own browser tab: every visitor gets a private database and
  the server never executes SQL typed by strangers (máy chủ không phải chạy SQL của người lạ).
  Many visitors therefore cost the server only static file downloads.
- Editor (CodeMirror, already in the project), Run, result table, error messages, a few sample
  datasets shipped as **Parquet** files. The engine is several MB: load it only when the panel opens.
- Decide the Markdown convention that marks an example as runnable (for instance a code fence
  starting with `sql run dataset=attempts`) **before** much content is written.

**Done when** a reader can run and edit a chapter's example query without leaving the page.

### PRC-02 · Step-by-step query flow · L · FE
- "Debugger" for one `SELECT`: step through the **logical order** FROM → WHERE → GROUP BY → HAVING →
  SELECT → ORDER BY → LIMIT. Each step shows the real intermediate table, obtained by running the
  query built up to that step in PRC-01's engine.
- Drawn as an isometric flow in the style of the home page's water plant: each step is a station,
  rows are drops, WHERE lets fewer drops through. Isometric 2D, not full 3D; honours reduced motion.
- First version: single-table queries. Joins and subqueries later.

**Done when** stepping through an example shows which rows survive each clause.

### PRC-03 · Real execution plan view · M · FE
- Run `EXPLAIN ANALYZE` and draw the operator tree with row counts and timings, next to PRC-02's
  logical order. The difference (for example a filter pushed down below a join) is the lesson:
  what you write is not the order the engine runs.

**Done when** a reader can compare "how I wrote it" with "how the engine ran it" for one query.

### PRC-04 · Exercises with automatic checking · L · FE+BE
- Practice area with tasks per topic; an answer is checked by comparing its result set with the
  expected one. Attempts and scores are stored per learner (feeds the dashboard).

**Done when** a learner can solve a task, get a pass/fail with the differing rows, and see past attempts.

---

## Still open

- Plan templates (names, prices, perks) — **you will provide**; PLN-01 seeds placeholders until then.
- Email features (verification, password reset) — need an email provider; not planned yet.
- Search across books — not requested yet.
