-- +goose Up
-- Content timestamps are optimistic-lock tokens. Advance even for fast consecutive
-- writes or a transaction that waited for another writer after it began.
-- +goose StatementBegin
CREATE FUNCTION set_content_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = GREATEST(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
  RETURN NEW;
END;
$$;
-- +goose StatementEnd
DROP TRIGGER books_set_updated_at ON books;
DROP TRIGGER chapters_set_updated_at ON chapters;
CREATE TRIGGER books_set_updated_at BEFORE UPDATE ON books FOR EACH ROW EXECUTE FUNCTION set_content_updated_at();
CREATE TRIGGER chapters_set_updated_at BEFORE UPDATE ON chapters FOR EACH ROW EXECUTE FUNCTION set_content_updated_at();

-- +goose Down
DROP TRIGGER books_set_updated_at ON books;
DROP TRIGGER chapters_set_updated_at ON chapters;
CREATE TRIGGER books_set_updated_at BEFORE UPDATE ON books FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER chapters_set_updated_at BEFORE UPDATE ON chapters FOR EACH ROW EXECUTE FUNCTION set_updated_at();
DROP FUNCTION set_content_updated_at();
