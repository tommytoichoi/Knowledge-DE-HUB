-- +goose Up
CREATE TABLE chapter_revisions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    chapter_id uuid NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    title text NOT NULL,
    level text,
    tags text[] NOT NULL DEFAULT '{}',
    body_md text NOT NULL,
    author_id uuid REFERENCES users(id) ON DELETE SET NULL,
    author_name text,
    kind text NOT NULL CHECK (kind IN ('published', 'restored', 'baseline', 'imported')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX chapter_revisions_history ON chapter_revisions(chapter_id, created_at DESC, id DESC);

-- Capture the release which predates history, including intentionally unpublished copies.
INSERT INTO chapter_revisions(chapter_id,title,level,tags,body_md,kind,created_at)
SELECT chapter_id,title,level,tags,body_md,'baseline',published_at FROM chapter_publications;

-- The trigger covers both admin publishes and intentional seed/import publications.
-- +goose StatementBegin
CREATE FUNCTION record_chapter_publication() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor uuid := NULLIF(current_setting('app.content_actor_id', true), '')::uuid;
BEGIN
    INSERT INTO chapter_revisions(chapter_id,title,level,tags,body_md,author_id,author_name,kind)
    VALUES(NEW.chapter_id,NEW.title,NEW.level,NEW.tags,NEW.body_md,actor,
           (SELECT name FROM users WHERE id=actor),
           CASE WHEN actor IS NULL THEN 'imported' ELSE 'published' END);
    RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER chapter_publication_history AFTER INSERT OR UPDATE ON chapter_publications
FOR EACH ROW EXECUTE FUNCTION record_chapter_publication();

-- +goose Down
DROP TRIGGER chapter_publication_history ON chapter_publications;
DROP FUNCTION record_chapter_publication();
DROP TABLE chapter_revisions;
