-- name: ListAdminBookSummaries :many
SELECT sqlc.embed(b), p.published_at, (p.book_id IS NULL OR ROW(b.slug,b.title,b.subtitle,b.eyebrow,b.cover_color,b.cover_text_color,b.cover_image_url,b.spine_width,b.height,b.tilt,b.preview_ratio) IS DISTINCT FROM ROW(p.slug,p.title,p.subtitle,p.eyebrow,p.cover_color,p.cover_text_color,p.cover_image_url,p.spine_width,p.height,p.tilt,p.preview_ratio)) AS has_unpublished_changes, count(c.id)::integer AS chapter_count,
count(c.id) FILTER (WHERE length(btrim(c.body_md, E' \t\r\n'))>0)::integer AS written_count
FROM books b LEFT JOIN chapters c ON c.book_id=b.id LEFT JOIN book_publications p ON p.book_id=b.id
WHERE strpos(lower(b.title || ' ' || b.slug),lower(sqlc.arg(search)::text))>0
GROUP BY b.id,p.book_id ORDER BY b.position;

-- name: GetAdminBookForUpdate :one
SELECT * FROM books WHERE slug=$1 FOR UPDATE;

-- name: ListAdminBooksForUpdate :many
SELECT * FROM books ORDER BY position FOR UPDATE;

-- name: GetAdminChapterForUpdate :one
SELECT * FROM chapters WHERE book_id=$1 AND slug=$2 FOR UPDATE;

-- name: ListAdminChapterSummaries :many
SELECT c.id,c.book_id,c.slug,c.title,c.level,c.tags,c.position,c.status,c.updated_at,c.access_level,p.published_at,
(p.chapter_id IS NULL OR ROW(c.slug,c.title,c.level,c.tags,c.body_md,c.access_level) IS DISTINCT FROM ROW(p.slug,p.title,p.level,p.tags,p.body_md,p.access_level)) AS has_unpublished_changes,
length(btrim(c.body_md,E' \t\r\n'))>0 AS written
FROM chapters c LEFT JOIN chapter_publications p ON p.chapter_id=c.id WHERE c.book_id=$1 ORDER BY c.position;

-- name: ListAdminChaptersForUpdate :many
SELECT * FROM chapters WHERE book_id=$1 ORDER BY position FOR UPDATE;

-- name: CreateAdminBook :one
INSERT INTO books(slug,title,subtitle,eyebrow,preview_ratio,position,status)
VALUES($1,$2,$3,$4,$5,(SELECT COALESCE(max(position),-1)+1 FROM books),'draft') RETURNING *;

-- name: UpdateAdminBook :one
UPDATE books SET slug=sqlc.arg(slug),title=sqlc.arg(title),subtitle=sqlc.narg(subtitle),eyebrow=sqlc.narg(eyebrow),
cover_color=sqlc.arg(cover_color),cover_text_color=sqlc.arg(cover_text_color),cover_image_url=sqlc.narg(cover_image_url),spine_width=sqlc.arg(spine_width),height=sqlc.arg(height),tilt=sqlc.arg(tilt),preview_ratio=sqlc.arg(preview_ratio) WHERE id=sqlc.arg(id) RETURNING *;

-- name: DeleteAdminBook :exec
DELETE FROM books WHERE id=$1;

-- name: CreateAdminChapter :one
INSERT INTO chapters(book_id,slug,title,level,tags,body_md,access_level,position,status)
VALUES(sqlc.arg(book_id),sqlc.arg(slug),sqlc.arg(title),sqlc.narg(level),COALESCE(sqlc.arg(tags)::text[],'{}'::text[]),sqlc.arg(body_md),sqlc.arg(access_level),
(SELECT COALESCE(max(position),-1)+1 FROM chapters WHERE book_id=sqlc.arg(book_id)),'draft') RETURNING *;

-- name: UpdateAdminChapter :one
UPDATE chapters SET slug=$3,title=$4,level=sqlc.narg(level),tags=sqlc.arg(tags)::text[],body_md=sqlc.arg(body_md),access_level=sqlc.arg(access_level)
WHERE id=$1 AND book_id=$2 RETURNING *;

-- name: DeleteAdminChapter :exec
DELETE FROM chapters WHERE id=$1 AND book_id=$2;

-- name: TouchAdminBook :one
UPDATE books SET updated_at=updated_at WHERE id=$1 RETURNING *;

-- name: ReorderAdminBook :exec
UPDATE books SET position=$2 WHERE id=$1 AND position<>$2;

-- name: ReorderAdminChapter :exec
UPDATE chapters SET position=$3 WHERE id=$1 AND book_id=$2 AND position<>$3;

-- name: CheckContentAdmin :one
SELECT id FROM users WHERE id=$1 AND role='admin' AND is_active FOR SHARE;

-- name: WriteContentAudit :exec
INSERT INTO audit_log(actor_id,action,entity,entity_id,details) VALUES($1,$2,$3,$4,$5);

-- name: GetAdminBook :one
SELECT sqlc.embed(b),p.published_at,(p.book_id IS NULL OR ROW(b.slug,b.title,b.subtitle,b.eyebrow,b.cover_color,b.cover_text_color,b.cover_image_url,b.spine_width,b.height,b.tilt,b.preview_ratio) IS DISTINCT FROM ROW(p.slug,p.title,p.subtitle,p.eyebrow,p.cover_color,p.cover_text_color,p.cover_image_url,p.spine_width,p.height,p.tilt,p.preview_ratio)) AS has_unpublished_changes
FROM books b LEFT JOIN book_publications p ON p.book_id=b.id WHERE b.slug=$1;

-- name: GetAdminChapter :one
SELECT sqlc.embed(c),p.published_at,(p.chapter_id IS NULL OR ROW(c.slug,c.title,c.level,c.tags,c.body_md,c.access_level) IS DISTINCT FROM ROW(p.slug,p.title,p.level,p.tags,p.body_md,p.access_level)) AS has_unpublished_changes
FROM chapters c LEFT JOIN chapter_publications p ON p.chapter_id=c.id WHERE c.book_id=$1 AND c.slug=$2;

-- name: SetBookPublicationStatus :one
UPDATE books SET status=$2 WHERE id=$1 RETURNING *;

-- name: SetChapterPublicationStatus :one
UPDATE chapters SET status=$3 WHERE id=$1 AND book_id=$2 RETURNING *;

-- name: PublishBookSnapshot :exec
INSERT INTO book_publications(book_id,slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,preview_ratio) SELECT id,slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,preview_ratio FROM books WHERE id=$1
ON CONFLICT (book_id) DO UPDATE SET slug=EXCLUDED.slug,title=EXCLUDED.title,subtitle=EXCLUDED.subtitle,eyebrow=EXCLUDED.eyebrow,cover_color=EXCLUDED.cover_color,cover_text_color=EXCLUDED.cover_text_color,cover_image_url=EXCLUDED.cover_image_url,spine_width=EXCLUDED.spine_width,height=EXCLUDED.height,tilt=EXCLUDED.tilt,preview_ratio=EXCLUDED.preview_ratio,published_at=clock_timestamp();

-- name: PublishChapterSnapshot :exec
INSERT INTO chapter_publications(chapter_id,slug,title,level,tags,body_md,access_level) SELECT id,slug,title,level,tags,body_md,access_level FROM chapters WHERE id=$1
ON CONFLICT (chapter_id) DO UPDATE SET slug=EXCLUDED.slug,title=EXCLUDED.title,level=EXCLUDED.level,tags=EXCLUDED.tags,body_md=EXCLUDED.body_md,access_level=EXCLUDED.access_level,published_at=clock_timestamp();
