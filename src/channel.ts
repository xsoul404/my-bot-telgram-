import type { Api } from "grammy";
import type { InlineKeyboardMarkup } from "grammy/types";
import type { Env } from "./types";
import { getChannelId } from "./config";
import { canHaveLink } from "./ui";

export interface OutgoingSource {
  kind: string;
  /** Chat that holds the source messages (the owner chat with the preview copy). */
  chatId: number;
  messageIds: number[];
  linkText: string | null;
  linkUrl: string | null;
  silent: boolean;
}

/**
 * Publishes a preview copy to the channel with copyMessage / copyMessages.
 * Telegram copies the media on its side: nothing is uploaded again and the
 * caption and formatting stay exactly as in the preview.
 */
export async function sendToChannel(api: Api, env: Env, src: OutgoingSource): Promise<number[]> {
  const channel = getChannelId(env);
  if (!channel) throw new Error("CHANNEL_ID تنظیم نشده است.");
  if (src.messageIds.length === 0) throw new Error("پیام مبدأ پیدا نشد.");

  const disable_notification = src.silent || undefined;

  if (src.kind === "album") {
    const sent = await api.copyMessages(channel, src.chatId, src.messageIds, { disable_notification });
    return sent.map((m) => m.message_id);
  }

  let reply_markup: InlineKeyboardMarkup | undefined;
  if (src.linkText && src.linkUrl && canHaveLink(src.kind)) {
    reply_markup = { inline_keyboard: [[{ text: src.linkText, url: src.linkUrl }]] };
  }
  const sent = await api.copyMessage(channel, src.chatId, src.messageIds[0], {
    disable_notification,
    reply_markup,
  });
  return [sent.message_id];
}
