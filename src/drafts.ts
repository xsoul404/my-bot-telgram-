import type { Api } from "grammy";
import type { Message } from "grammy/types";
import type { Env } from "./types";
import type { DraftRow, PostRow, ScheduledRow } from "./db";
import * as db from "./db";
import * as T from "./texts";
import { UserError, friendlyError, ignoreNotModified } from "./errors";
import { isClearCommand, parseLinkInput, parseWordLinkInput } from "./links";
import { canEditCaption, canHaveLink, draftKeyboard } from "./ui";
import { editMessageSpoiler, sendToChannel } from "./channel";
import { getChannelId, nowSec } from "./config";
import {
  buildLinkPreviewOptions,
  canCaptionAbove,
  canSpoiler,
  linkWordInText,
  mediaFromMessage,
  mediaFromMessages,
  parseMeta,
  serializeMeta,
  type PostMeta,
} from "./meta";

export function newDraftId(): string {
  const bytes = new Uint8Array(7);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => (b % 36).toString(36)).join("");
}

/** Content type of an owner message. "album" when it belongs to a media group. */
export function detectKind(msg: Message): string {
  if (msg.media_group_id) return "album";
  if (msg.text !== undefined) return "text";
  if (msg.photo) return "photo";
  if (msg.video) return "video";
  if (msg.animation) return "animation";
  if (msg.document) return "document";
  if (msg.audio) return "audio";
  if (msg.voice) return "voice";
  if (msg.video_note) return "video_note";
  if (msg.sticker) return "sticker";
  if (msg.poll) return "poll";
  if (msg.location || msg.venue) return "location";
  if (msg.contact) return "contact";
  if (msg.dice) return "dice";
  if (msg.paid_media) return "paid_media";
  return "other";
}

/**
 * Copies the owner message back into the owner chat with preview buttons and
 * removes the original. The copy is the preview AND the source for copyMessage,
 * so what the owner sees is exactly what gets published.
 */
export async function createPreviewFromMessage(env: Env, api: Api, ownerId: number, msg: Message): Promise<void> {
  const chatId = msg.chat.id;
  const kind = detectKind(msg);
  const caption = msg.caption ?? msg.text ?? null;
  const id = newDraftId();
  const mediaItem = mediaFromMessage(msg);
  const meta: PostMeta = {
    entities: msg.caption_entities ?? msg.entities ?? [],
    media: mediaItem ? [mediaItem] : [],
  };
  const kb = draftKeyboard({ id, kind, link_url: null, link_text: null, silent: 0, caption, meta: serializeMeta(meta) });

  let sent;
  try {
    sent = await api.copyMessage(chatId, chatId, msg.message_id, { reply_markup: kb });
  } catch (err) {
    await api.sendMessage(chatId, T.copyFailed(friendlyError(err))).catch(() => {});
    return;
  }

  await db.insertDraft(env, {
    id,
    owner_id: ownerId,
    source_chat_id: chatId,
    source_message_ids: JSON.stringify([sent.message_id]),
    kind,
    caption,
    link_text: null,
    link_url: null,
    silent: 0,
    meta: serializeMeta(meta),
    panel_message_id: null,
    prompt_message_id: null,
    state: "preview",
    created_at: nowSec(),
  });

  // The preview copy replaces the original message.
  await api.deleteMessage(chatId, msg.message_id).catch(() => {});
}

/** Shows an album preview (copyMessages) plus a control panel message with buttons. */
export async function createPreviewFromAlbum(
  env: Env,
  api: Api,
  ownerId: number,
  chatId: number,
  messages: Message[],
): Promise<void> {
  if (messages.length === 0) return;
  const ids = messages.map((m) => m.message_id);
  const caption = messages[0].caption ?? null;
  const id = newDraftId();
  const meta: PostMeta = {
    entities: messages[0].caption_entities ?? [],
    media: mediaFromMessages(messages),
  };

  let copiedIds: number[];
  try {
    const copied = await api.copyMessages(chatId, chatId, ids);
    copiedIds = copied.map((m) => m.message_id);
  } catch (err) {
    await api.sendMessage(chatId, T.copyFailed(friendlyError(err))).catch(() => {});
    return;
  }

  const kb = draftKeyboard({
    id,
    kind: "album",
    link_url: null,
    link_text: null,
    silent: 0,
    caption,
    meta: serializeMeta(meta),
  });
  let panel;
  try {
    panel = await api.sendMessage(chatId, T.albumPreviewPanel(messages.length), { reply_markup: kb });
  } catch (err) {
    for (const mid of copiedIds) await api.deleteMessage(chatId, mid).catch(() => {});
    return;
  }

  await db.insertDraft(env, {
    id,
    owner_id: ownerId,
    source_chat_id: chatId,
    source_message_ids: JSON.stringify(copiedIds),
    kind: "album",
    caption,
    link_text: null,
    link_url: null,
    silent: 0,
    meta: serializeMeta(meta),
    panel_message_id: panel.message_id,
    prompt_message_id: null,
    state: "preview",
    created_at: nowSec(),
  });

  // The preview album replaces the original album.
  for (const mid of ids) await api.deleteMessage(chatId, mid).catch(() => {});
}

/** Removes the preview content and the control messages from the owner chat. */
export async function deleteDraftPreview(api: Api, draft: DraftRow): Promise<void> {
  for (const mid of db.parseIds(draft.source_message_ids)) {
    await api.deleteMessage(draft.source_chat_id, mid).catch(() => {});
  }
  if (draft.panel_message_id) await api.deleteMessage(draft.source_chat_id, draft.panel_message_id).catch(() => {});
  if (draft.prompt_message_id && !db.parseIds(draft.source_message_ids).includes(draft.prompt_message_id)) {
    await api.deleteMessage(draft.source_chat_id, draft.prompt_message_id).catch(() => {});
  }
}

/** Re-renders the preview buttons (single: on the content copy, album: on the panel). */
export async function refreshDraftKeyboard(api: Api, draft: DraftRow): Promise<void> {
  const target = draft.kind === "album" ? draft.panel_message_id : db.parseIds(draft.source_message_ids)[0];
  if (!target) return;
  await ignoreNotModified(
    api.editMessageReplyMarkup(draft.source_chat_id, target, { reply_markup: draftKeyboard(draft) }),
  );
}

/** Edits the caption (or text) of the preview copy in the owner chat. */
export async function applyDraftCaption(
  env: Env,
  api: Api,
  draft: DraftRow,
  raw: string,
  entities: import("grammy/types").MessageEntity[] = [],
): Promise<void> {
  if (!canEditCaption(draft.kind)) throw new UserError(T.captionNotSupported);
  const first = db.parseIds(draft.source_message_ids)[0];
  if (!first) throw new UserError(T.previewExpired);

  let caption: string;
  if (isClearCommand(raw)) {
    if (draft.kind === "text") throw new UserError(T.emptyTextError);
    caption = "";
  } else {
    caption = raw;
  }
  const captionEntities = caption && entities.length > 0 ? entities : undefined;

  if (draft.kind === "text") {
    const lpo = buildLinkPreviewOptions(parseMeta(draft.meta), caption);
    await ignoreNotModified(
      api.editMessageText(draft.source_chat_id, first, caption, {
        ...(captionEntities ? { entities: captionEntities } : {}),
        ...(lpo ? { link_preview_options: lpo } : {}),
        reply_markup: draftKeyboard(draft),
      }),
    );
  } else if (draft.kind === "album") {
    await ignoreNotModified(
      api.editMessageCaption(draft.source_chat_id, first, {
        caption,
        ...(captionEntities ? { caption_entities: captionEntities } : {}),
      }),
    );
  } else {
    await ignoreNotModified(
      api.editMessageCaption(draft.source_chat_id, first, {
        caption,
        ...(captionEntities ? { caption_entities: captionEntities } : {}),
        reply_markup: draftKeyboard(draft),
      }),
    );
  }

  await db.setDraftCaption(env, draft.id, caption);
  const meta = parseMeta(draft.meta);
  await db.setDraftMeta(env, draft.id, serializeMeta({ ...meta, entities: caption ? entities : [] }));
}

/** Toggles the spoiler on the preview media and saves the choice for publishing. */
export async function toggleDraftSpoiler(env: Env, api: Api, draft: DraftRow): Promise<void> {
  const meta = parseMeta(draft.meta);
  if (!canSpoiler(draft.kind, meta)) throw new UserError(T.spoilerNotSupported);

  const spoiler = !meta.spoiler;
  const nextMeta: PostMeta = { ...meta, spoiler };
  const metaJson = serializeMeta(nextMeta);
  const ids = db.parseIds(draft.source_message_ids);
  const entities = meta.entities && meta.entities.length > 0 ? meta.entities : undefined;

  if (draft.kind === "album") {
    const media = meta.media ?? [];
    for (let i = 0; i < ids.length; i++) {
      const item = media[i];
      if (!item?.fileId) continue;
      const caption = i === 0 ? draft.caption : null;
      await ignoreNotModified(
        editMessageSpoiler(api, draft.source_chat_id, ids[i], { type: item.type, fileId: item.fileId }, spoiler, caption, i === 0 ? entities : undefined),
      );
    }
    await refreshDraftKeyboard(api, { ...draft, meta: metaJson });
  } else {
    const item = meta.media?.[0];
    if (!item?.fileId || !ids[0]) throw new UserError(T.spoilerNotSupported);
    await ignoreNotModified(
      editMessageSpoiler(
        api,
        draft.source_chat_id,
        ids[0],
        { type: item.type, fileId: item.fileId },
        spoiler,
        draft.caption,
        entities,
        draftKeyboard({ ...draft, meta: metaJson }),
      ),
    );
  }

  await db.setDraftMeta(env, draft.id, metaJson);
}

/** Sets or removes the link button of the draft preview. */
export async function applyDraftLink(env: Env, api: Api, draft: DraftRow, raw: string): Promise<void> {
  if (!canHaveLink(draft.kind)) throw new UserError(T.linkNotSupported);

  let linkText: string | null = null;
  let linkUrl: string | null = null;
  if (!isClearCommand(raw)) {
    const parsed = parseLinkInput(raw);
    if (!parsed) throw new UserError(T.linkFormatError);
    linkText = parsed.text;
    linkUrl = parsed.url;
  }

  // Update the buttons first: if Telegram rejects the URL, the draft stays unchanged.
  await refreshDraftKeyboard(api, { ...draft, link_text: linkText, link_url: linkUrl });
  await db.setDraftLink(env, draft.id, linkText, linkUrl);
}

/**
 * Turns one word of the caption / text into a clickable link while keeping
 * every other formatting entity. Input: "word | url".
 */
export async function applyDraftWordLink(env: Env, api: Api, draft: DraftRow, raw: string): Promise<void> {
  if (!canEditCaption(draft.kind)) throw new UserError(T.captionNotSupported);
  const first = db.parseIds(draft.source_message_ids)[0];
  if (!first) throw new UserError(T.previewExpired);
  if (!draft.caption) throw new UserError(T.emptyTextError);

  const meta = parseMeta(draft.meta);
  const current = meta.entities ?? [];

  if (isClearCommand(raw)) {
    const stripped = current.filter((e) => e.type !== "text_link");
    await editDraftCaptionText(api, draft, first, draft.caption, stripped);
    await db.setDraftMeta(env, draft.id, serializeMeta({ ...meta, entities: stripped }));
    return;
  }

  const parsed = parseWordLinkInput(raw);
  if (!parsed) throw new UserError(T.wordLinkFormatError);
  const entities = linkWordInText(draft.caption, current, parsed.word, parsed.url);
  await editDraftCaptionText(api, draft, first, draft.caption, entities);
  await db.setDraftMeta(env, draft.id, serializeMeta({ ...meta, entities }));
}

async function editDraftCaptionText(
  api: Api,
  draft: DraftRow,
  messageId: number,
  text: string,
  entities: import("grammy/types").MessageEntity[],
): Promise<void> {
  const captionEntities = entities.length > 0 ? entities : undefined;
  if (draft.kind === "text") {
    const lpo = buildLinkPreviewOptions(parseMeta(draft.meta), text);
    await ignoreNotModified(
      api.editMessageText(draft.source_chat_id, messageId, text, {
        ...(captionEntities ? { entities: captionEntities } : {}),
        ...(lpo ? { link_preview_options: lpo } : {}),
        reply_markup: draftKeyboard(draft),
      }),
    );
  } else if (draft.kind === "album") {
    await ignoreNotModified(
      api.editMessageCaption(draft.source_chat_id, messageId, {
        caption: text,
        ...(captionEntities ? { caption_entities: captionEntities } : {}),
      }),
    );
  } else {
    await ignoreNotModified(
      api.editMessageCaption(draft.source_chat_id, messageId, {
        caption: text,
        ...(captionEntities ? { caption_entities: captionEntities } : {}),
        reply_markup: draftKeyboard(draft),
      }),
    );
  }
}

/** Toggles whether the caption is shown above the media in the preview. */
export async function toggleDraftCaptionAbove(env: Env, api: Api, draft: DraftRow): Promise<void> {
  const meta = parseMeta(draft.meta);
  if (!canCaptionAbove(draft.kind, meta)) throw new UserError(T.captionNotSupported);
  const above = !meta.captionAbove;
  const nextMeta: PostMeta = { ...meta, captionAbove: above };
  const metaJson = serializeMeta(nextMeta);
  const ids = db.parseIds(draft.source_message_ids);
  const entities = meta.entities && meta.entities.length > 0 ? meta.entities : undefined;

  if (draft.kind === "album") {
    if (ids[0]) {
      await ignoreNotModified(
        api.editMessageCaption(draft.source_chat_id, ids[0], {
          caption: draft.caption ?? undefined,
          ...(entities ? { caption_entities: entities } : {}),
          show_caption_above_media: above,
        }),
      );
    }
  } else {
    if (ids[0]) {
      await ignoreNotModified(
        api.editMessageCaption(draft.source_chat_id, ids[0], {
          caption: draft.caption ?? undefined,
          ...(entities ? { caption_entities: entities } : {}),
          show_caption_above_media: above,
          reply_markup: draftKeyboard({ ...draft, meta: metaJson }),
        }),
      );
    }
  }
  await db.setDraftMeta(env, draft.id, metaJson);
}

/** Toggles link preview options for a text draft. */
export async function toggleDraftLinkPreview(
  env: Env,
  api: Api,
  draft: DraftRow,
  mode: "toggle" | "size" | "above",
): Promise<void> {
  if (draft.kind !== "text") throw new UserError(T.captionNotSupported);
  const meta = parseMeta(draft.meta);
  const lp = meta.linkPreview ?? {};
  const nextLp = { ...lp };
  if (mode === "toggle") nextLp.disabled = !Boolean(lp.disabled);
  else if (!nextLp.disabled) {
    if (mode === "size") nextLp.size = nextLp.size === "small" ? "large" : "small";
    if (mode === "above") nextLp.above = !Boolean(nextLp.above);
  }
  const nextMeta: PostMeta = { ...meta, linkPreview: nextLp };
  const metaJson = serializeMeta(nextMeta);
  const first = db.parseIds(draft.source_message_ids)[0];
  if (!first) throw new UserError(T.previewExpired);
  const lpo = buildLinkPreviewOptions(nextMeta, draft.caption);
  const entities = meta.entities && meta.entities.length > 0 ? meta.entities : undefined;
  await ignoreNotModified(
    api.editMessageText(draft.source_chat_id, first, draft.caption ?? "", {
      ...(entities ? { entities } : {}),
      ...(lpo ? { link_preview_options: lpo } : {}),
      reply_markup: draftKeyboard({ ...draft, meta: metaJson }),
    }),
  );
  await db.setDraftMeta(env, draft.id, metaJson);
}

/** Publishes the draft now and returns the saved post record. */
export async function publishDraft(env: Env, api: Api, draft: DraftRow): Promise<PostRow> {
  const messageIds = await sendToChannel(api, env, {
    kind: draft.kind,
    chatId: draft.source_chat_id,
    messageIds: db.parseIds(draft.source_message_ids),
    linkText: draft.link_text,
    linkUrl: draft.link_url,
    silent: draft.silent === 1,
    caption: draft.caption,
    meta: parseMeta(draft.meta),
  });

  const postId = await db.insertPost(env, {
    owner_id: draft.owner_id,
    chat_id: getChannelId(env),
    message_ids: JSON.stringify(messageIds),
    kind: draft.kind,
    caption: draft.caption,
    link_text: draft.link_text,
    link_url: draft.link_url,
    silent: draft.silent,
    meta: draft.meta,
    created_at: nowSec(),
  });

  const meta = parseMeta(draft.meta);
  if (meta.pin && messageIds.length > 0) {
    try {
      await api.pinChatMessage(getChannelId(env), messageIds[0], { disable_notification: true });
    } catch (err) {
      await api.sendMessage(draft.owner_id, "❌ سنجاق پست ناموفق بود: " + friendlyError(err)).catch(() => {});
    }
  }

  await deleteDraftPreview(api, draft);
  await db.deleteDraft(env, draft.id);

  const post = await db.getPost(env, postId);
  if (!post) throw new Error("post not found after insert");
  return post;
}

/**
 * Stores the draft as a scheduled post. The preview copy stays in the owner
 * chat as the copyMessage source; only the buttons / panel are removed.
 */
export async function scheduleDraft(env: Env, api: Api, draft: DraftRow, scheduledAt: number): Promise<ScheduledRow> {
  const id = await db.insertScheduled(env, {
    owner_id: draft.owner_id,
    chat_id: getChannelId(env),
    source_chat_id: draft.source_chat_id,
    source_message_ids: draft.source_message_ids,
    kind: draft.kind,
    caption: draft.caption,
    link_text: draft.link_text,
    link_url: draft.link_url,
    silent: draft.silent,
    meta: draft.meta,
    scheduled_at: scheduledAt,
  });

  if (draft.kind === "album") {
    if (draft.panel_message_id) await api.deleteMessage(draft.source_chat_id, draft.panel_message_id).catch(() => {});
  } else {
    const first = db.parseIds(draft.source_message_ids)[0];
    if (first) {
      await ignoreNotModified(
        api.editMessageReplyMarkup(draft.source_chat_id, first, { reply_markup: { inline_keyboard: [] } }),
      );
    }
  }
  if (draft.prompt_message_id) {
    await api.deleteMessage(draft.source_chat_id, draft.prompt_message_id).catch(() => {});
  }

  await db.deleteDraft(env, draft.id);
  const row = await db.getScheduled(env, id);
  if (!row) throw new Error("scheduled post not found after insert");
  return row;
}
