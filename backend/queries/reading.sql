-- Queries for reading progress (RDR-06) and reading events (ANA-01).
-- "Published" always means the published_books / published_chapters views, the same
-- notion the learner read API uses (queries/content.sql).

-- name: ListReadingProgress :many
SELECT b.slug AS book_slug, b.title AS book_title, c.slug AS chapter_slug, c.title AS chapter_title,
       p.block_id, p.char_offset, p.percent::float8 AS percent, p.updated_at
FROM reading_progress p
JOIN published_books b ON b.id = p.book_id
JOIN published_chapters c ON c.id = p.chapter_id AND c.book_id = p.book_id
WHERE p.user_id = $1
ORDER BY p.updated_at DESC, p.book_id;

-- One statement resolves the slugs and writes the row, so a chapter cannot be
-- unpublished between the check and the write. No published target = no row returned.
-- name: UpsertReadingProgress :one
WITH target AS (
  SELECT b.id AS book_id, c.id AS chapter_id, b.slug AS book_slug, b.title AS book_title,
         c.slug AS chapter_slug, c.title AS chapter_title
  FROM published_books b
  JOIN published_chapters c ON c.book_id = b.id
  WHERE b.slug = sqlc.arg(book_slug) AND c.slug = sqlc.arg(chapter_slug)
), saved AS (
  INSERT INTO reading_progress (user_id, book_id, chapter_id, block_id, char_offset, percent)
  SELECT sqlc.arg(user_id)::uuid, t.book_id, t.chapter_id, sqlc.arg(block_id)::text, sqlc.arg(char_offset)::integer, sqlc.arg(percent)::float8
  FROM target t
  ON CONFLICT (user_id, book_id) DO UPDATE SET chapter_id = EXCLUDED.chapter_id, block_id = EXCLUDED.block_id,
    char_offset = EXCLUDED.char_offset, percent = EXCLUDED.percent
  RETURNING block_id, char_offset, percent, updated_at
)
SELECT t.book_slug, t.book_title, t.chapter_slug, t.chapter_title,
       s.block_id, s.char_offset, s.percent::float8 AS percent, s.updated_at
FROM saved s CROSS JOIN target t;

-- The four arrays are parallel: element i of each describes event i. An event whose
-- book (or non-empty chapter) is not published matches no row and is skipped.
-- unnest() turns an array into rows; several unnest() calls in one SELECT list walk
-- their arrays side by side.
-- name: InsertReadingEvents :exec
WITH e AS (
  SELECT unnest(sqlc.arg(book_slugs)::text[])    AS book_slug,
         unnest(sqlc.arg(chapter_slugs)::text[]) AS chapter_slug,
         unnest(sqlc.arg(kinds)::text[])         AS kind,
         unnest(sqlc.arg(seconds)::integer[])    AS seconds,
         generate_subscripts(sqlc.arg(book_slugs)::text[], 1) AS ord
)
INSERT INTO reading_events (user_id, anon_id, book_id, chapter_id, kind, seconds)
SELECT sqlc.narg(user_id)::uuid, sqlc.arg(anon_id)::text, b.id, c.id, e.kind, e.seconds
FROM e
JOIN published_books b ON b.slug = e.book_slug
LEFT JOIN published_chapters c ON c.book_id = b.id AND c.slug = e.chapter_slug
WHERE e.chapter_slug = '' OR c.id IS NOT NULL
ORDER BY e.ord;

-- Bookmark ribbon (RDR-03): one row per (user, book), separate from reading_progress.

-- The published book is the left side of both LEFT JOINs, so the result tells three
-- cases apart in one read:
--   no row              -> the book is unknown or not published
--   has_bookmark false  -> the book is fine, but there is nothing to show
--   has_bookmark true   -> the bookmark, on a chapter that is published right now
-- COALESCE only fills the columns of the "nothing to show" row; they are not used.
-- name: GetBookmark :one
SELECT (c.id IS NOT NULL)::boolean AS has_bookmark,
       b.slug AS book_slug,
       COALESCE(c.slug, '')::text AS chapter_slug, COALESCE(c.title, '')::text AS chapter_title,
       COALESCE(m.block_id, '')::text AS block_id, COALESCE(m.char_offset, 0)::integer AS char_offset,
       m.updated_at
FROM published_books b
LEFT JOIN bookmarks m ON m.book_id = b.id AND m.user_id = sqlc.arg(user_id)
LEFT JOIN published_chapters c ON c.id = m.chapter_id AND c.book_id = b.id
WHERE b.slug = sqlc.arg(book_slug);

-- Same shape as UpsertReadingProgress: resolve the slugs and write in one statement.
-- No published target = no row returned.
-- name: UpsertBookmark :one
WITH target AS (
  SELECT b.id AS book_id, c.id AS chapter_id, b.slug AS book_slug,
         c.slug AS chapter_slug, c.title AS chapter_title
  FROM published_books b
  JOIN published_chapters c ON c.book_id = b.id
  WHERE b.slug = sqlc.arg(book_slug) AND c.slug = sqlc.arg(chapter_slug)
), saved AS (
  INSERT INTO bookmarks (user_id, book_id, chapter_id, block_id, char_offset)
  SELECT sqlc.arg(user_id)::uuid, t.book_id, t.chapter_id, sqlc.arg(block_id)::text, sqlc.arg(char_offset)::integer
  FROM target t
  ON CONFLICT (user_id, book_id) DO UPDATE SET chapter_id = EXCLUDED.chapter_id, block_id = EXCLUDED.block_id,
    char_offset = EXCLUDED.char_offset
  RETURNING block_id, char_offset, updated_at
)
SELECT t.book_slug, t.chapter_slug, t.chapter_title, s.block_id, s.char_offset, s.updated_at
FROM saved s CROSS JOIN target t;

-- Returns the book id when the book is published, whether or not a bookmark was
-- there to delete, and no row when the book is unknown or not published. A DELETE
-- inside WITH always runs, even though the final SELECT does not read from it.
-- name: DeleteBookmark :one
WITH target AS (
  SELECT id FROM published_books WHERE slug = sqlc.arg(book_slug)
), gone AS (
  DELETE FROM bookmarks
  WHERE user_id = sqlc.arg(user_id)::uuid AND book_id IN (SELECT id FROM target)
)
SELECT t.id AS book_id FROM target t;

-- Reading settings (RDR-05): one row per user.

-- numeric has no direct Go type in pgx, so line_height travels as float8.
-- name: GetReadingSettings :one
SELECT theme, font, font_size, line_height::float8 AS line_height, margins, layout, updated_at
FROM reading_settings
WHERE user_id = $1;

-- The whole set is written every time: the reader always sends all six values.
-- name: UpsertReadingSettings :one
INSERT INTO reading_settings (user_id, theme, font, font_size, line_height, margins, layout)
VALUES (sqlc.arg(user_id), sqlc.arg(theme), sqlc.arg(font), sqlc.arg(font_size),
        sqlc.arg(line_height)::float8, sqlc.arg(margins), sqlc.arg(layout))
ON CONFLICT (user_id) DO UPDATE SET theme = EXCLUDED.theme, font = EXCLUDED.font,
  font_size = EXCLUDED.font_size, line_height = EXCLUDED.line_height,
  margins = EXCLUDED.margins, layout = EXCLUDED.layout
RETURNING theme, font, font_size, line_height::float8 AS line_height, margins, layout, updated_at;

-- Highlights and notes (RDR-04).

-- Tells "this book has no annotations" (an empty list) apart from "no such book".
-- name: PublishedBookExists :one
SELECT EXISTS (SELECT 1 FROM published_books WHERE slug = $1);

-- Only annotations whose chapter is published right now, oldest first.
-- name: ListAnnotations :many
SELECT a.id, b.slug AS book_slug, c.slug AS chapter_slug, c.title AS chapter_title,
       a.start_block_id, a.start_offset, a.end_block_id, a.end_offset,
       a.quote, a.color, a.note, a.created_at, a.updated_at
FROM annotations a
JOIN published_books b ON b.id = a.book_id
JOIN published_chapters c ON c.id = a.chapter_id AND c.book_id = a.book_id
WHERE a.user_id = sqlc.arg(user_id) AND b.slug = sqlc.arg(book_slug)
ORDER BY a.created_at, a.id;

-- Counts every annotation of the learner in the book, hidden chapters included:
-- the limit is about how much one account may store.
-- name: CountAnnotationsInBook :one
SELECT count(*)
FROM annotations a
JOIN published_books b ON b.id = a.book_id
WHERE a.user_id = sqlc.arg(user_id) AND b.slug = sqlc.arg(book_slug);

-- Same shape as UpsertBookmark: resolve the slugs and write in one statement.
-- No published target = no row returned.
-- name: InsertAnnotation :one
WITH target AS (
  SELECT b.id AS book_id, c.id AS chapter_id, b.slug AS book_slug,
         c.slug AS chapter_slug, c.title AS chapter_title
  FROM published_books b
  JOIN published_chapters c ON c.book_id = b.id
  WHERE b.slug = sqlc.arg(book_slug) AND c.slug = sqlc.arg(chapter_slug)
), saved AS (
  INSERT INTO annotations (user_id, book_id, chapter_id, start_block_id, start_offset,
                           end_block_id, end_offset, quote, color, note)
  SELECT sqlc.arg(user_id)::uuid, t.book_id, t.chapter_id,
         sqlc.arg(start_block_id)::text, sqlc.arg(start_offset)::integer,
         sqlc.arg(end_block_id)::text, sqlc.arg(end_offset)::integer,
         sqlc.arg(quote)::text, sqlc.arg(color)::text, sqlc.arg(note)::text
  FROM target t
  RETURNING id, start_block_id, start_offset, end_block_id, end_offset, quote, color, note, created_at, updated_at
)
SELECT s.id, t.book_slug, t.chapter_slug, t.chapter_title,
       s.start_block_id, s.start_offset, s.end_block_id, s.end_offset,
       s.quote, s.color, s.note, s.created_at, s.updated_at
FROM saved s CROSS JOIN target t;

-- sqlc.narg marks a nullable argument: NULL means "leave this column as it is",
-- which COALESCE turns into the current value. The row must be the learner's own
-- and sit in a chapter that is published right now; otherwise nothing is updated
-- and no row comes back.
-- name: UpdateAnnotation :one
UPDATE annotations a
SET color = COALESCE(sqlc.narg(color), a.color),
    note  = COALESCE(sqlc.narg(note), a.note)
FROM published_books b, published_chapters c
WHERE a.id = sqlc.arg(id) AND a.user_id = sqlc.arg(user_id)
  AND b.id = a.book_id AND c.id = a.chapter_id AND c.book_id = a.book_id
RETURNING a.id, b.slug AS book_slug, c.slug AS chapter_slug, c.title AS chapter_title,
          a.start_block_id, a.start_offset, a.end_block_id, a.end_offset,
          a.quote, a.color, a.note, a.created_at, a.updated_at;

-- The id comes back only when a row of this learner was removed.
-- name: DeleteAnnotation :one
DELETE FROM annotations
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id)
RETURNING id;
