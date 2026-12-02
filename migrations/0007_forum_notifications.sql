-- In-app private forum notifications, watched topics, and per-member topic read state.

CREATE TABLE IF NOT EXISTS forum_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  space_uri TEXT NOT NULL,
  recipient_did TEXT NOT NULL,
  actor_did TEXT NOT NULL,
  actor_handle TEXT NOT NULL,
  kind TEXT NOT NULL,
  topic_uri TEXT NOT NULL,
  topic_title TEXT NOT NULL,
  board_slug TEXT NOT NULL,
  post_uri TEXT NOT NULL DEFAULT '',
  post_rkey TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  read_at TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_forum_notifs_recipient
  ON forum_notifications (space_uri, recipient_did, read_at, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_forum_notifs_dedupe
  ON forum_notifications (space_uri, recipient_did, kind, topic_uri, post_uri);

CREATE TABLE IF NOT EXISTS forum_topic_subscriptions (
  space_uri TEXT NOT NULL,
  topic_uri TEXT NOT NULL,
  did TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (space_uri, topic_uri, did)
);

CREATE INDEX IF NOT EXISTS idx_forum_subs_user
  ON forum_topic_subscriptions (space_uri, did);

CREATE TABLE IF NOT EXISTS forum_topic_reads (
  space_uri TEXT NOT NULL,
  topic_uri TEXT NOT NULL,
  did TEXT NOT NULL,
  last_read_at TEXT NOT NULL,
  PRIMARY KEY (space_uri, topic_uri, did)
);

CREATE INDEX IF NOT EXISTS idx_forum_reads_user
  ON forum_topic_reads (space_uri, did);
