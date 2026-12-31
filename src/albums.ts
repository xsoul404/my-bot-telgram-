import type { Message } from "grammy/types";
import type { Env } from "./types";
import * as db from "./db";
import { createApi } from "./telegram";
import { createPreviewFromAlbum } from "./drafts";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Telegram sends every album item as a separate update with the same
 * media_group_id. Items are stored in D1; after the group stops growing for a
 * short time, one preview is created for the whole album.
 */
export async function collectAlbumMessage(
  env: Env,
  execCtx: ExecutionContext | undefined,
  ownerId: number,
  msg: Message,
): Promise<void> {
  const groupId = msg.media_group_id;
  if (!groupId) return;
  await db.addAlbumItem(env, groupId, ownerId, msg.chat.id, msg);

  const work = finalizeAlbumAfterDebounce(env, groupId);
  if (execCtx) execCtx.waitUntil(work.catch((err) => console.error("album collection failed", err)));
  else await work;
}

async function finalizeAlbumAfterDebounce(env: Env, groupId: string): Promise<void> {
  let lastCount = -1;
  let stableSince = Date.now();
  const deadline = Date.now() + 20000;

  while (Date.now() < deadline) {
    await sleep(600);
    const count = await db.countAlbumItems(env, groupId);
    if (count === 0) return; // another request already finalized it
    if (count !== lastCount) {
      lastCount = count;
      stableSince = Date.now();
      continue;
    }
    if (Date.now() - stableSince >= 600) break;
  }

  await finalizeAlbum(env, groupId);
}

/** Claims the album buffer and creates its preview. Safe to call more than once. */
export async function finalizeAlbum(env: Env, groupId: string): Promise<void> {
  if (!(await db.claimAlbum(env, groupId))) return;
  const album = await db.getAlbum(env, groupId);
  const items = await db.getAlbumItems(env, groupId);
  await db.deleteAlbumItems(env, groupId);
  if (!album || items.length === 0) return;
  await createPreviewFromAlbum(env, createApi(env), album.owner_id, album.chat_id, items);
}
