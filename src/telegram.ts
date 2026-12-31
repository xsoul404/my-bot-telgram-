import { Bot, type Api } from "grammy";
import type { Env } from "./types";

/**
 * A bare Bot API client without handlers. Used for previews created outside the
 * webhook handlers (album finalization, cron publishing).
 */
export function createApi(env: Env): Api {
  const bot = new Bot(
    env.BOT_TOKEN,
    env.TELEGRAM_API_ROOT ? { client: { apiRoot: env.TELEGRAM_API_ROOT } } : undefined,
  );
  return bot.api;
}
