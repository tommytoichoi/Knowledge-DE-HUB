-- Bookmark ribbon (ticket RDR-03).
-- A bookmark is a content anchor (chapter + block id + character offset), like a
-- reading position, never a page number. It is a separate table from
-- reading_progress on purpose: progress follows the reader automatically, the
-- bookmark only moves when the reader places it.

-- +goose Up
-- One row per (user, book): the single ribbon that learner keeps in that book.
CREATE TABLE bookmarks (
  user_id     uuid        NOT NULL REFERENCES users (id)    ON DELETE CASCADE,
  book_id     uuid        NOT NULL REFERENCES books (id)    ON DELETE CASCADE,
  chapter_id  uuid        NOT NULL REFERENCES chapters (id) ON DELETE CASCADE,
  block_id    text        NOT NULL CHECK (length(block_id) BETWEEN 1 AND 200),
  char_offset integer     NOT NULL DEFAULT 0 CHECK (char_offset >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(), -- when the ribbon was first placed in this book
  updated_at  timestamptz NOT NULL DEFAULT now(), -- when it was last moved
  -- also serves as the index for "all bookmarks of one user"
  PRIMARY KEY (user_id, book_id)
);
CREATE TRIGGER bookmarks_set_updated_at BEFORE UPDATE ON bookmarks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Let ON DELETE CASCADE find the rows of a deleted book/chapter without a full scan.
CREATE INDEX bookmarks_book_id_idx    ON bookmarks (book_id);
CREATE INDEX bookmarks_chapter_id_idx ON bookmarks (chapter_id);

-- +goose Down
DROP TABLE bookmarks;
