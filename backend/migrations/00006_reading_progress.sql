-- Reading progress (ticket RDR-06) and reading events (ticket ANA-01).
-- A position is a content anchor (chapter + block id + character offset), never a
-- page number: pages change with the font size and the window, anchors do not.

-- +goose Up
-- One row per (user, book): where that learner last stopped in that book.
CREATE TABLE reading_progress (
  user_id     uuid         NOT NULL REFERENCES users (id)    ON DELETE CASCADE,
  book_id     uuid         NOT NULL REFERENCES books (id)    ON DELETE CASCADE,
  chapter_id  uuid         NOT NULL REFERENCES chapters (id) ON DELETE CASCADE,
  block_id    text         NOT NULL CHECK (length(block_id) BETWEEN 1 AND 200),
  char_offset integer      NOT NULL DEFAULT 0 CHECK (char_offset >= 0),
  percent     numeric(5,2) NOT NULL DEFAULT 0 CHECK (percent BETWEEN 0 AND 100),
  updated_at  timestamptz  NOT NULL DEFAULT now(),
  -- also serves as the index for "all progress rows of one user"
  PRIMARY KEY (user_id, book_id)
);
CREATE TRIGGER reading_progress_set_updated_at BEFORE UPDATE ON reading_progress
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Let ON DELETE CASCADE find the rows of a deleted book/chapter without a full scan.
CREATE INDEX reading_progress_book_id_idx    ON reading_progress (book_id);
CREATE INDEX reading_progress_chapter_id_idx ON reading_progress (chapter_id);

-- Append-only facts for analytics (ANA-02 copies them to DuckDB). No reader content
-- and no personal text: only ids, a kind and a duration.
CREATE TABLE reading_events (
  id         bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid        REFERENCES users (id) ON DELETE SET NULL, -- NULL for guests
  anon_id    text        NOT NULL CHECK (anon_id ~ '^[A-Za-z0-9-]{8,64}$'), -- random id made by the browser
  book_id    uuid        NOT NULL REFERENCES books (id) ON DELETE CASCADE,
  chapter_id uuid        REFERENCES chapters (id) ON DELETE CASCADE, -- NULL for book-level events
  kind       text        NOT NULL CHECK (kind IN ('open', 'page', 'complete')),
  seconds    integer     NOT NULL DEFAULT 0 CHECK (seconds BETWEEN 0 AND 3600),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- For the incremental sync job (ANA-02): "new rows since X", overall and per book.
CREATE INDEX reading_events_created_at_idx      ON reading_events (created_at);
CREATE INDEX reading_events_book_created_at_idx ON reading_events (book_id, created_at);

-- +goose Down
DROP TABLE reading_events;
DROP TABLE reading_progress;
