-- name: CreateBook :one
INSERT INTO books (slug, title, position, status)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: GetBookBySlug :one
SELECT * FROM books WHERE slug = $1;

-- name: ListPublishedBooks :many
SELECT * FROM books WHERE status = 'published'
ORDER BY position;

-- name: GetPublishedBookBySlug :one
SELECT * FROM books WHERE slug = $1 AND status = 'published';

-- name: CreateChapter :one
INSERT INTO chapters (book_id, slug, title, level, tags, body_md, position, status)
VALUES (sqlc.arg(book_id), sqlc.arg(slug), sqlc.arg(title), sqlc.narg(level),
        COALESCE(sqlc.arg(tags)::text[], '{}'::text[]), sqlc.arg(body_md),
        sqlc.arg(position), sqlc.arg(status))
RETURNING *;

-- name: GetChapterBySlug :one
SELECT * FROM chapters WHERE book_id = $1 AND slug = $2;

-- Only published chapters of a published book may reach the reader.
-- name: ListPublishedChapters :many
SELECT c.* FROM chapters c
JOIN books b ON b.id = c.book_id
WHERE c.book_id = $1 AND c.status = 'published' AND b.status = 'published'
ORDER BY c.position;

-- name: GetPublishedChapterBySlug :one
SELECT c.* FROM chapters c
JOIN books b ON b.id = c.book_id
WHERE c.book_id = $1 AND c.slug = $2
  AND c.status = 'published' AND b.status = 'published';
