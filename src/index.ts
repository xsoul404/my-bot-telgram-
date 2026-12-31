import { Bot } from "grammy";
import type { Update } from "grammy/types";
import type { Env } from "./types";
import { BOT_COMMANDS, registerHandlers } from "./bot";
import { runScheduled } from "./scheduler";

// Cached per isolate so every update does not cost an extra getMe call.
let cachedBotInfo: Bot["botInfo"] | undefined;
let commandsRegistered = false;

async function createBot(env: Env, execCtx?: ExecutionContext): Promise<Bot> {
  const bot = new Bot(env.BOT_TOKEN, {
    ...(cachedBotInfo ? { botInfo: cachedBotInfo } : {}),
    ...(env.TELEGRAM_API_ROOT ? { client: { apiRoot: env.TELEGRAM_API_ROOT } } : {}),
  });
  registerHandlers(bot, env, execCtx);
  if (!cachedBotInfo) {
    await bot.init();
    cachedBotInfo = bot.botInfo;
  }
  if (!commandsRegistered) {
    commandsRegistered = true;
    await bot.api.setMyCommands(BOT_COMMANDS).catch((err) => {
      commandsRegistered = false;
      console.error("setMyCommands failed", err);
    });
  }
  return bot;
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/webhook") {
      if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

      // Every webhook request must carry the secret token that we gave Telegram.
      const secret = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
      if (!env.WEBHOOK_SECRET || !safeEqual(secret, env.WEBHOOK_SECRET)) {
        return new Response("Unauthorized", { status: 401 });
      }

      let update: Update;
      try {
        update = (await request.json()) as Update;
      } catch {
        return new Response("Bad Request", { status: 400 });
      }

      try {
        const bot = await createBot(env, ctx);
        await bot.handleUpdate(update);
      } catch (err) {
        // Answer 200 anyway so Telegram does not retry and duplicate work.
        console.error("webhook handling failed", err);
      }
      return new Response("OK");
    }

    if (url.pathname === "/" && request.method === "GET") {
      return new Response("Telegram publisher bot is running.", { status: 200 });
    }

    return new Response("Not Found", { status: 404 });
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runScheduled(env).catch((err) => console.error("scheduled run failed", err)));
  },
} satisfies ExportedHandler<Env>;
