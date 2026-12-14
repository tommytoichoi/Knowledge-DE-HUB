-- name: CreateBook :one
WITH saved AS (INSERT INTO books (slug, title, position, status)
VALUES ($1, $2, $3, $4)
RETURNING *), release AS (INSERT INTO book_publications(book_id,slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,preview_ratio) SELECT id,slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,preview_ratio FROM saved WHERE status='published' ON CONFLICT (book_id) DO UPDATE SET slug=EXCLUDED.slug,title=EXCLUDED.title,subtitle=EXCLUDED.subtitle,eyebrow=EXCLUDED.eyebrow,cover_color=EXCLUDED.cover_color,cover_text_color=EXCLUDED.cover_text_color,cover_image_url=EXCLUDED.cover_image_url,spine_width=EXCLUDED.spine_width,height=EXCLUDED.height,tilt=EXCLUDED.tilt,preview_ratio=EXCLUDED.preview_ratio,published_at=clock_timestamp()) SELECT * FROM saved;


-- name: GetBookBySlug :one
SELECT * FROM books WHERE slug = $1;

-- name: ListPublishedBooks :many
SELECT * FROM published_books
ORDER BY position;

-- name: GetPublishedBookBySlug :one
SELECT * FROM published_books WHERE slug = $1;

-- name: CreateChapter :one
WITH saved AS (INSERT INTO chapters (book_id, slug, title, level, tags, body_md, position, status)
VALUES (sqlc.arg(book_id), sqlc.arg(slug), sqlc.arg(title), sqlc.narg(level),
        COALESCE(sqlc.arg(tags)::text[], '{}'::text[]), sqlc.arg(body_md),
        sqlc.arg(position), sqlc.arg(status))
RETURNING *), release AS (INSERT INTO chapter_publications(chapter_id,slug,title,level,tags,body_md,access_level) SELECT id,slug,title,level,tags,body_md,access_level FROM saved WHERE status='published' ON CONFLICT (chapter_id) DO UPDATE SET slug=EXCLUDED.slug,title=EXCLUDED.title,level=EXCLUDED.level,tags=EXCLUDED.tags,body_md=EXCLUDED.body_md,access_level=EXCLUDED.access_level,published_at=clock_timestamp()) SELECT * FROM saved;


-- name: GetChapterBySlug :one
SELECT * FROM chapters WHERE book_id = $1 AND slug = $2;

-- Only published chapters of a published book may reach the reader.
-- name: ListPublishedChapters :many
SELECT c.* FROM published_chapters c
JOIN published_books b ON b.id = c.book_id
WHERE c.book_id = $1 AND c.status = 'published' AND b.status = 'published'
ORDER BY c.position;

-- name: GetPublishedChapterBySlug :one
SELECT c.* FROM published_chapters c
JOIN published_books b ON b.id = c.book_id
WHERE c.book_id = $1 AND c.slug = $2
  AND c.status = 'published' AND b.status = 'published';

-- name: ListImportBooks :many
SELECT * FROM books ORDER BY position;

-- name: ListImportChapters :many
SELECT * FROM chapters ORDER BY book_id, position;

-- name: LockContentImport :exec
SELECT pg_advisory_xact_lock(734928401);

-- name: SaveImportedBook :one
WITH saved AS (INSERT INTO books (slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,position,status)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title,subtitle=EXCLUDED.subtitle,eyebrow=EXCLUDED.eyebrow,
cover_color=EXCLUDED.cover_color,cover_text_color=EXCLUDED.cover_text_color,cover_image_url=EXCLUDED.cover_image_url,
spine_width=EXCLUDED.spine_width,height=EXCLUDED.height,tilt=EXCLUDED.tilt,position=EXCLUDED.position,status=EXCLUDED.status
RETURNING *), release AS (INSERT INTO book_publications(book_id,slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,preview_ratio) SELECT id,slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,preview_ratio FROM saved WHERE status='published' ON CONFLICT (book_id) DO UPDATE SET slug=EXCLUDED.slug,title=EXCLUDED.title,subtitle=EXCLUDED.subtitle,eyebrow=EXCLUDED.eyebrow,cover_color=EXCLUDED.cover_color,cover_text_color=EXCLUDED.cover_text_color,cover_image_url=EXCLUDED.cover_image_url,spine_width=EXCLUDED.spine_width,height=EXCLUDED.height,tilt=EXCLUDED.tilt,preview_ratio=EXCLUDED.preview_ratio,published_at=clock_timestamp()) SELECT * FROM saved;


-- name: SaveImportedChapter :one
WITH saved AS (INSERT INTO chapters (book_id,slug,title,level,tags,body_md,position,status)
VALUES (sqlc.arg(book_id),sqlc.arg(slug),sqlc.arg(title),sqlc.narg(level),COALESCE(sqlc.arg(tags)::text[],'{}'::text[]),sqlc.arg(body_md),sqlc.arg(position),sqlc.arg(status))
ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title,level=EXCLUDED.level,tags=EXCLUDED.tags,
body_md=EXCLUDED.body_md,position=EXCLUDED.position,status=EXCLUDED.status
RETURNING *), release AS (INSERT INTO chapter_publications(chapter_id,slug,title,level,tags,body_md,access_level) SELECT id,slug,title,level,tags,body_md,access_level FROM saved WHERE status='published' ON CONFLICT (chapter_id) DO UPDATE SET slug=EXCLUDED.slug,title=EXCLUDED.title,level=EXCLUDED.level,tags=EXCLUDED.tags,body_md=EXCLUDED.body_md,access_level=EXCLUDED.access_level,published_at=clock_timestamp()) SELECT * FROM saved;


-- name: ListPublishedBookSummaries :many
SELECT b.*,
(SELECT count(*)::integer FROM published_chapters c WHERE c.book_id=b.id) AS chapter_count,
(SELECT count(*)::integer FROM published_chapters c WHERE c.book_id=b.id AND length(btrim(c.body_md,E' \t\r\n'))>0) AS written_count
FROM published_books b ORDER BY b.position;

-- name: ListPublishedChapterSummaries :many
SELECT c.id,c.book_id,c.slug,c.title,c.position,c.access_level, length(btrim(c.body_md, E' \t\r\n')) > 0 AS written
FROM published_chapters c JOIN published_books b ON b.id=c.book_id
WHERE c.book_id=$1 AND c.status='published' AND b.status='published' ORDER BY c.position;
