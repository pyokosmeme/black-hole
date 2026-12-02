-- Add voluntary bot self-labeling fields to private forum member profiles.
ALTER TABLE forum_profiles ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE forum_profiles ADD COLUMN bot_label TEXT NOT NULL DEFAULT '';
