-- Settings (for example the timezone).
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Drafts: content that waits in the owner chat for approval.
-- source_chat_id / source_message_ids point to the preview copy in the owner chat.
-- That copy is also the source for copyMessage, so it must stay until publish.
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL,
  source_chat_id INTEGER NOT NULL,
  source_message_ids TEXT NOT NULL,
  kind TEXT NOT NULL,
  caption TEXT,
  link_text TEXT,
  link_url TEXT,
  silent INTEGER NOT NULL DEFAULT 0,
  panel_message_id INTEGER,
  prompt_message_id INTEGER,
  state TEXT NOT NULL DEFAULT 'preview',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drafts_owner_state ON drafts (owner_id, state);

-- Published posts (for later edit / delete).
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  chat_id TEXT NOT NULL,
  message_ids TEXT NOT NULL,
  kind TEXT NOT NULL,
  caption TEXT,
  link_text TEXT,
  link_url TEXT,
  silent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Scheduled posts.
CREATE TABLE IF NOT EXISTS scheduled_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  chat_id TEXT NOT NULL,
  source_chat_id INTEGER NOT NULL,
  source_message_ids TEXT NOT NULL,
  kind TEXT NOT NULL,
  caption TEXT,
  link_text TEXT,
  link_url TEXT,
  silent INTEGER NOT NULL DEFAULT 0,
  scheduled_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  result_message_ids TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scheduled_status_time ON scheduled_posts (status, scheduled_at);

-- Pending text input for editing an already published post.
CREATE TABLE IF NOT EXISTS pending_edits (
  owner_id INTEGER PRIMARY KEY,
  action TEXT NOT NULL,
  post_id INTEGER NOT NULL,
  prompt_message_id INTEGER,
  created_at INTEGER NOT NULL
);

-- Album (media group) collection buffer.
CREATE TABLE IF NOT EXISTS albums (
  group_id TEXT PRIMARY KEY,
  owner_id INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'collecting',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS album_items (
  group_id TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  message_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (group_id, message_id)
);
