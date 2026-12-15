# How to run DE Hub

Step-by-step, for when you forget. Commands are for **PowerShell in VSCode**, run from the repo
root (`Knowledge-DE-HUB/`) unless a step says `cd`.

## TL;DR — every day

```powershell
# 0. Open Docker Desktop and wait for "Engine running"
docker compose --profile api up -d          # 1. Postgres + Go API (in Docker)
cd frontend; npm run dev                    # 2. the UI
# 3. open http://localhost:5173  →  sign in  →  done
```

Stop: `Ctrl + C` in the UI terminal, then `docker compose --profile api down`.

**Working on the Go code?** Use the `dev` profile instead of `api` — the API restarts by itself
when you save a `.go` or `.sql` file (hot reload):

```powershell
docker compose --profile dev up --build      # keep this terminal open: you see the API logs live
```

The first start compiles everything (≈ 1 min); after that a save → running API takes ≈ 5–12 s.

---

## What you need

| Tool | Needed? | Check |
|---|---|---|
| [Node.js](https://nodejs.org/) 24+ | ✅ yes | `node --version` |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | ✅ yes (runs Postgres and the Go API) | `docker ps` prints a table |
| [Go](https://go.dev/dl/) 1.27+ | ❌ optional — only to run the API outside Docker | `go version` |

You do **not** need Go installed: the API is compiled inside Docker (multi-stage build — build
nhiều giai đoạn, Go chỉ có trong image build).

## First time only

```powershell
cd frontend
npm install
cd ..
```

Run `npm install` again only when `frontend/package.json` changes (e.g. after `git pull`).

## Start

### 1. Docker Desktop
Open it from the Start menu and wait until the bottom-left says **Engine running**.
Check: `docker ps` prints a table (it may already list other projects' containers — that's fine).

### 2. Postgres + Go API
```powershell
docker compose --profile api up -d --build
```
- `--profile api` → also start the API (without it only Postgres starts)
- `--build` → rebuild the API image from `backend/` (needed the first time and after Go changes)
- `-d` → run in the background

Three containers start: `dehub-postgres`, then `dehub-migrate` (applies the schema migrations and
**exits** — that is normal), then `dehub-api`.

Check:
```powershell
docker compose --profile api ps -a   # postgres "Up (healthy)", migrate "Exited (0)", api "Up"
```
Open <http://localhost:8080/api/v1/health> → `{"status":"ok","database":"up","version":"dev"}`.

### Import the initial bookshelf (once per database)

After building the new API image, from repo root:

```powershell
docker compose --profile api run --rm --no-deps -T -v "./content:/content:ro" --entrypoint /ingest api --content-dir /content --dry-run
docker compose --profile api run --rm --no-deps -T -v "./content:/content:ro" --entrypoint /ingest api --content-dir /content
```

Safe to repeat: existing DB edits are preserved. A new/empty database shows an empty
shelf until imported. Do not add `--overwrite` unless replacing seed fields is intended.
Details and native Go commands: [content-flow.md](content-flow.md).

### 3. UI
```powershell
cd frontend
npm run dev
```
Open <http://localhost:5173>. Keep this terminal open — the UI reloads by itself when you save a file.

### 4. Create an account once, then sign in

From the repo root after building/starting the API:

```powershell
docker compose --profile api run --rm --entrypoint /admin api create-user --email admin@example.com --name "Admin" --role admin
docker compose --profile api run --rm --entrypoint /admin api create-user --email reader@example.com --name "Reader" --role user
```

Enter and confirm each password at the hidden terminal prompt (at least 10 characters,
at most 72 UTF-8 bytes). Use your own email/name; never pass passwords in flags or chat.
The CLI needs an interactive terminal, so do not use `-T`.

Open `/login`, enter email/password. **Learner** lands on `/`; **Admin** lands on `/admin`
and has no reading area. Sign out from the account menu before switching accounts. Admin can now open `/admin/books` to manage drafts, chapters and publication; see [admin-content-flow.md](admin-content-flow.md).
Sessions use a server cookie and survive refresh; the demo role picker is removed.
There is no public sign-up yet (ACCT-01). Full behavior: [auth-flow.md](auth-flow.md).

On Linux with nvm, use `nvm use 24` before running frontend commands. The local `.env`
may set `POSTGRES_PORT=5433` to avoid another project's 5432; keep that setting.

## Stop

```powershell
# in the UI terminal
Ctrl + C
# Postgres + API (your data is kept)
docker compose --profile api down
```
`docker compose down -v` also **deletes the database** (the `pgdata` volume).
Stopping DE Hub never touches containers of other projects.

## Addresses

| What | URL / port |
|---|---|
| UI (Vite dev server) | <http://localhost:5173> |
| API health | <http://localhost:8080/api/v1/health> · liveness <http://localhost:8080/healthz> |
| Postgres | `localhost:${POSTGRES_PORT}` (default 5432; local `.env` may use 5433) · user / password / db: `dehub` / `dehub` / `dehub` |

In dev the UI forwards `/api/*` to `localhost:8080` (Vite proxy), so the browser never deals with CORS.

## After you change code

| Changed | Do |
|---|---|
| `frontend/**` | nothing — the page updates on save |
| `backend/**` (Go) | with the `dev` profile: nothing — air rebuilds and restarts the API on save. With `api`: `docker compose --profile api up -d --build` |
| `backend/migrations/*.sql` | `dev` profile: applied automatically on save. `api` profile: re-run `docker compose --profile api up -d --build` |
| `content/*.md` | refresh the page (notes are read from `content/` until the API serves them — BE-13) |
| `frontend/package.json` | `cd frontend; npm install` |

## Useful commands

| Task | Command |
|---|---|
| API logs (live) | `docker compose logs -f api` (or `api-dev` with the dev profile) |
| Migration status | `docker compose --profile api run --rm migrate status` |
| Roll back the last migration | `docker compose --profile api run --rm migrate down` |
| Backend DB tests (destructive, needs a `_test` database) | `docker exec dehub-postgres createdb -U dehub dehub_test` once, then `cd backend; $env:TEST_DATABASE_URL="postgres://dehub:dehub@localhost:5432/dehub_test?sslmode=disable"; go test ./...` |
| Copy Postgres → DuckDB (analytics store behind `/admin/insights`) | `dev` profile: `docker exec dehub-api-dev go run ./cmd/sync` · `api` profile: `docker compose --profile api run --rm --no-deps --entrypoint /sync api`. Prints row counts for both sides; add `--full` to empty the facts and load them again. The first run downloads DuckDB's postgres extension (58 MB), so it needs internet once. It can run while the API is up; **Refresh data** on `/admin/insights` does the same from the browser. |
| SQL shell in Postgres | `docker exec -it dehub-postgres psql -U dehub -d dehub` (quit: `\q`) |
| Frontend auth client tests | `cd frontend; npm test` |
| Frontend lint / build | `cd frontend; npm run lint; npm run build` |
| Backend tests (needs Go) | `cd backend; go test ./...` |
| Backend format + vet (needs Go) | `cd backend; gofmt -l .; go vet ./...` |
| Production preview of the UI | `cd frontend; npm run build; npm run preview` → <http://localhost:4173> |

## Changing SQL queries (BE-05)

Write queries in `backend/queries/*.sql`; the schema comes from the Goose migrations in
`backend/migrations/`. Regenerate the typed Go code after changing queries or schema.
Use **sqlc v1.31.1**, matching CI. Normal app startup does not need this step.

If sqlc is installed, run `cd backend` then `sqlc generate`. Or use Docker:

```powershell
# From the repo root, PowerShell
cd backend
docker run --rm -v "${PWD}:/src" -w /src sqlc/sqlc:1.31.1 generate
```

```bash
# From the repo root, Linux / zsh / bash; preserve ownership of generated files
cd backend
docker run --rm --user "$(id -u):$(id -g)" -v "${PWD}:/src" -w /src sqlc/sqlc:1.31.1 generate
```

Commit the query/config changes together with `backend/internal/platform/dbgen/*.go`. Do not hand-edit
generated files: CI regenerates them and fails if they differ or new generated files are missing.

For store and transaction integration tests, `TEST_DATABASE_URL` must name a disposable
database ending in `_test`, and its role needs `CREATEDB`. Each store/transaction test creates
and drops its own database, so it can run alongside the migration tests. Without the variable,
database tests skip. CI provides a disposable PostgreSQL instance and runs `go test -race ./...`.

## Optional: run the API with Go installed

Faster to iterate than rebuilding the Docker image.

```powershell
winget install GoLang.Go             # then close and reopen VSCode
docker compose up -d                 # Postgres only (no --profile api)
cd backend
go run ./cmd/migrate up               # create/update schema before auth uses it
go run ./cmd/api                     # → "api listening addr=:8080"
```
`go run` reads process environment, not the repo `.env` automatically. Export the correct
`DATABASE_URL` first when your local database uses a different port.

Don't run this and the Docker API at the same time — both want port 8080.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified` | Docker Desktop isn't running (or still starting). Open it, wait for **Engine running**. |
| `port is already allocated` (5432 / 8080) | Something else uses the port. 8080: a `go run` API is still running — stop it. 5432: copy `.env.example` to `.env`, set `POSTGRES_PORT=5433`, re-run compose (the Docker API is unaffected; for `go run` also set `$env:DATABASE_URL="postgres://dehub:dehub@localhost:5433/dehub?sslmode=disable"`). |
| Status pill says **API offline** | The API isn't running → step 2. |
| Status pill says **DB down** | Postgres isn't healthy → `docker compose --profile api ps`, then `docker compose logs postgres`. |
| Port 5173 already in use | An old `npm run dev` is still running in another terminal — close it. |
| The water-plant background is missing | The window is narrower than 640px (it hides on small screens). |
| Stuck on the wrong account | Avatar → Sign out, then enter the other account. Deleting localStorage no longer changes authorization. |
| Cannot sign in after rebuilding | Create the first account using step 4; the old demo role cards are gone. |
| Session not kept | Use the same host throughout (`localhost` or `127.0.0.1`). `APP_ENV=prod` requires HTTPS for Secure cookies. |
| CLI says interactive terminal required | Run in a terminal with a TTY; remove `-T` and do not pipe passwords. |
| `go` downloads fail with `TLS handshake timeout` (company network) | `$env:GODEBUG="tlsmlkem=0"` before `go get` / `go mod tidy` (some firewalls drop Go's large post-quantum TLS hello). Docker builds are not affected. |
| `dehub-migrate` exited with an error | `docker compose logs migrate` — usually a SQL error in the newest migration. Fix the file (never edit one that already ran elsewhere) and start again. |
| `go : The term 'go' is not recognized` | Go isn't installed or VSCode wasn't restarted after installing. You can skip Go — use the Docker API. |
| `npm warn allow-scripts … esbuild` during install | Harmless; the build works. |

## Where things are

| Folder / file | What |
|---|---|
| `frontend/` | React + Vite + TypeScript UI |
| `backend/` | Go API (`cmd/api` = entrypoint, `internal/` = app code) |
| `content/` | Markdown notes (import format — [ADR-0003](adr/0003-postgres-owns-content.md)) |
| `knowledge/` | Working notes that later become docs or chapters (not imported into the app) |
| `docker-compose.yml` | Postgres + API services |
| [docs/roadmap.md](roadmap.md) | Phases and what's done |
| [docs/backend-tickets.md](backend-tickets.md) | Backend foundation backlog (auth, schema…) — progress tracker |
| [docs/feature-tickets.md](feature-tickets.md) | Product features backlog (book CRUD, reader v2, plans, reviews, dashboard) — progress tracker |
| [docs/roles.md](roles.md) | Who can open what |
| [docs/architecture.md](architecture.md) · [docs/design-system.md](design-system.md) | How it's built · how it looks |
