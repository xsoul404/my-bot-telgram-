import type { Api } from "grammy";
import { InlineKeyboard } from "grammy";
import type { Env } from "./types";
import type { PostRow } from "./db";
import * as db from "./db";
import * as T from "./texts";
import { UserError, ignoreNotModified } from "./errors";
import { isClearCommand, parseLinkInput } from "./links";
import { formatLocal } from "./time";
import { canEditCaption, canHaveLink, getTimezone, postKeyboard } from "./ui";

/** Sends the owner message with edit / delete buttons for a published post. */
export async function notifyPublished(api: Api, env: Env, post: PostRow, scheduled: boolean): Promise<void> {
  const tz = await getTimezone(env);
  const when = formatLocal(post.created_at, tz);
  const text = scheduled ? T.scheduledPublished(when, tz) : T.published(when, tz);
  await api.sendMessage(post.owner_id, text, { reply_markup: postKeyboard(post) });
}

/** Edits caption (or text) of a published post in the channel. */
export async function applyPostCaption(env: Env, api: Api, post: PostRow, raw: string): Promise<PostRow> {
  if (!canEditCaption(post.kind)) throw new UserError(T.captionNotSupported);
  const msgId = db.parseIds(post.message_ids)[0];
  if (!msgId) throw new UserError(T.postNotFound);

  let caption: string;
  if (isClearCommand(raw)) {
    if (post.kind === "text") throw new UserError(T.emptyTextError);
    caption = "";
  } else {
    caption = raw;
  }

  const updated: PostRow = { ...post, caption };
  if (post.kind === "text") {
    await ignoreNotModified(
      api.editMessageText(post.chat_id, msgId, caption, { reply_markup: postKeyboard(updated) }),
    );
  } else {
    await ignoreNotModified(
      api.editMessageCaption(post.chat_id, msgId, { caption, reply_markup: postKeyboard(updated) }),
    );
  }

  await db.updatePostCaption(env, post.id, caption);
  return updated;
}

/** Sets or removes the inline link button of a published post in the channel. */
export async function applyPostLink(env: Env, api: Api, post: PostRow, raw: string): Promise<PostRow> {
  if (!canHaveLink(post.kind)) throw new UserError(T.linkNotSupported);
  const msgId = db.parseIds(post.message_ids)[0];
  if (!msgId) throw new UserError(T.postNotFound);

  let linkText: string | null = null;
  let linkUrl: string | null = null;
  if (!isClearCommand(raw)) {
    const parsed = parseLinkInput(raw);
    if (!parsed) throw new UserError(T.linkFormatError);
    linkText = parsed.text;
    linkUrl = parsed.url;
  }

  const kb = linkText && linkUrl ? new InlineKeyboard().url(linkText, linkUrl) : new InlineKeyboard();
  await ignoreNotModified(api.editMessageReplyMarkup(post.chat_id, msgId, { reply_markup: kb }));

  await db.updatePostLink(env, post.id, linkText, linkUrl);
  return { ...post, link_text: linkText, link_url: linkUrl };
}

/** Deletes a published post from the channel. */
export async function deletePost(env: Env, api: Api, post: PostRow): Promise<void> {
  const ids = db.parseIds(post.message_ids);
  if (ids.length === 0) throw new UserError(T.postNotFound);
  if (ids.length === 1) await api.deleteMessage(post.chat_id, ids[0]);
  else await api.deleteMessages(post.chat_id, ids);
  await db.deletePost(env, post.id);
}
