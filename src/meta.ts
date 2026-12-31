import type { Message, MessageEntity } from "grammy/types";
import { UserError } from "./errors";
import * as T from "./texts";

/** Media file reference kept so a preview can be re-sent or edited later. */
export interface MediaItem {
  type: string;
  fileId?: string;
}

/** Extra options of a draft / scheduled post / published post. Stored as JSON. */
export interface LinkPreviewState {
  disabled?: boolean;
  size?: "large" | "small";
  above?: boolean;
}

export interface PostMeta {
  spoiler?: boolean;
  captionAbove?: boolean;
  protect?: boolean;
  pin?: boolean;
  pinned?: boolean;
  linkPreview?: LinkPreviewState;
  entities?: MessageEntity[];
  media?: MediaItem[];
}

export function parseMeta(json: string | null | undefined): PostMeta {
  if (!json) return {};
  try {
    const value = JSON.parse(json);
    if (value && typeof value === "object" && !Array.isArray(value)) return value as PostMeta;
  } catch {
    // fall through
  }
  return {};
}

export function serializeMeta(meta: PostMeta): string {
  return JSON.stringify(meta);
}

export function mediaFromMessage(msg: Message): MediaItem | null {
  if (msg.photo && msg.photo.length > 0) {
    return { type: "photo", fileId: msg.photo[msg.photo.length - 1].file_id };
  }
  if (msg.video) return { type: "video", fileId: msg.video.file_id };
  if (msg.animation) return { type: "animation", fileId: msg.animation.file_id };
  if (msg.document) return { type: "document", fileId: msg.document.file_id };
  if (msg.audio) return { type: "audio", fileId: msg.audio.file_id };
  if (msg.voice) return { type: "voice", fileId: msg.voice.file_id };
  if (msg.video_note) return { type: "video_note", fileId: msg.video_note.file_id };
  if (msg.sticker) return { type: "sticker", fileId: msg.sticker.file_id };
  return null;
}

export function mediaFromMessages(msgs: Message[]): MediaItem[] {
  const out: MediaItem[] = [];
  for (const msg of msgs) {
    const item = mediaFromMessage(msg);
    if (item) out.push(item);
  }
  return out;
}

/**
 * Adds a text_link entity for `word` (first occurrence) while keeping every
 * other entity. Entities that overlap the word are split around it.
 */
export function linkWordInText(
  text: string,
  entities: MessageEntity[],
  word: string,
  url: string,
): MessageEntity[] {
  const start = text.indexOf(word);
  if (start === -1) throw new UserError(T.wordNotFound(word));
  const end = start + word.length;

  const result: MessageEntity[] = [];
  for (const e of entities) {
    if (e.type === "text_link") {
      // Drop any previous link that overlaps the chosen word.
      if (e.offset + e.length <= start || e.offset >= end) result.push(e);
      continue;
    }
    const eStart = e.offset;
    const eEnd = e.offset + e.length;
    if (eEnd <= start || eStart >= end) {
      result.push(e);
    } else if (eStart < start && eEnd > end) {
      result.push({ ...e, offset: eStart, length: start - eStart });
      result.push({ ...e, offset: end, length: eEnd - end });
    } else if (eStart < start && eEnd > start) {
      result.push({ ...e, offset: eStart, length: start - eStart });
    } else if (eStart < end && eEnd > end) {
      result.push({ ...e, offset: end, length: eEnd - end });
    }
    // entities fully inside the word are dropped (the link replaces them)
  }
  result.push({ type: "text_link", offset: start, length: word.length, url });
  return result.filter((e) => e.length > 0);
}

/** Caption may be shown above the media only for photos, videos and GIFs (animations). */
export function canCaptionAbove(kind: string, meta: PostMeta): boolean {
  if (kind === "photo" || kind === "video" || kind === "animation") {
    return Boolean(meta.media?.[0]?.fileId);
  }
  if (kind === "album") {
    const media = meta.media ?? [];
    return media.length > 0 && media.every((m) => (m.type === "photo" || m.type === "video") && Boolean(m.fileId));
  }
  return false;
}

export function firstUrl(text: string | null | undefined): string | undefined {
  if (!text) return undefined;
  const m = text.match(/https?:\/\/\S+/i);
  return m ? m[0].replace(/[.,!?)]+$/, "") : undefined;
}

export function buildLinkPreviewOptions(meta: PostMeta, text: string | null | undefined): import("grammy/types").LinkPreviewOptions | undefined {
  const lp = meta.linkPreview;
  const disabled = Boolean(lp?.disabled);
  const opts: import("grammy/types").LinkPreviewOptions = { is_disabled: disabled };
  if (!disabled) {
    const url = firstUrl(text);
    if (lp?.size === "large" && url) {
      opts.url = url;
      opts.prefer_large_media = true;
    } else if (lp?.size === "small" && url) {
      opts.url = url;
      opts.prefer_small_media = true;
    }
    if (lp?.above) opts.show_above_text = true;
  }
  return opts;
}

/** Spoiler can be set only on photos, videos and GIFs (animations). */
export function canSpoiler(kind: string, meta: PostMeta): boolean {
  if (kind === "photo" || kind === "video" || kind === "animation") {
    return Boolean(meta.media?.[0]?.fileId);
  }
  if (kind === "album") {
    const media = meta.media ?? [];
    return media.length > 0 && media.every((m) => (m.type === "photo" || m.type === "video") && Boolean(m.fileId));
  }
  return false;
}
