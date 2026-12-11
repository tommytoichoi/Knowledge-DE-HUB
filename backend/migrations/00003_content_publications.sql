-- +goose Up
-- books/chapters hold author drafts. Publications hold the last released copy.
CREATE TABLE book_publications (
 book_id uuid PRIMARY KEY REFERENCES books(id) ON DELETE CASCADE,
 slug text NOT NULL UNIQUE, title text NOT NULL, subtitle text, eyebrow text,
 cover_color text NOT NULL, cover_text_color text NOT NULL, cover_image_url text,
 spine_width smallint NOT NULL, height smallint NOT NULL, tilt real NOT NULL,
 published_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE chapter_publications (
 chapter_id uuid PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
 slug text NOT NULL UNIQUE, title text NOT NULL, level text, tags text[] NOT NULL,
 body_md text NOT NULL, published_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- Preserve every currently visible version during the upgrade; draft saves never
-- write these copies. The seed/import command explicitly publishes its inputs.
INSERT INTO book_publications(book_id,slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,published_at)
SELECT id,slug,title,subtitle,eyebrow,cover_color,cover_text_color,cover_image_url,spine_width,height,tilt,updated_at FROM books WHERE status='published';
INSERT INTO chapter_publications(chapter_id,slug,title,level,tags,body_md,published_at)
SELECT id,slug,title,level,tags,body_md,updated_at FROM chapters WHERE status='published';
CREATE VIEW published_books AS
SELECT b.id,p.slug,p.title,p.subtitle,p.eyebrow,p.cover_color,p.cover_text_color,p.cover_image_url,p.spine_width,p.height,p.tilt,b.position,b.status,b.created_at,p.published_at AS updated_at
FROM books b JOIN book_publications p ON p.book_id=b.id WHERE b.status='published';
CREATE VIEW published_chapters AS
SELECT c.id,c.book_id,p.slug,p.title,p.level,p.tags,p.body_md,c.position,c.status,c.created_at,p.published_at AS updated_at
FROM chapters c JOIN chapter_publications p ON p.chapter_id=c.id
JOIN published_books b ON b.id=c.book_id WHERE c.status='published';

-- +goose Down
-- Refuse a rollback that would expose an unpublished draft in the old schema.
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM books b LEFT JOIN book_publications p ON p.book_id=b.id WHERE b.status='published' AND (p.book_id IS NULL OR ROW(b.slug,b.title,b.subtitle,b.eyebrow,b.cover_color,b.cover_text_color,b.cover_image_url,b.spine_width,b.height,b.tilt) IS DISTINCT FROM ROW(p.slug,p.title,p.subtitle,p.eyebrow,p.cover_color,p.cover_text_color,p.cover_image_url,p.spine_width,p.height,p.tilt)))
 OR EXISTS (SELECT 1 FROM chapters c LEFT JOIN chapter_publications p ON p.chapter_id=c.id WHERE c.status='published' AND (p.chapter_id IS NULL OR ROW(c.slug,c.title,c.level,c.tags,c.body_md) IS DISTINCT FROM ROW(p.slug,p.title,p.level,p.tags,p.body_md))) THEN
 RAISE EXCEPTION 'publish or resolve outstanding drafts before rolling back content publications';
 END IF;
END $$;
-- +goose StatementEnd
DROP VIEW published_chapters;
DROP VIEW published_books;
DROP TABLE chapter_publications;
DROP TABLE book_publications;
