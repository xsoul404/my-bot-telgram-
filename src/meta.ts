import type { Message, MessageEntity } from "grammy/types";

/** Media file reference kept so a preview can be re-sent or edited later. */
export interface MediaItem {
  type: string;
  fileId?: string;
}

/** Extra options of a draft / scheduled post / published post. Stored as JSON. */
export interface PostMeta {
  spoiler?: boolean;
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
