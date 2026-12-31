import { Bot, type Context } from "grammy";
import type { Env } from "./types";
import type { DraftRow, PendingEditRow } from "./db";
import * as db from "./db";
import * as T from "./texts";
import { getChannelId, getOwnerId, nowSec } from "./config";
import { UserError, friendlyError } from "./errors";
import { formatLocal, isValidTimeZone, parseZonedDateTime } from "./time";
import { getTimezone, scheduledCancelKeyboard } from "./ui";
import {
  applyDraftCaption,
  applyDraftLink,
  applyDraftWordLink,
  createPreviewFromMessage,
  detectKind,
  scheduleDraft,
} from "./drafts";
import { applyPostCaption, applyPostLink, applyPostWordLink } from "./posts";
import { collectAlbumMessage } from "./albums";
import { handleCallback } from "./callbacks";
import { renderScheduledList } from "./scheduled-list";

export const BOT_COMMANDS = [
  { command: "start", description: "شروع و راهنما" },
  { command: "scheduled", description: "لیست و لغو پستهای زمانبندیشده" },
  { command: "timezone", description: "نمایش یا تغییر منطقه زمانی" },
  { command: "cancel", description: "انصراف از عملیات فعلی" },
  { command: "id", description: "نمایش شناسه تلگرام من" },
];

export function registerHandlers(bot: Bot, env: Env, execCtx?: ExecutionContext): void {
  bot.catch((err) => {
    console.error("bot error", err.error);
  });

  bot.on("callback_query:data", async (ctx) => {
    await handleCallback(ctx, env);
  });

  bot.on("message", async (ctx) => {
    const msg = ctx.message;
    const from = msg.from;
    const owner = getOwnerId(env);

    // Only the owner may use the bot, and only in the private chat.
    if (!from || from.is_bot || from.id !== owner) {
      if (msg.chat.type === "private" && from && !from.is_bot) {
        await ctx.reply(T.notOwner).catch(() => {});
      }
      return;
    }
    if (msg.chat.type !== "private") return;

    const text = msg.text;
    if (text && text.startsWith("/")) {
      await handleCommand(ctx, env, text);
      return;
    }

    // Input for a pending edit of a published post.
    const pending = await db.getPendingEdit(env, owner);
    if (pending) {
      if (text === undefined) {
        await ctx.reply(T.sendTextOnly).catch(() => {});
        return;
      }
      await handlePendingEditInput(ctx, env, pending, text, msg.entities ?? []);
      return;
    }

    // Input for a draft that waits for caption / link / time.
    const awaiting = await db.getAwaitingDraft(env, owner);
    if (awaiting) {
      if (text === undefined) {
        await ctx.reply(T.sendTextOnly).catch(() => {});
        return;
      }
      await handleDraftInput(ctx, env, awaiting, text, msg.entities ?? []);
      return;
    }

    // Album items arrive as separate updates with the same media_group_id.
    if (msg.media_group_id) {
      await collectAlbumMessage(env, execCtx, owner, msg);
      return;
    }

    const kind = detectKind(msg);
    if (kind === "other") {
      await ctx.reply(T.unsupportedContent).catch(() => {});
      return;
    }

    await createPreviewFromMessage(env, ctx.api, owner, msg);
  });
}

async function handleCommand(ctx: Context, env: Env, text: string): Promise<void> {
  const trimmed = text.trim();
  const first = trimmed.split(/\s+/)[0] ?? "";
  const cmd = first.replace(/^\//, "").split("@")[0].toLowerCase();
  const arg = trimmed.slice(first.length).trim();
  const owner = getOwnerId(env);
  const chatId = ctx.chat?.id;

  switch (cmd) {
    case "start":
    case "help":
      await ctx.reply(T.help(Boolean(getChannelId(env))), { link_preview_options: { is_disabled: true } });
      return;
    case "id":
      await ctx.reply(T.idInfo(ctx.from?.id ?? 0, chatId ?? 0));
      return;
    case "cancel":
      await handleCancel(ctx, env, owner);
      return;
    case "scheduled":
    case "list":
      if (chatId) await renderScheduledList(env, ctx.api, owner, chatId);
      return;
    case "timezone":
      await handleTimezone(ctx, env, arg);
      return;
    default:
      await ctx.reply(T.unknownCommand);
  }
}

async function handleTimezone(ctx: Context, env: Env, arg: string): Promise<void> {
  if (!arg) {
    const tz = await getTimezone(env);
    await ctx.reply(T.timezoneInfo(tz, formatLocal(nowSec(), tz)));
    return;
  }
  const tz = arg.split(/\s+/)[0];
  if (!isValidTimeZone(tz)) {
    await ctx.reply(T.invalidTimezone);
    return;
  }
  await db.setSetting(env, "timezone", tz);
  await ctx.reply(T.timezoneSet(tz, formatLocal(nowSec(), tz)));
}

async function handleCancel(ctx: Context, env: Env, owner: number): Promise<void> {
  const chatId = ctx.chat?.id;
  const pending = await db.getPendingEdit(env, owner);
  if (pending) {
    await db.deletePendingEdit(env, owner);
    if (pending.prompt_message_id && chatId) {
      await ctx.api.deleteMessage(chatId, pending.prompt_message_id).catch(() => {});
    }
    await ctx.reply(T.cancelled);
    return;
  }
  const awaiting = await db.getAwaitingDraft(env, owner);
  if (awaiting) {
    await db.setDraftState(env, awaiting.id, owner, "preview", null);
    if (awaiting.prompt_message_id) {
      await ctx.api.deleteMessage(awaiting.source_chat_id, awaiting.prompt_message_id).catch(() => {});
    }
    await ctx.reply(T.inputCancelled);
    return;
  }
  await ctx.reply(T.nothingToCancel);
}

async function handleDraftInput(
  ctx: Context,
  env: Env,
  draft: DraftRow,
  text: string,
  entities: import("grammy/types").MessageEntity[],
): Promise<void> {
  const chatId = ctx.chat!.id;
  const inputId = ctx.message?.message_id;

  try {
    if (draft.state === "await_caption") {
      await applyDraftCaption(env, ctx.api, draft, text, entities);
    } else if (draft.state === "await_word") {
      await applyDraftWordLink(env, ctx.api, draft, text);
    } else if (draft.state === "await_link") {
      await applyDraftLink(env, ctx.api, draft, text);
    } else if (draft.state === "await_time") {
      await handleDraftTime(ctx, env, draft, text);
    } else {
      return;
    }
    if (draft.state !== "await_time") {
      await db.setDraftState(env, draft.id, draft.owner_id, "preview", null);
    }
  } catch (err) {
    if (err instanceof UserError) {
      await ctx.reply(err.message).catch(() => {});
    } else {
      console.error("draft input failed", err);
      await ctx.reply("❌ " + friendlyError(err)).catch(() => {});
    }
    return;
  }

  // Keep the chat clean: drop the prompt and the typed input.
  if (draft.prompt_message_id) await ctx.api.deleteMessage(chatId, draft.prompt_message_id).catch(() => {});
  if (inputId) await ctx.api.deleteMessage(chatId, inputId).catch(() => {});
}

async function handleDraftTime(ctx: Context, env: Env, draft: DraftRow, text: string): Promise<void> {
  const tz = await getTimezone(env);
  const date = parseZonedDateTime(text, tz);
  if (!date) throw new UserError(T.timeFormatError(tz));
  const ts = Math.floor(date.getTime() / 1000);
  if (ts <= nowSec()) throw new UserError(T.timePastError(tz));

  const row = await scheduleDraft(env, ctx.api, draft, ts);
  await ctx.api.sendMessage(ctx.chat!.id, T.scheduledOk(formatLocal(ts, tz), tz), {
    reply_markup: scheduledCancelKeyboard(row.id),
  });
}

async function handlePendingEditInput(
  ctx: Context,
  env: Env,
  pending: PendingEditRow,
  text: string,
  entities: import("grammy/types").MessageEntity[],
): Promise<void> {
  const chatId = ctx.chat!.id;
  const inputId = ctx.message?.message_id;
  const post = await db.getPost(env, pending.post_id);
  if (!post) {
    await db.deletePendingEdit(env, pending.owner_id);
    await ctx.reply(T.postNotFound).catch(() => {});
    return;
  }

  try {
    if (pending.action === "post_caption") await applyPostCaption(env, ctx.api, post, text, entities);
    else if (pending.action === "post_wordlink") await applyPostWordLink(env, ctx.api, post, text);
    else if (pending.action === "post_link") await applyPostLink(env, ctx.api, post, text);
  } catch (err) {
    if (err instanceof UserError) {
      await ctx.reply(err.message).catch(() => {});
    } else {
      console.error("pending edit failed", err);
      await ctx.reply("❌ " + friendlyError(err)).catch(() => {});
    }
    return;
  }

  await db.deletePendingEdit(env, pending.owner_id);
  if (pending.prompt_message_id) {
    await ctx.api
      .editMessageText(chatId, pending.prompt_message_id, T.editDone)
      .catch(() => ctx.reply(T.editDone).catch(() => {}));
  } else {
    await ctx.reply(T.editDone).catch(() => {});
  }
  if (inputId) await ctx.api.deleteMessage(chatId, inputId).catch(() => {});
}
