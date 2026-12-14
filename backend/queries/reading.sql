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
