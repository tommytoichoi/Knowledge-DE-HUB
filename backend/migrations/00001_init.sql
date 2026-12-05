-- Schema v1 (ticket BE-04): users, sessions, books, chapters, audit_log.
-- PostgreSQL is the OLTP store and owns the content (ADR-0001, ADR-0003).
-- Normalised tables; constraints are the last line of defence against bad data.

-- +goose Up
CREATE EXTENSION IF NOT EXISTS citext; -- case-insensitive text: "An@x.com" = "an@x.com"

-- Keeps updated_at current on every UPDATE.
-- +goose StatementBegin
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
-- +goose StatementEnd

-- ── People ───────────────────────────────────────────────────────────────
CREATE TABLE users (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  email         citext      NOT NULL UNIQUE CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  name          text        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  password_hash text,       -- NULL for accounts that only sign in with Google (ACCT-02)
  role          text        NOT NULL DEFAULT 'user' CHECK (role IN ('admin', 'user')),
  is_active     boolean     NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER users_set_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Server-side sessions (BE-07). Only a SHA-256 hash of the cookie token is stored,
-- so a database leak does not leak usable sessions.
CREATE TABLE sessions (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash bytea       NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_agent text,
  ip         inet
);
CREATE INDEX sessions_user_id_idx    ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- ── Content ──────────────────────────────────────────────────────────────
CREATE TABLE books (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  slug             text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title            text        NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  subtitle         text,
  eyebrow          text,       -- small label on the cover, e.g. "Vol. 01"
  -- how the book looks on the shelf (CNT-03 cover designer)
  cover_color      text        NOT NULL DEFAULT '#1E293B' CHECK (cover_color      ~ '^#[0-9A-Fa-f]{6}$'),
  cover_text_color text        NOT NULL DEFAULT '#F1F5F9' CHECK (cover_text_color ~ '^#[0-9A-Fa-f]{6}$'),
  cover_image_url  text,
  spine_width      smallint    NOT NULL DEFAULT 40  CHECK (spine_width BETWEEN 12 AND 80),
  height           smallint    NOT NULL DEFAULT 340 CHECK (height BETWEEN 240 AND 400),
  tilt             real        NOT NULL DEFAULT 0   CHECK (tilt BETWEEN -8 AND 8),
  position         integer     NOT NULL,
  status           text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- DEFERRABLE: reordering can swap two positions inside one transaction
  CONSTRAINT books_position_key UNIQUE (position) DEFERRABLE INITIALLY DEFERRED
);
CREATE TRIGGER books_set_updated_at BEFORE UPDATE ON books
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE chapters (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id    uuid        NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  slug       text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title      text        NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  level      text        CHECK (level IN ('beginner', 'intermediate', 'advanced')),
  tags       text[]      NOT NULL DEFAULT '{}',
  body_md    text        NOT NULL DEFAULT '',
  position   integer     NOT NULL,
  status     text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- also serves as the index for "chapters of a book, in order"
  CONSTRAINT chapters_book_position_key UNIQUE (book_id, position) DEFERRABLE INITIALLY DEFERRED
);
CREATE TRIGGER chapters_set_updated_at BEFORE UPDATE ON chapters
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Who changed what ─────────────────────────────────────────────────────
-- Content history lives here now that Git no longer owns the content (ADR-0003).
CREATE TABLE audit_log (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id   uuid        REFERENCES users (id) ON DELETE SET NULL,
  action     text        NOT NULL,           -- e.g. 'book.create', 'user.role_change'
  entity     text        NOT NULL,           -- e.g. 'book', 'chapter', 'user'
  entity_id  text,
  details    jsonb       NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_created_at_idx ON audit_log (created_at DESC);
CREATE INDEX audit_log_entity_idx     ON audit_log (entity, entity_id);

-- +goose Down
DROP TABLE audit_log;
DROP TABLE chapters;
DROP TABLE books;
DROP TABLE sessions;
DROP TABLE users;
DROP FUNCTION set_updated_at();
DROP EXTENSION IF EXISTS citext;
