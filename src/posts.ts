import type { Api } from "grammy";
import { InlineKeyboard } from "grammy";
import type { Env } from "./types";
import type { PostRow } from "./db";
import * as db from "./db";
import * as T from "./texts";
import { UserError, ignoreNotModified } from "./errors";
import { isClearCommand, parseLinkInput, parseWordLinkInput } from "./links";
import { formatLocal } from "./time";
import { canEditCaption, canHaveLink, getTimezone, postKeyboard } from "./ui";
import { editMessageSpoiler } from "./channel";
import { buildLinkPreviewOptions, canCaptionAbove, canSpoiler, linkWordInText, parseMeta, serializeMeta } from "./meta";

/** Sends the owner message with edit / delete buttons for a published post. */
export async function notifyPublished(api: Api, env: Env, post: PostRow, scheduled: boolean): Promise<void> {
  const tz = await getTimezone(env);
  const when = formatLocal(post.created_at, tz);
  const text = scheduled ? T.scheduledPublished(when, tz) : T.published(when, tz);
  await api.sendMessage(post.owner_id, text, { reply_markup: postKeyboard(post) });
}

/** Edits caption (or text) of a published post in the channel. */
export async function applyPostCaption(
  env: Env,
  api: Api,
  post: PostRow,
  raw: string,
  entities: import("grammy/types").MessageEntity[] = [],
): Promise<PostRow> {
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
  const captionEntities = caption && entities.length > 0 ? entities : undefined;
  const meta = parseMeta(post.meta);
  const updated: PostRow = { ...post, caption, meta: serializeMeta({ ...meta, entities: caption ? entities : [] }) };

  if (post.kind === "text") {
    const lpo = buildLinkPreviewOptions(parseMeta(post.meta), caption);
    await ignoreNotModified(
      api.editMessageText(post.chat_id, msgId, caption, {
        ...(captionEntities ? { entities: captionEntities } : {}),
        ...(lpo ? { link_preview_options: lpo } : {}),
        reply_markup: postKeyboard(updated),
      }),
    );
  } else {
    await ignoreNotModified(
      api.editMessageCaption(post.chat_id, msgId, {
        caption,
        ...(captionEntities ? { caption_entities: captionEntities } : {}),
        reply_markup: postKeyboard(updated),
      }),
    );
  }

  await db.updatePostCaption(env, post.id, caption);
  await db.updatePostMeta(env, post.id, updated.meta!);
  return updated;
}

/** Links one word of a published post to a URL, keeping other formatting. */
export async function applyPostWordLink(env: Env, api: Api, post: PostRow, raw: string): Promise<PostRow> {
  if (!canEditCaption(post.kind)) throw new UserError(T.captionNotSupported);
  const msgId = db.parseIds(post.message_ids)[0];
  if (!msgId) throw new UserError(T.postNotFound);
  if (!post.caption) throw new UserError(T.emptyTextError);

  const meta = parseMeta(post.meta);
  const current = meta.entities ?? [];

  let entities: import("grammy/types").MessageEntity[];
  if (isClearCommand(raw)) {
    entities = current.filter((e) => e.type !== "text_link");
  } else {
    const parsed = parseWordLinkInput(raw);
    if (!parsed) throw new UserError(T.wordLinkFormatError);
    entities = linkWordInText(post.caption, current, parsed.word, parsed.url);
  }

  const updated: PostRow = { ...post, meta: serializeMeta({ ...meta, entities }) };
  const captionEntities = entities.length > 0 ? entities : undefined;
  if (post.kind === "text") {
    const lpo = buildLinkPreviewOptions(parseMeta(post.meta), post.caption);
    await ignoreNotModified(
      api.editMessageText(post.chat_id, msgId, post.caption, {
        ...(captionEntities ? { entities: captionEntities } : {}),
        ...(lpo ? { link_preview_options: lpo } : {}),
        reply_markup: postKeyboard(updated),
      }),
    );
  } else {
    await ignoreNotModified(
      api.editMessageCaption(post.chat_id, msgId, {
        caption: post.caption,
        ...(captionEntities ? { caption_entities: captionEntities } : {}),
        reply_markup: postKeyboard(updated),
      }),
    );
  }
  await db.updatePostMeta(env, post.id, updated.meta!);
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

/** Toggles the spoiler on a published photo / video / GIF / album. */
export async function togglePostSpoiler(env: Env, api: Api, post: PostRow): Promise<PostRow> {
  const meta = parseMeta(post.meta);
  if (!canSpoiler(post.kind, meta)) throw new UserError(T.spoilerNotSupported);

  const spoiler = !meta.spoiler;
  const nextMeta = { ...meta, spoiler };
  const nextPost: PostRow = { ...post, meta: serializeMeta(nextMeta) };
  const ids = db.parseIds(post.message_ids);
  const entities = meta.entities && meta.entities.length > 0 ? meta.entities : undefined;

  if (post.kind === "album") {
    const media = meta.media ?? [];
    for (let i = 0; i < ids.length; i++) {
      const item = media[i];
      if (!item?.fileId) continue;
      const caption = i === 0 ? post.caption : null;
      await ignoreNotModified(
        editMessageSpoiler(api, post.chat_id, ids[i], { type: item.type, fileId: item.fileId }, spoiler, caption, i === 0 ? entities : undefined),
      );
    }
  } else {
    const item = meta.media?.[0];
    if (!item?.fileId || !ids[0]) throw new UserError(T.spoilerNotSupported);
    await ignoreNotModified(
      editMessageSpoiler(api, post.chat_id, ids[0], { type: item.type, fileId: item.fileId }, spoiler, post.caption, entities, postKeyboard(nextPost)),
    );
  }

  await db.updatePostMeta(env, post.id, serializeMeta(nextMeta));
  return nextPost;
}

/** Toggles whether the caption is shown above the media on a published post. */
export async function togglePostCaptionAbove(env: Env, api: Api, post: PostRow): Promise<PostRow> {
  const meta = parseMeta(post.meta);
  if (!canCaptionAbove(post.kind, meta)) throw new UserError(T.captionNotSupported);
  const above = !meta.captionAbove;
  const nextMeta = { ...meta, captionAbove: above };
  const nextPost: PostRow = { ...post, meta: serializeMeta(nextMeta) };
  const ids = db.parseIds(post.message_ids);
  const entities = meta.entities && meta.entities.length > 0 ? meta.entities : undefined;

  if (post.kind === "album") {
    if (ids[0]) {
      await ignoreNotModified(
        api.editMessageCaption(post.chat_id, ids[0], {
          caption: post.caption ?? undefined,
          ...(entities ? { caption_entities: entities } : {}),
          show_caption_above_media: above,
        }),
      );
    }
  } else {
    if (ids[0]) {
      await ignoreNotModified(
        api.editMessageCaption(post.chat_id, ids[0], {
          caption: post.caption ?? undefined,
          ...(entities ? { caption_entities: entities } : {}),
          show_caption_above_media: above,
          reply_markup: postKeyboard(nextPost),
        }),
      );
    }
  }
  await db.updatePostMeta(env, post.id, serializeMeta(nextMeta));
  return nextPost;
}

/** Toggles link preview options for a published text post. */
export async function togglePostLinkPreview(
  env: Env,
  api: Api,
  post: PostRow,
  mode: "toggle" | "size" | "above",
): Promise<PostRow> {
  if (post.kind !== "text") throw new UserError(T.captionNotSupported);
  const msgId = db.parseIds(post.message_ids)[0];
  if (!msgId) throw new UserError(T.postNotFound);
  const meta = parseMeta(post.meta);
  const lp = meta.linkPreview ?? {};
  const nextLp = { ...lp };
  if (mode === "toggle") nextLp.disabled = !Boolean(lp.disabled);
  else if (!nextLp.disabled) {
    if (mode === "size") nextLp.size = nextLp.size === "small" ? "large" : "small";
    if (mode === "above") nextLp.above = !Boolean(nextLp.above);
  }
  const nextMeta = { ...meta, linkPreview: nextLp };
  const updated: PostRow = { ...post, meta: serializeMeta(nextMeta) };
  const lpo = buildLinkPreviewOptions(nextMeta, post.caption);
  const entities = meta.entities && meta.entities.length > 0 ? meta.entities : undefined;
  await ignoreNotModified(
    api.editMessageText(post.chat_id, msgId, post.caption ?? "", {
      ...(entities ? { entities } : {}),
      ...(lpo ? { link_preview_options: lpo } : {}),
      reply_markup: postKeyboard(updated),
    }),
  );
  await db.updatePostMeta(env, post.id, updated.meta!);
  return updated;
}

/** Deletes a published post from the channel. */
export async function deletePost(env: Env, api: Api, post: PostRow): Promise<void> {
  const ids = db.parseIds(post.message_ids);
  if (ids.length === 0) throw new UserError(T.postNotFound);
  if (ids.length === 1) await api.deleteMessage(post.chat_id, ids[0]);
  else await api.deleteMessages(post.chat_id, ids);
  await db.deletePost(env, post.id);
}
