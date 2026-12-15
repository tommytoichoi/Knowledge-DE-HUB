# DuckDB: what it is, and how the hub copies PostgreSQL into it

Raw material for later docs and book chapters. It was written while building ticket ANA-02
(PostgreSQL → DuckDB sync) on 2026-12-15.

**How to read it.** Every output block below was produced on this machine with **DuckDB v2.0.1**,
through the Go driver `github.com/duckdb/duckdb-go/v2 v2.20001.0`, in a Debian (bookworm) container
next to the hub's PostgreSQL 17. Things that were *not* tried are listed in
[Not checked](#not-checked), so nothing here is passed on from memory as if it were tested.
Outputs that show 37 events come from a disposable test database; the two-run report in section 5
comes from the dev database (87 events). Long outputs are shortened to the lines that matter.

## 1. "Isn't DuckDB just a tool for reading Parquet files?"

Reading Parquet is one feature. DuckDB itself is a **database**: an *in-process analytical database*
(cơ sở dữ liệu phân tích chạy ngay trong chương trình, không có server riêng). The usual short
description is "SQLite for analytics".

- **In-process** (trong tiến trình): there is no DuckDB server to start. It is a library; the program
  that uses it *is* the database engine. In the hub that program is `cmd/sync`.
- **Analytical** (phân tích): it stores data by column and is built for queries that read many rows
  and return a summary (totals, averages, top-10 lists).

It can be used in three ways, and they can be mixed in one query.

| Way | What it means | In the hub |
|---|---|---|
| Query files where they are | `SELECT ... FROM 'file.parquet'`: no loading step | Not used yet (planned for practice datasets) |
| Its own database file | Tables, keys, transactions, all kept in one file | **Yes**: `analytics.duckdb` |
| Attach another database | An extension makes PostgreSQL tables readable from DuckDB | **Yes**: that is how the sync reads |

### 1.1 Query files where they are

```sql
COPY fact_reading TO '/work/out/fact_reading.parquet' (FORMAT parquet);
SELECT count(*) AS rows, min(event_id) AS first_id, max(event_id) AS last_id
FROM '/work/out/fact_reading.parquet';
```

```text
rows=37 | first_id=1 | last_id=37
```

The Parquet file carries its own column types, so DuckDB needs no table definition:

```sql
DESCRIBE SELECT * FROM '/work/out/fact_reading.parquet';
```

```text
event_id   BIGINT
date_key   INTEGER
user_id    UUID
anon_id    VARCHAR
book_id    UUID
chapter_id UUID
kind       VARCHAR
seconds    INTEGER
created_at TIMESTAMP WITH TIME ZONE
```

CSV works the same way:

```sql
COPY (SELECT kind, count(*) AS events FROM fact_reading GROUP BY kind ORDER BY kind)
  TO '/work/out/kinds.csv' (HEADER);
SELECT * FROM read_csv('/work/out/kinds.csv');
```

```text
kind=complete | events=2
kind=open     | events=17
kind=page     | events=18
```

This is the use most people meet first, and it is where the "Parquet reader" idea comes from.

### 1.2 Its own database file

Opening DuckDB with a path creates a normal database in that one file. Checked here:

- `CREATE TABLE ... PRIMARY KEY`, `CREATE SEQUENCE` and `nextval()` work.
- Transactions work: the whole sync is one `BEGIN ... COMMIT`; an error rolls everything back.
- The data is still there after the program closes the file and opens it again (the test suite
  does exactly that and counts the rows).

```sql
SELECT database_name, type, readonly FROM duckdb_databases() WHERE NOT internal;
```

```text
database_name=analytics | type=duckdb   | readonly=false
database_name=pg        | type=postgres | readonly=true
```

### 1.3 Attach another database

```sql
INSTALL postgres;   -- downloads the extension once
LOAD postgres;
ATTACH 'postgres://user:password@postgres:5432/dehub' AS pg (TYPE postgres, READ_ONLY);

SELECT (SELECT count(*) FROM pg.public.reading_events) AS in_postgres,
       (SELECT count(*) FROM fact_reading)             AS in_duckdb;
```

```text
in_postgres=37 | in_duckdb=37
```

`pg.public.reading_events` is the live table in PostgreSQL; `fact_reading` is a table in the DuckDB
file. One query read both. `READ_ONLY` means DuckDB cannot change the application's data.

## 2. Why copy the data at all? OLTP and OLAP

| | OLTP (xử lý giao dịch) | OLAP (xử lý phân tích) |
|---|---|---|
| In the hub | PostgreSQL | DuckDB |
| Typical query | "save this bookmark", "load this chapter" | "minutes read per book per week" |
| Rows touched | A few, found through an index | Most of a table |
| Storage | By row | By column |

A dashboard question needs one or two columns of every row. A column store reads only those
columns. The query plan shows it: the scan lists `kind` and nothing else (plan shortened to two of
its operators).

```sql
EXPLAIN SELECT kind, count(*) FROM fact_reading GROUP BY kind;
```

```text
Hash Group By   Groups: #0, Aggregates: count_star()
Seq Scan        Table: analytics.main.fact_reading, Projections: kind
```

Reasons the hub keeps a second store:

1. **The app's database is left alone.** Reports run on the copy, not on the database that serves
   readers.
2. **The copy has a shape made for questions** (the star schema below), not for the app's writes.
3. **Learning.** This is how real data platforms are built, at a size one person can read.

An honest note: with 87 reading events PostgreSQL would answer every dashboard query instantly.
The hub does not *need* DuckDB for speed today, and no speed comparison was measured.

## 3. What "sync" means

A **sync job** (tác vụ đồng bộ) copies rows from the source (PostgreSQL) into the analytics store
(DuckDB, the *warehouse*: kho dữ liệu phân tích). It runs on demand; nothing is copied in between.

```text
PostgreSQL (app writes here)                 DuckDB file (reports read here)
  users, user_plans  ─────── copy all ─────▶  dim_user
  books              ─────── copy all ─────▶  dim_book
  chapters           ─────── copy all ─────▶  dim_chapter
  reading_events     ─── only new rows ────▶  fact_reading
  (no such table)    ───── generated ──────▶  dim_date
```

The copy itself is plain SQL running inside DuckDB. No CSV export, and no Go loop that moves rows
one by one:

```sql
INSERT OR IGNORE INTO fact_reading
SELECT e.id, CAST(strftime(CAST(e.created_at AS DATE), '%Y%m%d') AS INTEGER),
       e.user_id, e.anon_id, e.book_id, e.chapter_id, e.kind, e.seconds, e.created_at
FROM pg.public.reading_events e
WHERE e.id > ?;
```

Run it:

```powershell
docker exec dehub-api-dev go run ./cmd/sync                                   # dev profile
docker compose --profile api run --rm --no-deps --entrypoint /sync api        # api profile
# add --full to empty the facts and load everything again
```

## 4. The star schema

A **star schema** (lược đồ hình sao) has one **fact table** (bảng sự kiện) in the middle and
**dimension tables** (bảng chiều) around it.

- A **fact** is something that happened: one row per reading event. It holds keys and numbers.
- A **dimension** describes the who, what and when: names, titles, calendar fields.

| Table | One row per | Main columns |
|---|---|---|
| `fact_reading` | reading event | `event_id`, `date_key`, `user_id` (NULL for a guest), `book_id`, `chapter_id`, `kind`, `seconds` |
| `dim_user` | account | `name`, `role`, `is_active`, `plan_code`, `created_at` |
| `dim_book` | book | `slug`, `title`, `status`, `position` |
| `dim_chapter` | chapter | `book_id`, `slug`, `title`, `status`, `access_level` |
| `dim_date` | calendar day | `date_key`, `date`, `year`, `quarter`, `month`, `iso_week`, `weekday`, `is_weekend` |

Design choices worth explaining in a chapter:

- **`date_key` is the day written as a number**, e.g. `20261211`. It is readable, sorts correctly
  and joins to `dim_date`.
- **`dim_date` is generated, not copied.** PostgreSQL has no calendar table. The sync builds one
  row per day from the first event or sign-up up to today, so a day with no reading still exists
  and a chart can show it as zero.
- **No email and no password hash** go into the warehouse. A report needs a name and a role; the
  rest stays in PostgreSQL. A test checks that no such column exists.
- **`fact_review` is missing on purpose**: the hub has no reviews yet (ticket RVW-01).

A typical star-schema question joins the fact to the dimensions it needs:

```sql
SELECT d.date, d.weekday_name, b.title, count(*) AS events, sum(f.seconds) AS seconds
FROM fact_reading f
JOIN dim_date d USING (date_key)
JOIN dim_book b USING (book_id)
GROUP BY ALL
ORDER BY d.date, seconds DESC;
```

```text
date=2026-12-15 | weekday_name=Tuesday | title=Foundations | events=37 | seconds=251
```

(`GROUP BY ALL` is DuckDB shorthand for "group by every column that is not an aggregate".)

## 5. Incremental load: copy only what is new

Copying every event on every run would work today and be wasteful later. An **incremental load**
(nạp tăng dần) copies only the new rows.

- **Watermark** (mốc đã nạp tới): the highest `event_id` already in the warehouse. Only ids above
  it are new.
- **Lookback** (đọc lùi lại một đoạn): each run reads again from 1000 ids *below* the watermark.
  PostgreSQL hands out an id when a row is inserted, not when its transaction commits, so a row
  with a lower id can become visible after a higher one was already copied. Reading a little
  below the watermark catches it. (The id behaviour is general PostgreSQL knowledge, not something
  provoked here; the test imitates a late row by deleting one event from the warehouse and
  checking that the next run brings it back.)
- **Idempotent** (chạy lại bao nhiêu lần kết quả vẫn thế): `event_id` is the primary key and the
  statement is `INSERT OR IGNORE`, so a row that is already there is skipped. Running the sync
  twice cannot double anything.

Two runs in a row on the dev database (2026-12-15):

```json
{ "mode": "incremental", "factReadingAdded": 87, "dateRows": 2,
  "tables": [ { "table": "dim_user",     "source": 2,  "warehouse": 2 },
              { "table": "dim_book",     "source": 11, "warehouse": 11 },
              { "table": "dim_chapter",  "source": 46, "warehouse": 46 },
              { "table": "fact_reading", "source": 87, "warehouse": 87 } ],
  "inSync": true }
```

```json
{ "mode": "incremental", "factReadingAdded": 0, "inSync": true }
```

Other rules of the hub's sync:

- **Dimensions are replaced whole** on every run (`DELETE` then `INSERT ... SELECT`). They are
  small, and this picks up renames, new rows and deletions with no extra logic.
- **Everything happens in one transaction.** A failed run leaves the warehouse as it was.
- **Deleted events are not noticed by an incremental run.** If rows are deleted in PostgreSQL
  (deleting a book deletes its events), the warehouse still has them, the counts differ and the
  report says `"inSync": false`. `--full` empties the facts and loads them again.
- **The warehouse keeps a log of its runs** in the table `sync_runs` (test database, three runs):

```text
run_id=1 | mode=incremental | fact_reading_added=37 | in_sync=true
run_id=2 | mode=incremental | fact_reading_added=0  | in_sync=true
run_id=3 | mode=full        | fact_reading_added=37 | in_sync=true
```

### Which day does an event belong to?

Timestamps are stored in UTC. A report by day has to pick a time zone first. The hub sets
`SET TimeZone = 'Asia/Ho_Chi_Minh'` (variable `ANALYTICS_TIMEZONE`) before loading, so:

```text
event at 2026-12-10 18:30 UTC  →  01:30 on 11 December in Viet Nam  →  date_key 20261211
```

Without this, evening reading in Viet Nam would be counted on the wrong day.

## 6. Practical facts found on the way

- **The Go driver is C++ behind cgo.** `cgo` lets Go call C code; a build needs a C toolchain and
  `CGO_ENABLED=1`. The driver links DuckDB's prebuilt static library (127 MB for linux-amd64, with
  the Parquet, JSON and ICU extensions built in) plus `libstdc++`.
- **Docker images changed for it.** Build and dev images moved from Alpine to Debian
  (`golang:1.27-bookworm`); the runtime image moved from distroless `static` to distroless `cc`,
  which has the C/C++ runtime libraries. `/sync` and, since the dashboard API, `/api` are built
  with cgo.
- **Sizes.** The `/sync` binary is 89 MB. `docker images` showed the runtime image at 35 MB
  before DuckDB, 223 MB with `/sync`, and 328 MB once `/api` links DuckDB too.
- **One import is enough to need cgo.** A Go program links every package it imports, directly or
  through other packages. When the shared wiring package `internal/app` imported DuckDB,
  `cmd/admin` and `cmd/ingest` (built with `CGO_ENABLED=0`) stopped building, although neither
  uses DuckDB. The Go tests did not show it, because they run with cgo on; the Docker image
  build did. The DuckDB wiring now lives in its own package, `internal/app/analyticswire`, and a
  test runs
  `go list -deps ./cmd/admin ...` to keep DuckDB out of the pure-Go commands.
- **The first cgo build is slow**: about 2.5 to 3 minutes here; later builds use the cache.
- **Linking is slower for good.** Once the API imported DuckDB, its binary grew from 19 MB to
  111 MB (91 MB with `-ldflags '-s -w'`), and relinking after a code change took 13 to 19 seconds
  instead of about 3. The gold linker was slower still (33 to 42 seconds).
- **The postgres extension is not built in.** `INSTALL postgres` downloads it (58 MB on disk) on
  the first run, into a folder named after the DuckDB version (`extensions/v2.0.1/`). The hub
  points `extension_directory` at the `/data` volume so the download happens once.
- **`SET` belongs to a connection.** Go's `database/sql` is a connection pool. The hub limits the
  pool to one connection so that `SET TimeZone` and every later statement share it.
- **`ATTACH` and `SET` take no bind parameters.** The values are written as quoted SQL literals;
  the PostgreSQL URL (it holds the password) is never put into an error message.
- **A small table does not mean a small file.** A new, empty warehouse file was 1.3 MB; with 37
  events and the dimensions it was 6.5 MB, while the same 37 events as Parquet took 3 KB. The
  reason was not investigated.
- **An empty source works**: with no users and no events the sync reports zero everywhere and
  `"inSync": true`.

## 7. Two programs, one file: who may open the warehouse

The dashboard API (ANA-03) reads the same file that `cmd/sync` writes. DuckDB is in-process, so
there is no server to share the file between them: each program opens the file itself, and
DuckDB puts a **file lock** (khoá file) on it. Tried here with two processes on one file:

| First process has the file open | A second process tries | Result |
|---|---|---|
| read-write | read-write | fails: `Could not set lock on file` |
| read-write | read-only (`?access_mode=read_only`) | fails with the same error |
| read-only | read-only | works |
| read-only | read-write | fails |

So an API that kept the file open, even read-only, would stop every sync, and a sync would stop
every dashboard request.

**What the hub does: nobody keeps the file open.** `duckdb.Store` has two methods, `Read` and
`Write`. Each one opens the file, runs one function, and closes the file again:

```go
err := store.Read(ctx, func(db *sql.DB) error {
    return db.QueryRowContext(ctx, `SELECT count(*) FROM fact_reading`).Scan(&n)
})
```

- If the file is locked by another process, the Store tries again every 150 ms for up to
  8 seconds. After that it gives up, and the API answers `503` with `Retry-After: 5`.
- Inside one process a mutex (`sync.Mutex`) lets one visit run at a time.
- `Read` opens the file read-only: a query that tries to change the warehouse fails.
- If the file does not exist yet, `Read` reports that, and the API runs the first sync itself.

The price is an open and a close on every request. For a dashboard that one admin opens a few
times a day that is fine. A busy read path would need another design, for example one process
that owns the file and answers everybody.

The dashboard numbers are plain SQL over the star schema. Time read per book, for example:

```sql
SELECT b.title, sum(f.seconds) AS seconds_read
FROM fact_reading f
JOIN dim_date d USING (date_key)
LEFT JOIN dim_book b USING (book_id)
WHERE d.date BETWEEN DATE '2026-11-01' AND DATE '2026-11-30'
GROUP BY b.title
ORDER BY seconds_read DESC
LIMIT 10;
```

A day without reading still needs a row in a chart. The days come from `generate_series`, not
from the facts, and the facts are `LEFT JOIN`ed onto them, so an empty day is a row of zeros.

The test seeds a small November with events on both sides of midnight, then compares every
number with a hand calculation and with the same question asked in PostgreSQL.

## Not checked

- Speed of DuckDB against PostgreSQL, at any data size.
- Whether the filter `WHERE e.id > ?` is run by PostgreSQL or by DuckDB after reading the table.
- Alpine (musl) images.
- How long opening the file takes when the warehouse is large.
- Linking DuckDB as a shared library (`-tags=duckdb_use_lib`) to shorten builds.
- The CI workflow with these changes (it was not run).

## Glossary

| English | Tiếng Việt |
|---|---|
| in-process database | cơ sở dữ liệu chạy trong chính chương trình, không có server |
| column store | lưu dữ liệu theo cột |
| warehouse | kho dữ liệu phân tích |
| sync job | tác vụ đồng bộ |
| star schema | lược đồ hình sao |
| fact table | bảng sự kiện |
| dimension table | bảng chiều |
| incremental load | nạp tăng dần |
| watermark | mốc đã nạp tới |
| lookback | đọc lùi lại một đoạn |
| idempotent | chạy lại nhiều lần kết quả không đổi |
| file lock | khoá file: chỉ chương trình đang giữ khoá được dùng file |
| mutex | khoá trong một chương trình, mỗi lúc một luồng được chạy |

## Where the code is

| What | File |
|---|---|
| Open DuckDB, attach PostgreSQL, `Store` (open, use, close) | `backend/internal/platform/duckdb/duckdb.go` |
| Star schema and load SQL | `backend/internal/modules/analytics/repository/impl/warehouse_repository.go` |
| Command | `backend/cmd/sync/main.go` |
| Wiring (the only package that pulls in DuckDB) | `backend/internal/app/analyticswire/analyticswire.go` |
| Dashboard SQL | `backend/internal/modules/analytics/repository/impl/insights.go` |
| Tests | `backend/internal/app/analytics_sync_test.go`, `backend/internal/app/insights_test.go` |

## Ideas for chapters

1. *DuckDB in ten minutes*: the three ways to use it (section 1), with the outputs above.
2. *Row store and column store*: the `EXPLAIN` in section 2, plus a measurement on a large table.
3. *Your first star schema*: section 4, built step by step from `reading_events`.
4. *Incremental loads that are safe to re-run*: watermark, lookback, `INSERT OR IGNORE`.
5. *One file, two programs*: the lock table in section 7 and the open, use, close pattern.
5. *Time zones in reports*: the 18:30 UTC example.
