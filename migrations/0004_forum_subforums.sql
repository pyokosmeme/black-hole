-- Add optional 1-level parent_slug for classic forum subforums.
ALTER TABLE forum_boards ADD COLUMN parent_slug TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_forum_boards_parent
  ON forum_boards(space_uri, parent_slug, sort_order);
