import type { Env } from "./types";

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export function getOwnerId(env: Env): number {
  const n = Number(String(env.OWNER_ID ?? "").trim());
  return Number.isSafeInteger(n) ? n : 0;
}

export function getChannelId(env: Env): string {
  return String(env.CHANNEL_ID ?? "").trim();
}
