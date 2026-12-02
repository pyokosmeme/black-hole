-- Add accessible alt text storage to private forum R2 media attachments (0009)
ALTER TABLE forum_media ADD COLUMN alt_text TEXT NOT NULL DEFAULT '';
