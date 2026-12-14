-- name: SetContentActor :exec
SELECT set_config('app.content_actor_id', sqlc.arg(actor_id)::text, true);

-- name: ListChapterRevisions :many
SELECT r.id,r.title,r.author_name,r.kind,r.created_at
FROM chapter_revisions r JOIN chapters c ON c.id=r.chapter_id JOIN books b ON b.id=c.book_id
WHERE b.slug=sqlc.arg(book_slug) AND c.slug=sqlc.arg(chapter_slug)
ORDER BY r.created_at DESC,r.id DESC
LIMIT sqlc.arg(page_size)::integer OFFSET sqlc.arg(page_offset)::integer;

-- name: GetChapterRevision :one
SELECT r.* FROM chapter_revisions r
JOIN chapters c ON c.id=r.chapter_id JOIN books b ON b.id=c.book_id
WHERE b.slug=sqlc.arg(book_slug) AND c.slug=sqlc.arg(chapter_slug) AND r.id=sqlc.arg(revision_id);

-- name: RecordRestoredRevision :exec
INSERT INTO chapter_revisions(chapter_id,title,level,tags,body_md,access_level,author_id,author_name,kind)
SELECT c.id,c.title,c.level,c.tags,c.body_md,c.access_level,sqlc.arg(actor_id),u.name,'restored'
FROM chapters c JOIN users u ON u.id=sqlc.arg(actor_id) WHERE c.id=sqlc.arg(chapter_id);
