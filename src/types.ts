export interface Env {
  /** D1 database binding (see wrangler.toml). */
  DB: D1Database;
  /** Secret: bot token from BotFather. */
  BOT_TOKEN: string;
  /** Secret: channel username (@name) or numeric id (-100...). */
  CHANNEL_ID: string;
  /** Secret: Telegram user id of the only person who may use the bot. */
  OWNER_ID: string;
  /** Secret: the value sent in X-Telegram-Bot-Api-Secret-Token by Telegram. */
  WEBHOOK_SECRET: string;
  /** Optional default timezone (IANA name). A /timezone setting overrides it. */
  TIMEZONE?: string;
  /** Optional Telegram Bot API base URL. Only used for local tests. */
  TELEGRAM_API_ROOT?: string;
}
