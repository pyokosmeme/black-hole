-- Private Space avatars and forum-only member aesthetic preferences
ALTER TABLE forum_profiles ADD COLUMN avatar_data TEXT;
ALTER TABLE forum_profiles ADD COLUMN avatar_mime TEXT;
ALTER TABLE forum_profiles ADD COLUMN prefs_json TEXT;
