-- ATProto Spaces state, synced comments, and private forum cache (Cloudflare D1)

CREATE TABLE IF NOT EXISTS space_state (
  space_uri TEXT PRIMARY KEY,
  space_type TEXT NOT NULL,
  authority_did TEXT NOT NULL,
  skey TEXT NOT NULL,
  policy_json TEXT NOT NULL,
  initialized INTEGER NOT NULL DEFAULT 0,
  space_rev TEXT,
  notify_token TEXT,
  credential TEXT,
  credential_exp INTEGER,
  credential_priv_jwk TEXT,
  credential_pub_did_key TEXT,
  last_sync_at TEXT,
  last_sync_error TEXT
);

CREATE TABLE IF NOT EXISTS space_writers (
  space_uri TEXT NOT NULL,
  repo_did TEXT NOT NULL,
  repo_rev TEXT,
  space_rev TEXT,
  commit_data TEXT,
  removed INTEGER NOT NULL DEFAULT 0,
  last_synced_rev TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (space_uri, repo_did)
);

CREATE TABLE IF NOT EXISTS space_members (
  space_uri TEXT NOT NULL,
  did TEXT NOT NULL,
  handle TEXT,
  can_read INTEGER NOT NULL DEFAULT 1,
  can_write INTEGER NOT NULL DEFAULT 1,
  role TEXT NOT NULL DEFAULT 'member',
  granted_by TEXT,
  pds_sync_pending INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (space_uri, did)
);

CREATE INDEX IF NOT EXISTS idx_space_members_role
  ON space_members (space_uri, role, can_read, can_write);

CREATE TABLE IF NOT EXISTS space_labels (
  uri TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  author_did TEXT NOT NULL,
  target_uri TEXT NOT NULL,
  val TEXT NOT NULL,
  cts TEXT NOT NULL,
  exp TEXT
);

CREATE INDEX IF NOT EXISTS idx_space_labels_target
  ON space_labels (space_uri, target_uri, val);

CREATE TABLE IF NOT EXISTS comments (
  uri TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  subject_uri TEXT NOT NULL,
  author_did TEXT NOT NULL,
  author_handle TEXT,
  rkey TEXT NOT NULL,
  message TEXT NOT NULL,
  reply_to TEXT,
  created_at TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_comments_subject
  ON comments (space_uri, subject_uri, deleted, created_at);

CREATE INDEX IF NOT EXISTS idx_comments_author
  ON comments (space_uri, author_did);

CREATE TABLE IF NOT EXISTS comment_likes (
  uri TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  target_uri TEXT NOT NULL,
  author_did TEXT NOT NULL,
  rkey TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (space_uri, target_uri, author_did)
);

CREATE INDEX IF NOT EXISTS idx_comment_likes_target
  ON comment_likes (space_uri, target_uri);

CREATE TABLE IF NOT EXISTS forum_boards (
  slug TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  record_uri TEXT NOT NULL,
  author_did TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  locked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forum_boards_order
  ON forum_boards (sort_order, slug);

CREATE TABLE IF NOT EXISTS forum_topics (
  uri TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  board_slug TEXT NOT NULL,
  author_did TEXT NOT NULL,
  author_handle TEXT,
  rkey TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  announcement INTEGER NOT NULL DEFAULT 0,
  locked INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  reply_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  last_post_at TEXT NOT NULL,
  last_post_author_did TEXT NOT NULL,
  last_post_author_handle TEXT
);

CREATE INDEX IF NOT EXISTS idx_forum_topics_board
  ON forum_topics (board_slug, deleted, hidden, announcement, pinned, last_post_at);

CREATE TABLE IF NOT EXISTS forum_posts (
  uri TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  topic_uri TEXT NOT NULL,
  board_slug TEXT NOT NULL,
  author_did TEXT NOT NULL,
  author_handle TEXT,
  rkey TEXT NOT NULL,
  body TEXT NOT NULL,
  quote_uri TEXT,
  hidden INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_forum_posts_topic
  ON forum_posts (topic_uri, deleted, hidden, created_at);

CREATE TABLE IF NOT EXISTS forum_profiles (
  did TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  handle TEXT,
  display_name TEXT,
  title TEXT,
  signature TEXT,
  location TEXT,
  post_count INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS forum_mod_actions (
  uri TEXT PRIMARY KEY,
  space_uri TEXT NOT NULL,
  actor_did TEXT NOT NULL,
  actor_handle TEXT,
  action TEXT NOT NULL,
  target_uri TEXT NOT NULL,
  target_board_slug TEXT,
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forum_mod_created
  ON forum_mod_actions (created_at);
