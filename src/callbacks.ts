import type { Context } from "grammy";
import type { Env } from "./types";
import type { DraftRow, DraftState, PostRow } from "./db";
import * as db from "./db";
import * as T from "./texts";
import { getOwnerId } from "./config";
import { friendlyError } from "./errors";
import { formatLocal } from "./time";
import {
  canEditCaption,
  canHaveLink,
  confirmDeleteKeyboard,
  getTimezone,
  postKeyboard,
} from "./ui";
import {
  deleteDraftPreview,
  publishDraft,
  refreshDraftKeyboard,
  toggleDraftCaptionAbove,
  toggleDraftLinkPreview,
  toggleDraftSpoiler,
} from "./drafts";
import { parseMeta, serializeMeta } from "./meta";
import { deletePost, notifyPublished, togglePostCaptionAbove, togglePostLinkPreview, togglePostSpoiler } from "./posts";
import { renderScheduledList } from "./scheduled-list";
import { getScheduled, cancelScheduled } from "./db";

// Callback data formats:
//   d:<draftId>:pub|sch|cap|lnk|lndel|sil|can   -> draft preview buttons
//   p:<postId>:cap|lnk|del|dely|deln            -> published post buttons
//   s:<scheduledId>:c|l                         -> cancel from confirmation / from list

function answer(ctx: Context, text?: string, alert = false): Promise<unknown> {
  return ctx.answerCallbackQuery(text ? { text, show_alert: alert } : undefined).catch(() => undefined);
}

export async function handleCallback(ctx: Context, env: Env): Promise<void> {
  const cb = ctx.callbackQuery;
  const data = cb?.data;
  if (!cb || !data) return;

  if (cb.from.id !== getOwnerId(env)) {
    await ctx.answerCallbackQuery({ text: T.notOwnerShort, show_alert: true }).catch(() => {});
    return;
  }

  const [prefix, second, third] = data.split(":");
  try {
    if (prefix === "d" && second && third) await handleDraftCallback(ctx, env, second, third);
    else if (prefix === "p" && second && third) await handlePostCallback(ctx, env, Number(second), third);
    else if (prefix === "s" && second && third) await handleScheduledCallback(ctx, env, Number(second), third);
    else await answer(ctx);
  } catch (err) {
    console.error("callback failed", data, err);
    await answer(ctx, "❌ " + friendlyError(err), true);
  }
}

async function handleDraftCallback(ctx: Context, env: Env, id: string, action: string): Promise<void> {
  const draft = await db.getDraft(env, id);
  if (!draft) {
    await answer(ctx, T.previewExpired, true);
    return;
  }
  const chatId = draft.source_chat_id;

  switch (action) {
    case "pub": {
      await answer(ctx);
      try {
        const post = await publishDraft(env, ctx.api, draft);
        await notifyPublished(ctx.api, env, post, false);
      } catch (err) {
        console.error("publish failed", err);
        await ctx.api.sendMessage(chatId, "❌ " + friendlyError(err)).catch(() => {});
      }
      return;
    }
    case "sch": {
      await answer(ctx);
      await promptDraft(ctx, env, draft, "await_time", T.askTime(await getTimezone(env)));
      return;
    }
    case "cap": {
      if (!canEditCaption(draft.kind)) {
        await answer(ctx, T.captionNotSupported, true);
        return;
      }
      await answer(ctx);
      await promptDraft(ctx, env, draft, "await_caption", T.askCaption(draft.kind === "text"));
      return;
    }
    case "lnk": {
      if (!canHaveLink(draft.kind)) {
        await answer(ctx, T.linkNotSupported, true);
        return;
      }
      await answer(ctx);
      await promptDraft(ctx, env, draft, "await_link", T.askLink);
      return;
    }
    case "wrd": {
      if (!canEditCaption(draft.kind)) {
        await answer(ctx, T.captionNotSupported, true);
        return;
      }
      await answer(ctx);
      await promptDraft(ctx, env, draft, "await_word", T.askWordLink);
      return;
    }
    case "lndel": {
      if (!draft.link_url) {
        await answer(ctx, T.noLink);
        return;
      }
      await db.setDraftLink(env, draft.id, null, null);
      await refreshDraftKeyboard(ctx.api, { ...draft, link_text: null, link_url: null });
      await answer(ctx, T.linkRemoved);
      return;
    }
    case "cab": {
      await toggleDraftCaptionAbove(env, ctx.api, draft);
      const above = Boolean(parseMeta((await db.getDraft(env, draft.id))?.meta).captionAbove);
      await answer(ctx, above ? T.captionAboveOn : T.captionAboveOff);
      return;
    }
    case "lpv":
    case "lps":
    case "lpa": {
      const mode = action === "lpv" ? "toggle" : action === "lps" ? "size" : "above";
      await toggleDraftLinkPreview(env, ctx.api, draft, mode);
      await answer(ctx, "✅");
      return;
    }
    case "spl": {
      await toggleDraftSpoiler(env, ctx.api, draft);
      const spoiler = Boolean(parseMeta((await db.getDraft(env, draft.id))?.meta).spoiler);
      await answer(ctx, spoiler ? T.spoilerOn : T.spoilerOff);
      return;
    }
    case "pin": {
      const meta = parseMeta(draft.meta);
      const pin = !meta.pin;
      await db.setDraftMeta(env, draft.id, serializeMeta({ ...meta, pin }));
      await refreshDraftKeyboard(ctx.api, { ...draft, meta: serializeMeta({ ...meta, pin }) });
      await answer(ctx, pin ? "📌 سنجاق پس از انتشار روشن شد." : "📌 سنجاق پس از انتشار خاموش شد.");
      return;
    }
    case "prt": {
      const meta = parseMeta(draft.meta);
      const protect = !meta.protect;
      await db.setDraftMeta(env, draft.id, serializeMeta({ ...meta, protect }));
      await refreshDraftKeyboard(ctx.api, { ...draft, meta: serializeMeta({ ...meta, protect }) });
      await answer(ctx, protect ? T.protectOn : T.protectOff);
      return;
    }
    case "sil": {
      const silent = draft.silent ? 0 : 1;
      await db.setDraftSilent(env, draft.id, silent);
      await refreshDraftKeyboard(ctx.api, { ...draft, silent });
      await answer(ctx, silent ? T.silentOn : T.silentOff);
      return;
    }
    case "can": {
      await db.deleteDraft(env, draft.id);
      await deleteDraftPreview(ctx.api, draft);
      await answer(ctx, T.cancelled);
      return;
    }
    default:
      await answer(ctx);
  }
}

async function promptDraft(ctx: Context, env: Env, draft: DraftRow, state: DraftState, text: string): Promise<void> {
  if (draft.prompt_message_id) {
    await ctx.api.deleteMessage(draft.source_chat_id, draft.prompt_message_id).catch(() => {});
  }
  const prompt = await ctx.api.sendMessage(draft.source_chat_id, text);
  await db.setDraftState(env, draft.id, draft.owner_id, state, prompt.message_id);
}

async function handlePostCallback(ctx: Context, env: Env, postId: number, action: string): Promise<void> {
  const post = await db.getPost(env, postId);
  if (!post) {
    await answer(ctx, T.postNotFound, true);
    return;
  }
  const cbMsg = ctx.callbackQuery?.message;
  const uiChat = cbMsg?.chat.id ?? post.owner_id;
  const uiMsg = cbMsg?.message_id;

  switch (action) {
    case "cap": {
      if (!canEditCaption(post.kind)) {
        await answer(ctx, T.captionNotSupported, true);
        return;
      }
      await answer(ctx);
      await promptPost(ctx, env, post, "post_caption", T.askPostCaption(post.kind === "text"));
      return;
    }
    case "lnk": {
      if (!canHaveLink(post.kind)) {
        await answer(ctx, T.linkNotSupported, true);
        return;
      }
      await answer(ctx);
      await promptPost(ctx, env, post, "post_link", T.askPostLink);
      return;
    }
    case "cab": {
      const updated = await togglePostCaptionAbove(env, ctx.api, post);
      if (uiMsg) {
        await ctx.api
          .editMessageReplyMarkup(uiChat, uiMsg, { reply_markup: postKeyboard(updated) })
          .catch(() => {});
      }
      await answer(ctx, parseMeta(updated.meta).captionAbove ? T.captionAboveOn : T.captionAboveOff);
      return;
    }
    case "lpv":
    case "lps":
    case "lpa": {
      const mode = action === "lpv" ? "toggle" : action === "lps" ? "size" : "above";
      const updated = await togglePostLinkPreview(env, ctx.api, post, mode);
      if (uiMsg) {
        await ctx.api
          .editMessageReplyMarkup(uiChat, uiMsg, { reply_markup: postKeyboard(updated) })
          .catch(() => {});
      }
      await answer(ctx, "✅");
      return;
    }
    case "spl": {
      const updated = await togglePostSpoiler(env, ctx.api, post);
      if (uiMsg) {
        await ctx.api
          .editMessageReplyMarkup(uiChat, uiMsg, { reply_markup: postKeyboard(updated) })
          .catch(() => {});
      }
      await answer(ctx, parseMeta(updated.meta).spoiler ? T.spoilerOn : T.spoilerOff);
      return;
    }
    case "wrd": {
      if (!canEditCaption(post.kind)) {
        await answer(ctx, T.captionNotSupported, true);
        return;
      }
      await answer(ctx);
      await promptPost(ctx, env, post, "post_wordlink", T.askPostWordLink);
      return;
    }
    case "pin": {
      const meta = parseMeta(post.meta);
      const pinned = !meta.pinned;
      try {
        if (pinned) await ctx.api.pinChatMessage(post.chat_id, db.parseIds(post.message_ids)[0], { disable_notification: true });
        else await ctx.api.unpinChatMessage(post.chat_id, db.parseIds(post.message_ids)[0]);
      } catch (err) {
        await answer(ctx, "❌ " + friendlyError(err), true);
        return;
      }
      await db.updatePostMeta(env, post.id, serializeMeta({ ...meta, pinned }));
      const updated: PostRow = { ...post, meta: serializeMeta({ ...meta, pinned }) };
      if (uiMsg) {
        await ctx.api.editMessageReplyMarkup(uiChat, uiMsg, { reply_markup: postKeyboard(updated) }).catch(() => {});
      }
      await answer(ctx, pinned ? "📌 پست سنجاق شد." : "📌 سنجاق پست برداشته شد.");
      return;
    }
    case "del": {
      if (uiMsg) {
        await ctx.api
          .editMessageReplyMarkup(uiChat, uiMsg, { reply_markup: confirmDeleteKeyboard(post.id) })
          .catch(() => {});
      }
      await answer(ctx);
      return;
    }
    case "deln": {
      if (uiMsg) {
        await ctx.api
          .editMessageReplyMarkup(uiChat, uiMsg, { reply_markup: postKeyboard(post) })
          .catch(() => {});
      }
      await answer(ctx, T.deleteCancelled);
      return;
    }
    case "dely": {
      try {
        await deletePost(env, ctx.api, post);
      } catch (err) {
        await answer(ctx, "❌ " + friendlyError(err), true);
        return;
      }
      const empty = { reply_markup: { inline_keyboard: [] } };
      if (uiMsg) {
        await ctx.api.editMessageText(uiChat, uiMsg, T.postDeleted, empty).catch(() => {});
        await answer(ctx, T.postDeleted);
      } else {
        await answer(ctx, T.postDeleted);
        await ctx.api.sendMessage(post.owner_id, T.postDeleted).catch(() => {});
      }
      return;
    }
    default:
      await answer(ctx);
  }
}

async function promptPost(ctx: Context, env: Env, post: PostRow, action: string, text: string): Promise<void> {
  const existing = await db.getPendingEdit(env, post.owner_id);
  if (existing?.prompt_message_id) {
    await ctx.api.deleteMessage(post.owner_id, existing.prompt_message_id).catch(() => {});
  }
  const prompt = await ctx.api.sendMessage(post.owner_id, text);
  await db.setPendingEdit(env, post.owner_id, action, post.id, prompt.message_id);
}

async function handleScheduledCallback(ctx: Context, env: Env, id: number, action: string): Promise<void> {
  const row = await getScheduled(env, id);
  if (!row) {
    await answer(ctx, T.scheduledNotFound, true);
    return;
  }
  const cbMsg = ctx.callbackQuery?.message;
  if (action === "c" || action === "l") {
    const cancelled = await cancelScheduled(env, id);
    if (!cancelled) {
      await answer(ctx, T.scheduledAlreadyHandled, true);
      return;
    }
    if (action === "c") {
      if (cbMsg) {
        const tz = await getTimezone(env);
        await ctx.api
          .editMessageText(cbMsg.chat.id, cbMsg.message_id, T.scheduledCancelledText(formatLocal(row.scheduled_at, tz), tz), {
            reply_markup: { inline_keyboard: [] },
          })
          .catch(() => {});
      }
    } else if (cbMsg) {
      await renderScheduledList(env, ctx.api, row.owner_id, cbMsg.chat.id, cbMsg.message_id).catch(() => {});
    }
    await answer(ctx, T.scheduledCancelled);
    return;
  }
  await answer(ctx);
}
