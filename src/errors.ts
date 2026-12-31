import { GrammyError, HttpError } from "grammy";

/** An error caused by bad user input. The message is shown to the user as-is. */
export class UserError extends Error {}

/** Turns a Telegram / network error into a short Persian message. */
export function friendlyError(err: unknown): string {
  if (err instanceof GrammyError) {
    const d = (err.description ?? "").trim();
    if (/message is not modified/i.test(d)) return "تغییری لازم نبود.";
    if (/chat not found/i.test(d)) return "کانال یا چت پیدا نشد. مقدار CHANNEL_ID را بررسی کن.";
    if (/not enough rights|CHAT_WRITE_FORBIDDEN|CHAT_ADMIN_REQUIRED|need administrator rights/i.test(d)) {
      return "ربات اجازه لازم در کانال را ندارد. ربات را ادمین کانال کن و اجازه ارسال و ویرایش پست بده.";
    }
    if (/message to edit not found|message to delete not found|message to copy not found|message_id_invalid|message to reply not found/i.test(d)) {
      return "پیام پیدا نشد. ممکن است از کانال یا چت حذف شده باشد.";
    }
    if (/can't be edited/i.test(d)) {
      return "تلگرام اجازه ویرایش این پیام را نمیدهد. ویرایش فقط برای پیامهای دارای متن یا کپشن و تا ۴۸ ساعت پس از انتشار ممکن است.";
    }
    if (/can't be deleted/i.test(d)) {
      return "تلگرام اجازه حذف این پیام را نمیدهد. حذف تا ۴۸ ساعت پس از انتشار ممکن است.";
    }
    if (/can't be copied/i.test(d)) return "تلگرام اجازه کپی این نوع پیام را نمیدهد.";
    if (/caption is too long/i.test(d)) return "کپشن بیشتر از ۱۰۲۴ کاراکتر است.";
    if (/message is too long/i.test(d)) return "متن بیشتر از ۴۰۹۶ کاراکتر است.";
    if (/message text is empty/i.test(d)) return "متن نمیتواند خالی باشد.";
    if (/BUTTON_URL_INVALID|inline keyboard button url|wrong HTTP URL/i.test(d)) {
      return "لینک دکمه نامعتبر است. لینک باید با http:// یا https:// شروع شود.";
    }
    if (/BUTTON_TEXT_INVALID/i.test(d)) return "متن دکمه نامعتبر است.";
    if (err.error_code === 429) return "تلگرام درخواستهای زیادی دریافت کرد. کمی بعد دوباره تلاش کن.";
    return `خطای تلگرام (${err.error_code}): ${d}`;
  }
  if (err instanceof HttpError) return `خطای شبکه: ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}

/** Runs a Telegram edit call and ignores the harmless "message is not modified" error. */
export async function ignoreNotModified(p: Promise<unknown>): Promise<void> {
  try {
    await p;
  } catch (err) {
    if (err instanceof GrammyError && /message is not modified/i.test(err.description)) return;
    throw err;
  }
}

/**
 * True when a retry cannot help: a 4xx answer from Telegram (except 429 and
 * timeouts), or an error raised by our own code.
 */
export function isPermanentError(err: unknown): boolean {
  if (err instanceof GrammyError) {
    if (err.error_code === 429 || err.error_code === 408) return false;
    return err.error_code >= 400 && err.error_code < 500;
  }
  if (err instanceof HttpError) return false;
  return true;
}
