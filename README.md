# DE Knowledge Hub

A personal hub to **store, learn and practice Data Engineering** — notes, a learning
roadmap, interview prep and hands-on labs — built as a real full-stack app so the
tech is part of the learning.

| Layer | Tech |
|---|---|
| Frontend | React · Vite · TypeScript |
| Backend | Go · chi · pgx |
| App data (OLTP) | PostgreSQL |
| Analytics (OLAP) | DuckDB *(Phase 2)* |
| Content | PostgreSQL drafts + published versions; Markdown/YAML seed in [`content/`](content/) |

Read more: [architecture](docs/architecture.md) · [roadmap](docs/roadmap.md) ·
[decisions (ADRs)](docs/adr/) · [backend tickets](docs/backend-tickets.md) ·
[feature tickets](docs/feature-tickets.md) · [backend structure](docs/backend-structure.md)

> 🏃 **Forgot how to run it? → [docs/how-to-run.md](docs/how-to-run.md)** (step by step, troubleshooting)

## Current flow (2026-12-09)

- Learner: sign in → shelf → read the last published book/chapter in pages or scroll mode.
- Admin: Books → Book & cover / Write chapters → edit beside a live preview → Save draft → Publish.
- Saving an edit to a published item keeps the previous learner version visible.
  Typing/preview never writes to the server. Unpublish and confirmed delete are explicit actions.
- Cover colours/shape/image URL and CodeMirror/reader preview are ready. Upload, autosave,
  revision history, access tiers, user management and dashboard remain tracked work.

[Admin workflow/API](docs/admin-content-flow.md) · [Draft/publication decision](docs/adr/0005-drafts-and-publications.md)

## Prerequisites

- [Go](https://go.dev/dl/) 1.27+ — Windows: `winget install GoLang.Go`
- [Node.js](https://nodejs.org/) 24+
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running)

## Quick start

```bash
# 1. Start PostgreSQL
docker compose up -d

# 2. Start the API  ->  http://localhost:8080/api/v1/health
cd backend
go run ./cmd/migrate up
go run ./cmd/ingest --dry-run
go run ./cmd/ingest
go run ./cmd/api

# 3. Start the UI (new terminal)  ->  http://localhost:5173
cd frontend
npm install
npm run dev
```

Create your first account once using a hidden password prompt:

```bash
docker compose --profile api run --rm --entrypoint /admin api create-user --email reader@example.com --name "Reader" --role user
```

Use `--role admin` for the management area. With Docker, build the API image first
using the Docker quick-start below. With local Go, use `go run ./cmd/admin create-user ...`
from `backend/` and export the correct `DATABASE_URL`. Login is real; no demo role picker
or public sign-up. See [auth flow and setup](docs/auth-flow.md).

### No Go installed? Run the API in Docker

```bash
docker compose --profile api up -d --build   # Postgres + Go API (built inside Docker)
cd frontend && npm install && npm run dev    # UI as usual
```

Rebuild after changing Go code: `docker compose --profile api up -d --build` (also applies migrations).
Stop everything: `docker compose --profile api down`.

Settings come from environment variables; defaults match `docker-compose.yml`. See
[`.env.example`](.env.example) for the full list.

## Common commands

| Task | Command |
|---|---|
| Backend tests | `cd backend && go test ./...` |
| Backend lint | `cd backend && gofmt -l . && go vet ./...` |
| Frontend lint / build | `cd frontend && npm run lint && npm run build` |
| Stop Postgres | `docker compose down` (add `-v` to delete data) |

## Repository layout

```
backend/    Go API (cmd/ = entrypoints, internal/ = app code)
frontend/   React app
content/    Markdown notes — the knowledge itself
docs/       Architecture, roadmap, ADRs
```

Content seed/import and API reader: [docs/content-flow.md](docs/content-flow.md).
