-- Private Forum R2 media attachments & quota accounting (0008)

CREATE TABLE IF NOT EXISTS forum_media (
  id TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  uploader_did TEXT NOT NULL,
  uploader_handle TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('image', 'video', 'audio')),
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_forum_media_space_active
  ON forum_media (space_uri, deleted, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_forum_media_uploader
  ON forum_media (space_uri, uploader_did, deleted, created_at DESC);
