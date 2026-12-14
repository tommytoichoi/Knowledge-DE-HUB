-- Highlights and notes (ticket RDR-04).
-- An annotation marks a range of text in one chapter: a start and an end content
-- anchor (block id + character offset), never page numbers. `quote` is the text
-- that was selected; the reader uses it to find the passage again after an admin
-- edits the chapter and the offsets no longer fit.

-- +goose Up
CREATE TABLE annotations (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid        NOT NULL REFERENCES users (id)    ON DELETE CASCADE,
  book_id        uuid        NOT NULL REFERENCES books (id)    ON DELETE CASCADE,
  chapter_id     uuid        NOT NULL REFERENCES chapters (id) ON DELETE CASCADE,
  start_block_id text        NOT NULL CHECK (length(start_block_id) BETWEEN 1 AND 200),
  start_offset   integer     NOT NULL CHECK (start_offset >= 0),
  end_block_id   text        NOT NULL CHECK (length(end_block_id) BETWEEN 1 AND 200),
  end_offset     integer     NOT NULL CHECK (end_offset >= 0),
  quote          text        NOT NULL CHECK (length(quote) BETWEEN 1 AND 2000),
  color          text        NOT NULL CHECK (color IN ('yellow', 'green', 'blue', 'pink')),
  note           text        NOT NULL DEFAULT '' CHECK (length(note) <= 2000), -- '' = a highlight without a note
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER annotations_set_updated_at BEFORE UPDATE ON annotations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- The reader asks for "my annotations in this book", in the order they were made.
CREATE INDEX annotations_user_book_idx  ON annotations (user_id, book_id, created_at);
-- Let ON DELETE CASCADE find the rows of a deleted book/chapter without a full scan.
CREATE INDEX annotations_book_id_idx    ON annotations (book_id);
CREATE INDEX annotations_chapter_id_idx ON annotations (chapter_id);

-- +goose Down
DROP TABLE annotations;
