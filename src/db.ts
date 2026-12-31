import type { Message } from "grammy/types";
import type { Env } from "./types";
import { nowSec } from "./config";

export type DraftState = "preview" | "await_caption" | "await_link" | "await_word" | "await_time";

export interface DraftRow {
  id: string;
  owner_id: number;
  source_chat_id: number;
  source_message_ids: string;
  kind: string;
  caption: string | null;
  link_text: string | null;
  link_url: string | null;
  silent: number;
  meta: string | null;
  panel_message_id: number | null;
  prompt_message_id: number | null;
  state: DraftState;
  created_at: number;
}

export interface PostRow {
  id: number;
  owner_id: number;
  chat_id: string;
  message_ids: string;
  kind: string;
  caption: string | null;
  link_text: string | null;
  link_url: string | null;
  silent: number;
  meta: string | null;
  created_at: number;
}

export interface ScheduledRow {
  id: number;
  owner_id: number;
  chat_id: string;
  source_chat_id: number;
  source_message_ids: string;
  kind: string;
  caption: string | null;
  link_text: string | null;
  link_url: string | null;
  silent: number;
  meta: string | null;
  scheduled_at: number;
  status: string;
  attempts: number;
  error: string | null;
  result_message_ids: string | null;
  created_at: number;
}

export interface PendingEditRow {
  owner_id: number;
  action: string;
  post_id: number;
  prompt_message_id: number | null;
  created_at: number;
}

export interface AlbumRow {
  group_id: string;
  owner_id: number;
  chat_id: number;
  status: string;
  created_at: number;
  updated_at: number;
}

export function parseIds(json: string | null): number[] {
  if (!json) return [];
  try {
    const value = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value.map(Number).filter((n) => Number.isFinite(n));
  } catch {
    return [];
  }
}

// ---------- settings ----------

export async function getSetting(env: Env, key: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
    .bind(key, value)
    .run();
}

// ---------- drafts ----------

export async function insertDraft(env: Env, d: DraftRow): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO drafts (id, owner_id, source_chat_id, source_message_ids, kind, caption, link_text, link_url,
       silent, meta, panel_message_id, prompt_message_id, state, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      d.id,
      d.owner_id,
      d.source_chat_id,
      d.source_message_ids,
      d.kind,
      d.caption,
      d.link_text,
      d.link_url,
      d.silent,
      d.meta,
      d.panel_message_id,
      d.prompt_message_id,
      d.state,
      d.created_at,
    )
    .run();
}

export async function getDraft(env: Env, id: string): Promise<DraftRow | null> {
  return env.DB.prepare("SELECT * FROM drafts WHERE id = ?").bind(id).first<DraftRow>();
}

export async function getAwaitingDraft(env: Env, ownerId: number): Promise<DraftRow | null> {
  return env.DB.prepare(
    "SELECT * FROM drafts WHERE owner_id = ? AND state != 'preview' ORDER BY created_at DESC LIMIT 1",
  )
    .bind(ownerId)
    .first<DraftRow>();
}

/** Sets the draft state. Only one draft (or pending edit) per owner can wait for input. */
export async function setDraftState(
  env: Env,
  id: string,
  ownerId: number,
  state: DraftState,
  promptMessageId: number | null,
): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE drafts SET state = 'preview', prompt_message_id = NULL WHERE owner_id = ? AND id != ? AND state != 'preview'",
    ).bind(ownerId, id),
    env.DB.prepare("UPDATE drafts SET state = ?, prompt_message_id = ? WHERE id = ?").bind(state, promptMessageId, id),
    env.DB.prepare("DELETE FROM pending_edits WHERE owner_id = ?").bind(ownerId),
  ]);
}

export async function setDraftCaption(env: Env, id: string, caption: string): Promise<void> {
  await env.DB.prepare("UPDATE drafts SET caption = ? WHERE id = ?").bind(caption, id).run();
}

export async function setDraftLink(env: Env, id: string, text: string | null, url: string | null): Promise<void> {
  await env.DB.prepare("UPDATE drafts SET link_text = ?, link_url = ? WHERE id = ?").bind(text, url, id).run();
}

export async function setDraftSilent(env: Env, id: string, silent: number): Promise<void> {
  await env.DB.prepare("UPDATE drafts SET silent = ? WHERE id = ?").bind(silent, id).run();
}

export async function setDraftMeta(env: Env, id: string, meta: string): Promise<void> {
  await env.DB.prepare("UPDATE drafts SET meta = ? WHERE id = ?").bind(meta, id).run();
}

export async function deleteDraft(env: Env, id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM drafts WHERE id = ?").bind(id).run();
}

export async function deleteOldDrafts(env: Env, olderThanSec: number): Promise<void> {
  await env.DB.prepare("DELETE FROM drafts WHERE created_at < ?").bind(olderThanSec).run();
}

// ---------- published posts ----------

export interface NewPost {
  owner_id: number;
  chat_id: string;
  message_ids: string;
  kind: string;
  caption: string | null;
  link_text: string | null;
  link_url: string | null;
  silent: number;
  meta: string | null;
  created_at: number;
}

export async function insertPost(env: Env, p: NewPost): Promise<number> {
  const res = await env.DB.prepare(
    `INSERT INTO posts (owner_id, chat_id, message_ids, kind, caption, link_text, link_url, silent, meta, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(p.owner_id, p.chat_id, p.message_ids, p.kind, p.caption, p.link_text, p.link_url, p.silent, p.meta, p.created_at)
    .run();
  return Number(res.meta.last_row_id);
}

export async function getPost(env: Env, id: number): Promise<PostRow | null> {
  return env.DB.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first<PostRow>();
}

export async function updatePostCaption(env: Env, id: number, caption: string): Promise<void> {
  await env.DB.prepare("UPDATE posts SET caption = ? WHERE id = ?").bind(caption, id).run();
}

export async function updatePostLink(env: Env, id: number, text: string | null, url: string | null): Promise<void> {
  await env.DB.prepare("UPDATE posts SET link_text = ?, link_url = ? WHERE id = ?").bind(text, url, id).run();
}

export async function updatePostMeta(env: Env, id: number, meta: string): Promise<void> {
  await env.DB.prepare("UPDATE posts SET meta = ? WHERE id = ?").bind(meta, id).run();
}

export async function deletePost(env: Env, id: number): Promise<void> {
  await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
}

// ---------- pending edits of published posts ----------

export async function getPendingEdit(env: Env, ownerId: number): Promise<PendingEditRow | null> {
  return env.DB.prepare("SELECT * FROM pending_edits WHERE owner_id = ?").bind(ownerId).first<PendingEditRow>();
}

export async function setPendingEdit(
  env: Env,
  ownerId: number,
  action: string,
  postId: number,
  promptMessageId: number | null,
): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE drafts SET state = 'preview', prompt_message_id = NULL WHERE owner_id = ? AND state != 'preview'",
    ).bind(ownerId),
    env.DB.prepare(
      `INSERT INTO pending_edits (owner_id, action, post_id, prompt_message_id, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(owner_id) DO UPDATE SET action = excluded.action, post_id = excluded.post_id,
         prompt_message_id = excluded.prompt_message_id, created_at = excluded.created_at`,
    ).bind(ownerId, action, postId, promptMessageId, nowSec()),
  ]);
}

export async function deletePendingEdit(env: Env, ownerId: number): Promise<void> {
  await env.DB.prepare("DELETE FROM pending_edits WHERE owner_id = ?").bind(ownerId).run();
}

// ---------- scheduled posts ----------

export interface NewScheduled {
  owner_id: number;
  chat_id: string;
  source_chat_id: number;
  source_message_ids: string;
  kind: string;
  caption: string | null;
  link_text: string | null;
  link_url: string | null;
  silent: number;
  meta: string | null;
  scheduled_at: number;
}

export async function insertScheduled(env: Env, s: NewScheduled): Promise<number> {
  const res = await env.DB.prepare(
    `INSERT INTO scheduled_posts (owner_id, chat_id, source_chat_id, source_message_ids, kind, caption,
       link_text, link_url, silent, meta, scheduled_at, status, attempts, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?)`,
  )
    .bind(
      s.owner_id,
      s.chat_id,
      s.source_chat_id,
      s.source_message_ids,
      s.kind,
      s.caption,
      s.link_text,
      s.link_url,
      s.silent,
      s.meta,
      s.scheduled_at,
      nowSec(),
    )
    .run();
  return Number(res.meta.last_row_id);
}

export async function getScheduled(env: Env, id: number): Promise<ScheduledRow | null> {
  return env.DB.prepare("SELECT * FROM scheduled_posts WHERE id = ?").bind(id).first<ScheduledRow>();
}

export async function listPendingScheduled(env: Env, ownerId: number): Promise<ScheduledRow[]> {
  const res = await env.DB.prepare(
    "SELECT * FROM scheduled_posts WHERE owner_id = ? AND status = 'pending' ORDER BY scheduled_at ASC LIMIT 50",
  )
    .bind(ownerId)
    .all<ScheduledRow>();
  return res.results ?? [];
}

export async function cancelScheduled(env: Env, id: number): Promise<boolean> {
  const res = await env.DB.prepare("UPDATE scheduled_posts SET status = 'cancelled' WHERE id = ? AND status = 'pending'")
    .bind(id)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

/** Returns due posts and atomically moves each one to 'sending'. */
export async function claimDueScheduled(env: Env, now: number): Promise<ScheduledRow[]> {
  const res = await env.DB.prepare(
    "SELECT * FROM scheduled_posts WHERE status = 'pending' AND scheduled_at <= ? ORDER BY scheduled_at ASC LIMIT 20",
  )
    .bind(now)
    .all<ScheduledRow>();
  const claimed: ScheduledRow[] = [];
  for (const row of res.results ?? []) {
    const upd = await env.DB.prepare("UPDATE scheduled_posts SET status = 'sending' WHERE id = ? AND status = 'pending'")
      .bind(row.id)
      .run();
    if ((upd.meta.changes ?? 0) > 0) claimed.push(row);
  }
  return claimed;
}

export async function markScheduledSent(env: Env, id: number, resultMessageIds: string): Promise<void> {
  await env.DB.prepare("UPDATE scheduled_posts SET status = 'sent', result_message_ids = ?, error = NULL WHERE id = ?")
    .bind(resultMessageIds, id)
    .run();
}

export async function markScheduledFailed(env: Env, id: number, error: string): Promise<void> {
  await env.DB.prepare("UPDATE scheduled_posts SET status = 'failed', error = ? WHERE id = ?").bind(error, id).run();
}

export async function retryScheduledLater(env: Env, id: number, error: string): Promise<void> {
  await env.DB.prepare(
    "UPDATE scheduled_posts SET status = 'pending', attempts = attempts + 1, error = ? WHERE id = ? AND status = 'sending'",
  )
    .bind(error, id)
    .run();
}

// ---------- albums (media groups) ----------

export async function addAlbumItem(
  env: Env,
  groupId: string,
  ownerId: number,
  chatId: number,
  message: Message,
): Promise<void> {
  const now = nowSec();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO albums (group_id, owner_id, chat_id, status, created_at, updated_at)
       VALUES (?, ?, ?, 'collecting', ?, ?)
       ON CONFLICT(group_id) DO UPDATE SET status = 'collecting', updated_at = excluded.updated_at`,
    ).bind(groupId, ownerId, chatId, now, now),
    env.DB.prepare(
      "INSERT OR IGNORE INTO album_items (group_id, message_id, message_json, created_at) VALUES (?, ?, ?, ?)",
    ).bind(groupId, message.message_id, JSON.stringify(message), now),
  ]);
}

export async function countAlbumItems(env: Env, groupId: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM album_items WHERE group_id = ?")
    .bind(groupId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

/** Moves an album from 'collecting' to 'processed'. Only one caller wins. */
export async function claimAlbum(env: Env, groupId: string): Promise<boolean> {
  const res = await env.DB.prepare("UPDATE albums SET status = 'processed' WHERE group_id = ? AND status = 'collecting'")
    .bind(groupId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function getAlbum(env: Env, groupId: string): Promise<AlbumRow | null> {
  return env.DB.prepare("SELECT * FROM albums WHERE group_id = ?").bind(groupId).first<AlbumRow>();
}

export async function getAlbumItems(env: Env, groupId: string): Promise<Message[]> {
  const res = await env.DB.prepare("SELECT message_json FROM album_items WHERE group_id = ? ORDER BY message_id ASC")
    .bind(groupId)
    .all<{ message_json: string }>();
  const out: Message[] = [];
  for (const row of res.results ?? []) {
    try {
      out.push(JSON.parse(row.message_json) as Message);
    } catch {
      // skip broken row
    }
  }
  return out;
}

export async function deleteAlbumItems(env: Env, groupId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM album_items WHERE group_id = ?").bind(groupId).run();
}

export async function listStaleAlbums(env: Env, updatedBeforeSec: number): Promise<string[]> {
  const res = await env.DB.prepare(
    "SELECT group_id FROM albums WHERE status = 'collecting' AND updated_at <= ? LIMIT 20",
  )
    .bind(updatedBeforeSec)
    .all<{ group_id: string }>();
  return (res.results ?? []).map((r) => r.group_id);
}
