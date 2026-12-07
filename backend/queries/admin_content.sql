-- name: ListAdminBookSummaries :many
SELECT b.*, count(c.id)::integer AS chapter_count,
count(c.id) FILTER (WHERE length(btrim(c.body_md, E' \t\r\n'))>0)::integer AS written_count
FROM books b LEFT JOIN chapters c ON c.book_id=b.id
WHERE strpos(lower(b.title || ' ' || b.slug),lower(sqlc.arg(search)::text))>0
GROUP BY b.id ORDER BY b.position;

-- name: GetAdminBookForUpdate :one
SELECT * FROM books WHERE slug=$1 FOR UPDATE;

-- name: ListAdminBooksForUpdate :many
SELECT * FROM books ORDER BY position FOR UPDATE;

-- name: GetAdminChapterForUpdate :one
SELECT * FROM chapters WHERE book_id=$1 AND slug=$2 FOR UPDATE;

-- name: ListAdminChapterSummaries :many
SELECT id,book_id,slug,title,level,tags,position,status,updated_at,
length(btrim(body_md,E' \t\r\n'))>0 AS written
FROM chapters WHERE book_id=$1 ORDER BY position;

-- name: ListAdminChaptersForUpdate :many
SELECT * FROM chapters WHERE book_id=$1 ORDER BY position FOR UPDATE;

-- name: CreateAdminBook :one
INSERT INTO books(slug,title,subtitle,eyebrow,position,status)
VALUES($1,$2,$3,$4,(SELECT COALESCE(max(position),-1)+1 FROM books),'draft') RETURNING *;

-- name: UpdateAdminBook :one
UPDATE books SET slug=$2,title=$3,subtitle=$4,eyebrow=$5,status=$6 WHERE id=$1 RETURNING *;

-- name: DeleteAdminBook :exec
DELETE FROM books WHERE id=$1;

-- name: CreateAdminChapter :one
INSERT INTO chapters(book_id,slug,title,level,tags,body_md,position,status)
VALUES(sqlc.arg(book_id),sqlc.arg(slug),sqlc.arg(title),sqlc.narg(level),COALESCE(sqlc.arg(tags)::text[],'{}'::text[]),sqlc.arg(body_md),
(SELECT COALESCE(max(position),-1)+1 FROM chapters WHERE book_id=sqlc.arg(book_id)),'draft') RETURNING *;

-- name: UpdateAdminChapter :one
UPDATE chapters SET slug=$3,title=$4,level=sqlc.narg(level),tags=sqlc.arg(tags)::text[],body_md=sqlc.arg(body_md),status=sqlc.arg(status)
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
