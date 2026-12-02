-- Add board-level NSFW flag (0 = SFW, 1 = NSFW).
ALTER TABLE forum_boards ADD COLUMN nsfw INTEGER NOT NULL DEFAULT 0;
