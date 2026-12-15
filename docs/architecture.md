# Architecture

> Status: backend foundation and real sign-in through BE-10, reorganized as a modular monolith.
> Target features remain marked as planned. Read [backend-structure.md](backend-structure.md)
> for the current package layout and [backend-tickets.md](backend-tickets.md) for progress.

## Goals

The hub serves one purpose: **store, learn and practice Data Engineering knowledge**.

1. **Second brain** — write notes fast, find them again.
2. **Learning roadmap** — follow an ordered path and track progress.
3. **Interview prep + labs** — quizzes, flashcards, SQL practice, runnable labs.
4. **Portfolio** — hosted publicly later, so the backend is built properly from day one.

A secondary goal is **learning the tech stack itself** (Go, React, PostgreSQL, DuckDB).

## Stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React + Vite + TypeScript | Modern SPA; Vite instead of Next.js because the backend is a separate Go service |
| Backend | Go, `net/http` + [chi](https://github.com/go-chi/chi), `log/slog` | Small, explicit, close to the standard library |
| OLTP store | PostgreSQL ([pgx](https://github.com/jackc/pgx)) | App data: notes, users, progress, quiz attempts — see [ADR-0001](adr/0001-postgres-oltp-duckdb-olap.md) |
| OLAP store | DuckDB | Analytics, full-text search, SQL playground datasets |
| Content | PostgreSQL (`books`, `chapters`); Markdown in `content/` is the import format | Admins edit content in the UI — see [ADR-0003](adr/0003-postgres-owns-content.md) |
| Local infra | Docker Compose | One command to start Postgres (and later lab services) |
| CI | GitHub Actions | gofmt, vet, test, build + eslint, build |

## Data flow

```mermaid
flowchart LR
    MD["content/*.md<br/>(seed / bulk import)"] -->|"cmd/ingest<br/>(parse frontmatter + body)"| PG[("PostgreSQL<br/>OLTP · owns content")]
    ADM["Admin UI"] -->|"content CRUD"| API
    FE["React SPA"] -->|"REST /api/v1"| API["Go API"]
    API -->|"read / write"| PG
    PG -->|"sync job<br/>(DuckDB postgres extension)"| DDB[("DuckDB<br/>OLAP")]
    API -->|"stats, search"| DDB
    FE -.->|"SQL Playground<br/>(Phase 2)"| WASM["DuckDB-WASM<br/>in the browser"]
```

- **Write path (OLTP):** admins create and edit books/chapters through the API; `cmd/ingest`
  seeds or bulk-imports Markdown. User actions (progress, quiz attempts) also go to Postgres.
  Many small transactions → row store.
- **Read/analyze path (OLAP):** a sync job copies Postgres tables into DuckDB; the API
  queries DuckDB for aggregations ("weakest topics this month") and search. Few big
  scans → column store.
- **SQL Playground:** runs DuckDB-WASM *in the browser*, so untrusted user SQL never
  executes on the server.

This mirrors a real data platform in miniature: **source system (OLTP) → pipeline → warehouse (OLAP)**.

## Database schema (v1)

Migration [`backend/migrations/00001_init.sql`](../backend/migrations/00001_init.sql) (ticket BE-04).
Normalised OLTP tables; `updated_at` is maintained by a trigger.

```mermaid
erDiagram
    users ||--o{ sessions : "signs in with"
    users |o--o{ audit_log : "acts in"
    books ||--o{ chapters : contains

    users {
        uuid id PK
        citext email UK
        text name
        text password_hash "NULL = Google-only (ACCT-02)"
        text role "admin | user"
        bool is_active
        timestamptz last_login_at
    }
    sessions {
        uuid id PK
        uuid user_id FK
        bytea token_hash UK "SHA-256 of the cookie token"
        timestamptz expires_at
        inet ip
    }
    books {
        uuid id PK
        text slug UK
        text title
        text cover_color "#RRGGBB"
        smallint spine_width
        smallint height
        int position UK "deferrable"
        text status "draft | published"
    }
    chapters {
        uuid id PK
        uuid book_id FK
        text slug UK
        text title
        text_array tags
        text body_md
        int position "unique per book, deferrable"
        text status "draft | published"
    }
    audit_log {
        bigint id PK
        uuid actor_id FK "SET NULL on user delete"
        text action "e.g. book.create"
        text entity
        jsonb details
    }
```

- **Sessions** store only a hash of the cookie token, so a database leak can't be replayed as logins.
- **Positions** are `UNIQUE … DEFERRABLE`: two books or chapters can swap places inside one transaction.
- **audit_log** replaces `git log` as content history ([ADR-0003](adr/0003-postgres-owns-content.md)).
- Later migrations add access tiers (ACC-01), plans (PLN-01) and reading data (RDR / ANA tickets).

## Repository layout

```
Knowledge-DE-HUB/
├── backend/            Go module
│   ├── cmd/api/        HTTP API entrypoint
│   ├── cmd/migrate/    schema migrations (up / down / status / version)
│   ├── cmd/ingest/     YAML/Markdown → Postgres importer
│   ├── migrations/     versioned SQL files, embedded into the binaries
│   └── internal/       app, modules, platform, apperr, testutil
├── frontend/           React + Vite + TS
├── content/            Markdown notes (the knowledge itself)
├── labs/               (Phase 2) one folder per hands-on lab, each with docker-compose
├── docs/               architecture, roadmap, ADRs
├── docker-compose.yml  local Postgres
└── .github/workflows/  CI
```

The module/layer layout, field locations, interface/implementation rules and implemented
versus scaffolded parts are documented in [backend-structure.md](backend-structure.md).

Real authentication and account provisioning are documented in [auth-flow.md](auth-flow.md).

## Data access (BE-05)

sqlc compiles SQL into typed Go functions: **migration schema + named queries → generated
models and query methods**. Queries run through the existing pgx pool; sqlc is a development
tool, so running the API does not need sqlc installed.

- `backend/sqlc.yaml` pins the output layout and uses `pgx/v5`.
- `backend/queries/*.sql` is the source of queries; `backend/internal/platform/dbgen` is generated and
  committed. Never edit generated Go files directly. CI uses sqlc **v1.31.1** and rejects drift.
- `modules/users/repository/impl` and `modules/content/repository/impl` wrap generated queries with operation context and
  domain errors. Missing rows map to `apperr.ErrNotFound`; unique violations map to
  `apperr.ErrConflict`, preserving the original Postgres error for diagnostics.
- Nullable text uses pointers (including `users.password_hash`). Generated rows retain pgx
  types; repository mappers return module entities with string UUIDs and standard time types.
  Future controllers must use response DTOs so password hashes cannot be exposed.
- `GetBookBySlug` / `GetChapterBySlug` include drafts for internal management/import work.
  `Published` methods require both book and chapter to be published. Access-tier enforcement
  is still planned in ACC-02; the stores do not authenticate or authorize callers.

For an atomic workflow, call `postgres.WithTx(ctx, pool, func(tx pgx.Tx) error { ... })`
and create the repository implementations with `userimpl.New(tx)` / `contentimpl.New(tx)` inside the callback. A nil
callback error commits; an error or panic rolls back. Deferred position constraints are
checked at commit and mapped to conflict there too.

Repository/transaction integration tests create and drop a separate database per test, using a
role with `CREATEDB` on the server in `TEST_DATABASE_URL` (which must name a `_test` database).
This keeps them isolated from the migration tests that drop tables/extensions.

## Deployment (Phase 3, planned)

- Build the frontend and embed `frontend/dist` into the Go binary with `go:embed` →
  **one binary** serves both API and UI.
- Postgres: managed free tier (Neon / Supabase) or a container on a VPS.
- DuckDB is a single file → needs **one instance with a persistent volume** (Fly.io
  volume or VPS disk). It is a derived store, so it can always be rebuilt from Postgres.

## Known constraints

- **DuckDB locks its file per process.** A process that has the file open for writing blocks
  every other process, readers included, and a reader blocks a writer. So nobody keeps the
  file open: the API and `cmd/sync` open it, do one piece of work and close it
  (`platform/duckdb.Store`), waiting up to 8 seconds for the other side. A longer wait is
  answered with `503` and `Retry-After`.
- **The Go DuckDB driver needs cgo** (a C compiler). On Windows, develop the DuckDB parts
  in WSL or Docker, or install MinGW-w64 gcc. Since ANA-02 the Docker images are Debian-based
  (`golang:1.27-bookworm`; runtime distroless `cc`) because the driver links DuckDB's prebuilt
  static library and `libstdc++`. Since ANA-03 the API reads DuckDB too, so `/api` and `/sync`
  are both built with cgo (`migrate`, `admin` and `ingest` are not). Measured costs: the API
  binary grew from 19 MB to 111 MB (91 MB stripped), and a hot-reload relink in the dev
  container takes 13–19 s instead of about 3 s. The runtime image was 35 MB before DuckDB and
  223 MB with only `/sync` on cgo; it is 328 MB now. Linking DuckDB as a shared library
  (`-tags=duckdb_use_lib`) might shorten the relink; it was not tried.
- **Only `internal/app/analyticswire` may pull DuckDB into a program.** `cmd/migrate`, `cmd/admin`
  and `cmd/ingest` are built with `CGO_ENABLED=0`; one import of DuckDB anywhere below them
  breaks the image build. `internal/architecture/cgo_test.go` checks it with `go list -deps`.
- **The sync downloads DuckDB's postgres extension on its first run** (58 MB) from DuckDB's
  extension server into `DUCKDB_EXTENSION_DIR` (the `/data` volume in Docker). A host without
  internet access cannot run the first sync.
