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

-- name: ListImportBooks :many
SELECT * FROM books ORDER BY position;

-- name: ListImportChapters :many
SELECT * FROM chapters ORDER BY book_id, position;

-- name: LockContentImport :exec
SELECT pg_advisory_xact_lock(734928401);

-- name: SaveImportedBook :one
INSERT INTO books (slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,position,status)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title,subtitle=EXCLUDED.subtitle,eyebrow=EXCLUDED.eyebrow,
cover_color=EXCLUDED.cover_color,cover_text_color=EXCLUDED.cover_text_color,cover_image_url=EXCLUDED.cover_image_url,
spine_width=EXCLUDED.spine_width,height=EXCLUDED.height,tilt=EXCLUDED.tilt,position=EXCLUDED.position,status=EXCLUDED.status
RETURNING *;

-- name: SaveImportedChapter :one
INSERT INTO chapters (book_id,slug,title,level,tags,body_md,position,status)
VALUES (sqlc.arg(book_id),sqlc.arg(slug),sqlc.arg(title),sqlc.narg(level),COALESCE(sqlc.arg(tags)::text[],'{}'::text[]),sqlc.arg(body_md),sqlc.arg(position),sqlc.arg(status))
ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title,level=EXCLUDED.level,tags=EXCLUDED.tags,
body_md=EXCLUDED.body_md,position=EXCLUDED.position,status=EXCLUDED.status
RETURNING *;

-- name: ListPublishedBookSummaries :many
SELECT b.*, count(c.id)::integer AS chapter_count,
count(c.id) FILTER (WHERE length(btrim(c.body_md, E' \t\r\n')) > 0)::integer AS written_count
FROM books b LEFT JOIN chapters c ON c.book_id=b.id AND c.status='published'
WHERE b.status='published' GROUP BY b.id ORDER BY b.position;

-- name: ListPublishedChapterSummaries :many
SELECT c.id,c.book_id,c.slug,c.title,c.position, length(btrim(c.body_md, E' \t\r\n')) > 0 AS written
FROM chapters c JOIN books b ON b.id=c.book_id
WHERE c.book_id=$1 AND c.status='published' AND b.status='published' ORDER BY c.position;
