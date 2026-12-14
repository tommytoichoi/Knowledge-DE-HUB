-- +goose Up
ALTER TABLE books ADD COLUMN preview_ratio double precision NOT NULL DEFAULT (1.0/3.0)
    CHECK (preview_ratio >= 0 AND preview_ratio <= 1 AND preview_ratio <> 'NaN'::double precision);
ALTER TABLE book_publications ADD COLUMN preview_ratio double precision NOT NULL DEFAULT (1.0/3.0)
    CHECK (preview_ratio >= 0 AND preview_ratio <= 1 AND preview_ratio <> 'NaN'::double precision);
ALTER TABLE chapters ADD COLUMN access_level text NOT NULL DEFAULT 'member' CHECK (access_level IN ('preview','member','plan'));
ALTER TABLE chapter_publications ADD COLUMN access_level text NOT NULL DEFAULT 'member' CHECK (access_level IN ('preview','member','plan'));
ALTER TABLE chapter_revisions ADD COLUMN access_level text NOT NULL DEFAULT 'member' CHECK (access_level IN ('preview','member','plan'));

CREATE TABLE plans (
    code text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9-]*$'),
    name text NOT NULL,
    grants_plan_content boolean NOT NULL DEFAULT false,
    is_active boolean NOT NULL DEFAULT true
);
INSERT INTO plans(code,name,grants_plan_content) VALUES ('free','Free',false),('pro','Pro',true);
CREATE TABLE user_plans (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    plan_code text NOT NULL REFERENCES plans(code),
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ends_at timestamptz,
    CHECK (ends_at IS NULL OR ends_at > started_at)
);
INSERT INTO user_plans(user_id,plan_code) SELECT id,'free' FROM users;
-- +goose StatementBegin
CREATE FUNCTION assign_default_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO user_plans(user_id,plan_code) VALUES(NEW.id,'free'); RETURN NEW; END $$;
CREATE TRIGGER user_default_plan AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION assign_default_plan();
CREATE OR REPLACE FUNCTION record_chapter_publication() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor uuid := NULLIF(current_setting('app.content_actor_id', true), '')::uuid;
BEGIN
    INSERT INTO chapter_revisions(chapter_id,title,level,tags,body_md,access_level,author_id,author_name,kind)
    VALUES(NEW.chapter_id,NEW.title,NEW.level,NEW.tags,NEW.body_md,NEW.access_level,actor,
        (SELECT name FROM users WHERE id=actor), CASE WHEN actor IS NULL THEN 'imported' ELSE 'published' END);
    RETURN NEW;
END $$;
-- +goose StatementEnd
DROP VIEW published_chapters;
DROP VIEW published_books;
CREATE VIEW published_books AS
SELECT b.id,p.slug,p.title,p.subtitle,p.eyebrow,p.cover_color,p.cover_text_color,p.cover_image_url,p.spine_width,p.height,p.tilt,b.position,b.status,b.created_at,p.published_at AS updated_at,p.preview_ratio
FROM books b JOIN book_publications p ON p.book_id=b.id WHERE b.status='published';
CREATE VIEW published_chapters AS
SELECT c.id,c.book_id,p.slug,p.title,p.level,p.tags,p.body_md,c.position,c.status,c.created_at,p.published_at AS updated_at,p.access_level
FROM chapters c JOIN chapter_publications p ON p.chapter_id=c.id
JOIN published_books b ON b.id=c.book_id WHERE c.status='published';

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM chapters WHERE access_level<>'member')
 OR EXISTS (SELECT 1 FROM chapter_revisions WHERE access_level<>'member')
 OR EXISTS (SELECT 1 FROM books WHERE preview_ratio<>(1.0/3.0))
 OR EXISTS (SELECT 1 FROM chapter_publications WHERE access_level<>'member')
 OR EXISTS (SELECT 1 FROM book_publications WHERE preview_ratio<>(1.0/3.0)) THEN
 RAISE EXCEPTION 'resolve published access settings before rolling back content access';
 END IF;
END $$;
CREATE OR REPLACE FUNCTION record_chapter_publication() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor uuid := NULLIF(current_setting('app.content_actor_id', true), '')::uuid;
BEGIN
    INSERT INTO chapter_revisions(chapter_id,title,level,tags,body_md,author_id,author_name,kind)
    VALUES(NEW.chapter_id,NEW.title,NEW.level,NEW.tags,NEW.body_md,actor,
        (SELECT name FROM users WHERE id=actor), CASE WHEN actor IS NULL THEN 'imported' ELSE 'published' END);
    RETURN NEW;
END $$;
-- +goose StatementEnd
DROP VIEW published_chapters;
DROP VIEW published_books;
CREATE VIEW published_books AS
SELECT b.id,p.slug,p.title,p.subtitle,p.eyebrow,p.cover_color,p.cover_text_color,p.cover_image_url,p.spine_width,p.height,p.tilt,b.position,b.status,b.created_at,p.published_at AS updated_at
FROM books b JOIN book_publications p ON p.book_id=b.id WHERE b.status='published';
CREATE VIEW published_chapters AS
SELECT c.id,c.book_id,p.slug,p.title,p.level,p.tags,p.body_md,c.position,c.status,c.created_at,p.published_at AS updated_at
FROM chapters c JOIN chapter_publications p ON p.chapter_id=c.id JOIN published_books b ON b.id=c.book_id WHERE c.status='published';
DROP TRIGGER user_default_plan ON users;
DROP FUNCTION assign_default_plan();
DROP TABLE user_plans;
DROP TABLE plans;
ALTER TABLE chapter_revisions DROP COLUMN access_level;
ALTER TABLE chapter_publications DROP COLUMN access_level;
ALTER TABLE chapters DROP COLUMN access_level;
ALTER TABLE book_publications DROP COLUMN preview_ratio;
ALTER TABLE books DROP COLUMN preview_ratio;
