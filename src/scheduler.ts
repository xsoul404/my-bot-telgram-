import type { Env } from "./types";
import * as db from "./db";
import * as T from "./texts";
import { createApi } from "./telegram";
import { sendToChannel } from "./channel";
import { friendlyError, isPermanentError } from "./errors";
import { formatLocal } from "./time";
import { getTimezone } from "./ui";
import { finalizeAlbum } from "./albums";
import { notifyPublished } from "./posts";
import { nowSec } from "./config";
import { parseMeta } from "./meta";

const MAX_ATTEMPTS = 3;

/** Runs on every Cron Trigger (once a minute). */
export async function runScheduled(env: Env): Promise<void> {
  const api = createApi(env);
  const now = nowSec();

  // 1. Finish albums left in the buffer (for example if an isolate stopped mid-way).
  for (const groupId of await db.listStaleAlbums(env, now - 20)) {
    try {
      await finalizeAlbum(env, groupId);
    } catch (err) {
      console.error("stale album failed", groupId, err);
    }
  }

  // 2. Publish due scheduled posts.
  const due = await db.claimDueScheduled(env, now);
  for (const row of due) {
    try {
      const messageIds = await sendToChannel(api, env, {
        kind: row.kind,
        chatId: row.source_chat_id,
        messageIds: db.parseIds(row.source_message_ids),
        linkText: row.link_text,
        linkUrl: row.link_url,
        silent: row.silent === 1,
        caption: row.caption,
        meta: parseMeta(row.meta),
      });

      const postId = await db.insertPost(env, {
        owner_id: row.owner_id,
        chat_id: row.chat_id,
        message_ids: JSON.stringify(messageIds),
        kind: row.kind,
        caption: row.caption,
        link_text: row.link_text,
        link_url: row.link_url,
        silent: row.silent,
        meta: row.meta,
        created_at: nowSec(),
      });
      await db.markScheduledSent(env, row.id, JSON.stringify(messageIds));

      const meta = parseMeta(row.meta);
      if (meta.pin && messageIds.length > 0) {
        try {
          await api.pinChatMessage(row.chat_id, messageIds[0], { disable_notification: true });
        } catch (err) {
          await api.sendMessage(row.owner_id, "❌ سنجاق پست ناموفق بود: " + friendlyError(err)).catch(() => {});
        }
      }

      // The source copy in the owner chat is no longer needed.
      for (const mid of db.parseIds(row.source_message_ids)) {
        await api.deleteMessage(row.source_chat_id, mid).catch(() => {});
      }

      const post = await db.getPost(env, postId);
      if (post) {
        await notifyPublished(api, env, post, true).catch((err) => console.error("notify owner failed", err));
      }
    } catch (err) {
      const reason = friendlyError(err);
      if (!isPermanentError(err) && row.attempts + 1 < MAX_ATTEMPTS) {
        await db.retryScheduledLater(env, row.id, reason);
        continue;
      }
      console.error("scheduled post failed", row.id, err);
      await db.markScheduledFailed(env, row.id, reason);
      const tz = await getTimezone(env);
      await api
        .sendMessage(row.owner_id, T.scheduledFailed(formatLocal(row.scheduled_at, tz), tz, reason))
        .catch(() => {});
    }
  }

  // 3. Drop old unfinished drafts.
  await db.deleteOldDrafts(env, now - 7 * 86400);
}
