-- Add first-class free-text pronouns flair to private forum member profiles.
ALTER TABLE forum_profiles ADD COLUMN pronouns TEXT NOT NULL DEFAULT '';
