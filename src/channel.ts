import type { Api } from "grammy";
import type { InlineKeyboardMarkup, InputMedia, InputMediaPhoto, InputMediaVideo } from "grammy/types";
import type { Env } from "./types";
import { getChannelId } from "./config";
import { buildLinkPreviewOptions } from "./meta";
import { canHaveLink } from "./ui";
import { canCaptionAbove, canSpoiler, type PostMeta } from "./meta";

export interface OutgoingSource {
  kind: string;
  /** Chat that holds the source messages (the owner chat with the preview copy). */
  chatId: number;
  messageIds: number[];
  linkText: string | null;
  linkUrl: string | null;
  silent: boolean;
  caption: string | null;
  meta: PostMeta;
}

/**
 * Publishes a preview copy to the channel with copyMessage / copyMessages.
 * Telegram copies the media on its side: nothing is uploaded again and the
 * caption and formatting stay exactly as in the preview.
 *
 * Photos, videos and GIFs with a spoiler need sendPhoto / sendVideo /
 * sendAnimation / sendMediaGroup because copyMessage has no has_spoiler field.
 */
export async function sendToChannel(api: Api, env: Env, src: OutgoingSource): Promise<number[]> {
  const channel = getChannelId(env);
  if (!channel) throw new Error("CHANNEL_ID تنظیم نشده است.");
  if (src.messageIds.length === 0) throw new Error("پیام مبدأ پیدا نشد.");

  const disable_notification = src.silent || undefined;
  const entities = src.meta.entities && src.meta.entities.length > 0 ? src.meta.entities : undefined;

  const spoiler = Boolean(src.meta.spoiler && canSpoiler(src.kind, src.meta));
  const above = Boolean(src.meta.captionAbove && canCaptionAbove(src.kind, src.meta));

  if ((spoiler || above) && (src.kind === "album" || (src.meta.media?.[0]?.fileId))) {
    if (src.kind === "album") {
      const media = src.meta.media ?? [];
      const input: Array<InputMediaPhoto | InputMediaVideo> = media.map((item, i) => {
        const entry: InputMediaPhoto | InputMediaVideo = {
          type: item.type === "video" ? "video" : "photo",
          media: item.fileId!,
          ...(spoiler ? { has_spoiler: true } : {}),
        };
        if (i === 0 && src.caption) {
          entry.caption = src.caption;
          if (entities) entry.caption_entities = entities;
          if (above) entry.show_caption_above_media = true;
        }
        return entry;
      });
      const sent = await api.sendMediaGroup(channel, input, { disable_notification, protect_content: src.meta.protect ? true : undefined });
      return sent.map((m) => m.message_id);
    }
    const fileId = src.meta.media?.[0]?.fileId;
    if (fileId) {
      const opts: Record<string, unknown> = {
        ...(src.caption ? { caption: src.caption, caption_entities: entities } : {}),
        ...(spoiler ? { has_spoiler: true } : {}),
        ...(above ? { show_caption_above_media: true } : {}),
        disable_notification,
        protect_content: src.meta.protect ? true : undefined,
      };
      let sent;
      if (src.kind === "photo") sent = await api.sendPhoto(channel, fileId, opts as never);
      else if (src.kind === "video") sent = await api.sendVideo(channel, fileId, opts as never);
      else sent = await api.sendAnimation(channel, fileId, opts as never);
      return [sent.message_id];
    }
  }

  if (src.kind === "text") {
    const lpo = buildLinkPreviewOptions(src.meta, src.caption);
    let reply_markup: InlineKeyboardMarkup | undefined;
    if (src.linkText && src.linkUrl && canHaveLink(src.kind)) {
      reply_markup = { inline_keyboard: [[{ text: src.linkText, url: src.linkUrl }]] };
    }
    const sent = await api.sendMessage(channel, src.caption ?? "", {
      ...(src.meta.entities && src.meta.entities.length > 0 ? { entities: src.meta.entities } : {}),
      ...(lpo ? { link_preview_options: lpo } : {}),
      disable_notification,
      protect_content: src.meta.protect ? true : undefined,
      reply_markup,
    });
    return [sent.message_id];
  }

  if (src.kind === "album") {
    const sent = await api.copyMessages(channel, src.chatId, src.messageIds, {
      disable_notification,
      protect_content: src.meta.protect ? true : undefined,
    });
    return sent.map((m) => m.message_id);
  }

  let reply_markup: InlineKeyboardMarkup | undefined;
  if (src.linkText && src.linkUrl && canHaveLink(src.kind)) {
    reply_markup = { inline_keyboard: [[{ text: src.linkText, url: src.linkUrl }]] };
  }
  const sent = await api.copyMessage(channel, src.chatId, src.messageIds[0], {
    disable_notification,
    protect_content: src.meta.protect ? true : undefined,
    reply_markup,
  });
  return [sent.message_id];
}

/** Edits the media of one preview / published message (used for the spoiler toggle). */
export async function editMessageSpoiler(
  api: Api,
  chatId: number | string,
  messageId: number,
  item: { type: string; fileId: string },
  spoiler: boolean,
  caption: string | null,
  entities: Array<import("grammy/types").MessageEntity> | undefined,
  replyMarkup?: InlineKeyboardMarkup,
): Promise<void> {
  const media: InputMedia = {
    type: item.type as "photo" | "video" | "animation",
    media: item.fileId,
    has_spoiler: spoiler,
    ...(caption ? { caption, ...(entities && entities.length > 0 ? { caption_entities: entities } : {}) } : {}),
  };
  await api.editMessageMedia(chatId, messageId, media, { reply_markup: replyMarkup });
}
