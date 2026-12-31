import { InlineKeyboard } from "grammy";
import type { DraftRow, PostRow, ScheduledRow } from "./db";
import type { Env } from "./types";
import { formatLocal, isValidTimeZone } from "./time";
import * as db from "./db";
import * as T from "./texts";
import { canCaptionAbove, canSpoiler, parseMeta } from "./meta";

const CAPTION_KINDS = new Set(["text", "photo", "video", "animation", "document", "audio", "voice"]);

/** Caption or text can be edited (album captions live on the first item). */
export function canEditCaption(kind: string): boolean {
  return kind === "album" || CAPTION_KINDS.has(kind);
}

/** Inline link button can be attached. Telegram does not allow it on albums. */
export function canHaveLink(kind: string): boolean {
  return CAPTION_KINDS.has(kind);
}

export function truncate(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? chars.slice(0, max).join("") + "…" : text;
}

export function draftKeyboard(
  d: Pick<DraftRow, "id" | "kind" | "link_url" | "link_text" | "silent" | "caption" | "meta">,
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const meta = parseMeta(d.meta);
  kb.text("📤 انتشار فوری", `d:${d.id}:pub`).text("🕒 زمانبندی", `d:${d.id}:sch`).row();

  let middle = 0;
  if (canEditCaption(d.kind)) {
    kb.text(d.kind === "text" ? "✏️ ویرایش متن" : "✏️ ویرایش کپشن", `d:${d.id}:cap`);
    middle++;
  }
  if (canHaveLink(d.kind)) {
    const label = d.link_url ? `🔗 ${truncate(d.link_text ?? "دکمه لینک", 20)}` : "🔗 افزودن دکمه لینک";
    kb.text(label, `d:${d.id}:lnk`);
    middle++;
  }
  if (canEditCaption(d.kind)) {
    kb.text("🔗 لینک‌کردن یک کلمه", `d:${d.id}:wrd`);
    middle++;
  }
  if (middle > 0) kb.row();

  if (d.link_url && canHaveLink(d.kind)) kb.text("✖️ حذف دکمه لینک", `d:${d.id}:lndel`).row();

  if (canSpoiler(d.kind, meta)) {
    kb.text(meta.spoiler ? "🙈 حالت مخفی: روشن ✓" : "🙈 حالت مخفی: خاموش", `d:${d.id}:spl`).row();
  }

  if (canCaptionAbove(d.kind, meta) && d.caption) {
    kb.text(meta.captionAbove ? "⬆️ کپشن بالا: روشن ✓" : "⬇️ کپشن پایین", `d:${d.id}:cab`).row();
  }

  if (d.kind === "text") {
    const lp = meta.linkPreview ?? {};
    const disabled = Boolean(lp.disabled);
    kb.text(disabled ? "🖼 پیشنمایش لینک: خاموش" : "🖼 پیشنمایش لینک: روشن ✓", `d:${d.id}:lpv`).row();
    if (!disabled) {
      kb.text(lp.size === "small" ? "📐 اندازه: کوچک" : "📐 اندازه: بزرگ", `d:${d.id}:lps`);
      kb.text(lp.above ? "⬆️ بالای متن" : "⬇️ پایین متن", `d:${d.id}:lpa`).row();
    }
  }

  const metaProtect = parseMeta(d.meta).protect;
  kb.text(metaProtect ? "🔒 محافظت از محتوا: روشن ✓" : "🔓 محافظت از محتوا: خاموش", `d:${d.id}:prt`).row();
  kb.text(meta.pin ? "📌 سنجاق پس از انتشار: روشن ✓" : "📌 سنجاق پس از انتشار: خاموش", `d:${d.id}:pin`).row();
  kb.text(d.silent ? "🔕 ارسال بیصدا: روشن ✓" : "🔕 ارسال بیصدا: خاموش", `d:${d.id}:sil`).row();
  kb.text("❌ لغو", `d:${d.id}:can`);
  return kb;
}

export function postKeyboard(p: Pick<PostRow, "id" | "kind" | "link_url" | "caption" | "meta">): InlineKeyboard {
  const kb = new InlineKeyboard();
  const meta = parseMeta(p.meta);
  let count = 0;
  if (canEditCaption(p.kind)) {
    kb.text(p.kind === "text" ? "✏️ ویرایش متن" : "✏️ ویرایش کپشن", `p:${p.id}:cap`);
    count++;
  }
  if (canHaveLink(p.kind)) {
    kb.text(p.link_url ? "🔗 تغییر دکمه لینک" : "🔗 افزودن دکمه لینک", `p:${p.id}:lnk`);
    count++;
  }
  if (canEditCaption(p.kind)) {
    kb.text("🔗 لینک‌کردن یک کلمه", `p:${p.id}:wrd`);
    count++;
  }
  if (count > 0) kb.row();
  if (canSpoiler(p.kind, meta)) {
    kb.text(meta.spoiler ? "🙈 حالت مخفی: روشن ✓" : "🙈 حالت مخفی: خاموش", `p:${p.id}:spl`).row();
  }
  if (canCaptionAbove(p.kind, meta) && p.caption) {
    kb.text(meta.captionAbove ? "⬆️ کپشن بالا: روشن ✓" : "⬇️ کپشن پایین", `p:${p.id}:cab`).row();
  }
  if (p.kind === "text") {
    const lp = meta.linkPreview ?? {};
    const disabled = Boolean(lp.disabled);
    kb.text(disabled ? "🖼 پیشنمایش لینک: خاموش" : "🖼 پیشنمایش لینک: روشن ✓", `p:${p.id}:lpv`).row();
    if (!disabled) {
      kb.text(lp.size === "small" ? "📐 اندازه: کوچک" : "📐 اندازه: بزرگ", `p:${p.id}:lps`);
      kb.text(lp.above ? "⬆️ بالای متن" : "⬇️ پایین متن", `p:${p.id}:lpa`).row();
    }
  }
  kb.text(meta.pinned ? "📌 لغو سنجاق" : "📌 سنجاق", `p:${p.id}:pin`).row();
  kb.text("🗑 حذف پست", `p:${p.id}:del`);
  return kb;
}

export function confirmDeleteKeyboard(postId: number): InlineKeyboard {
  return new InlineKeyboard().text("✅ بله، حذف کن", `p:${postId}:dely`).text("↩️ انصراف", `p:${postId}:deln`);
}

export function scheduledCancelKeyboard(id: number): InlineKeyboard {
  return new InlineKeyboard().text("❌ لغو زمانبندی", `s:${id}:c`);
}

export function scheduledListKeyboard(rows: ScheduledRow[], tz: string): InlineKeyboard {
  const kb = new InlineKeyboard();
  rows.forEach((r, i) => {
    kb.text(`❌ لغو #${i + 1} — ${formatLocal(r.scheduled_at, tz)}`, `s:${r.id}:l`).row();
  });
  return kb;
}

/** The timezone currently in use: /timezone setting, else env default, else Asia/Tehran. */
export async function getTimezone(env: Env): Promise<string> {
  const saved = await db.getSetting(env, "timezone");
  for (const candidate of [saved, env.TIMEZONE, "Asia/Tehran"]) {
    if (candidate && isValidTimeZone(candidate)) return candidate;
  }
  return "Asia/Tehran";
}

export function scheduledListText(rows: ScheduledRow[], tz: string): string {
  const lines = [T.scheduledListHeader(tz)];
  rows.forEach((r, i) => {
    const label = T.kindLabels[r.kind] ?? r.kind;
    lines.push(`${i + 1}. ${label} — ${formatLocal(r.scheduled_at, tz)}`);
  });
  return lines.join("\n");
}
