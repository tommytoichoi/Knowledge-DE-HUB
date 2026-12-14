-- Reading settings per account (ticket RDR-05).
-- The browser keeps its own copy in localStorage; this row is what lets the same
-- theme, font and layout follow a learner to another browser after sign-in.

-- +goose Up
-- One row per user. Every column has a CHECK with the same limits the reader UI
-- uses, so a row can never hold a value the reader cannot draw.
CREATE TABLE reading_settings (
  user_id     uuid         PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  theme       text         NOT NULL CHECK (theme   IN ('day', 'sepia', 'night', 'focus')),
  font        text         NOT NULL CHECK (font    IN ('serif', 'sans', 'mono')),
  font_size   integer      NOT NULL CHECK (font_size BETWEEN 14 AND 24),          -- body text size in px
  line_height numeric(3,2) NOT NULL CHECK (line_height BETWEEN 1.40 AND 2.00),    -- unitless, two decimals
  margins     text         NOT NULL CHECK (margins IN ('narrow', 'normal', 'wide')),
  layout      text         NOT NULL CHECK (layout  IN ('pages', 'scroll')),
  updated_at  timestamptz  NOT NULL DEFAULT now()
);
CREATE TRIGGER reading_settings_set_updated_at BEFORE UPDATE ON reading_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- +goose Down
DROP TABLE reading_settings;
