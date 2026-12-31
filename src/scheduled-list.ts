import type { Api } from "grammy";
import type { Env } from "./types";
import * as db from "./db";
import * as T from "./texts";
import { getTimezone, scheduledListKeyboard, scheduledListText } from "./ui";

/** Sends the list of pending scheduled posts, or re-renders it in place. */
export async function renderScheduledList(
  env: Env,
  api: Api,
  ownerId: number,
  chatId: number,
  editMessageId?: number,
): Promise<void> {
  const rows = await db.listPendingScheduled(env, ownerId);
  if (rows.length === 0) {
    if (editMessageId) {
      await api
        .editMessageText(chatId, editMessageId, T.noScheduled, { reply_markup: { inline_keyboard: [] } })
        .catch(() => {});
    } else {
      await api.sendMessage(chatId, T.noScheduled);
    }
    return;
  }
  const tz = await getTimezone(env);
  const text = scheduledListText(rows, tz);
  const kb = scheduledListKeyboard(rows, tz);
  if (editMessageId) {
    await api.editMessageText(chatId, editMessageId, text, { reply_markup: kb });
  } else {
    await api.sendMessage(chatId, text, { reply_markup: kb });
  }
}
