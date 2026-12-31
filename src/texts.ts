// All bot messages in Persian.

export const notOwner = "⛔️ این ربات خصوصی است و فقط مالک آن میتواند از آن استفاده کند.";
export const notOwnerShort = "⛔️ دسترسی ندارید.";
export const sendTextOnly = "لطفاً فقط متن بفرست.";
export const unsupportedContent =
  "❌ این نوع پیام پشتیبانی نمیشود. متن، عکس، ویدئو، فایل، صوت، ویس، ویدئو مسیج، گیف، استیکر، نظرسنجی، موقعیت یا آلبوم بفرست.";
export const emptyTextError = "متن نمیتواند خالی باشد. یک متن بفرست.";
export const captionNotSupported = "این نوع پیام کپشن ندارد و قابل ویرایش نیست.";
export const linkNotSupported =
  "برای این نوع پیام نمیتوان دکمه لینک گذاشت. آلبوم، استیکر، نظرسنجی، موقعیت و ویدئو مسیج دکمه لینک نمیگیرند.";
export const linkFormatError =
  "قالب درست نیست. متن و لینک را با علامت | جدا کن:\nمثال: کانال ما | https://t.me/example";
export const askLink =
  "🔗 متن و لینک دکمه را در یک پیام بفرست:\nمتن دکمه | لینک\nمثال: کانال ما | https://t.me/example\nبرای حذف دکمه لینک، «حذف» بفرست.\nبرای انصراف /cancel را بفرست.";
export const askPostLink =
  "🔗 متن و لینک دکمه جدید را در یک پیام بفرست:\nمتن دکمه | لینک\nمثال: کانال ما | https://t.me/example\nبرای حذف دکمه لینک، «حذف» بفرست.\nبرای انصراف /cancel را بفرست.";
export const askCaption = (isText: boolean) =>
  isText
    ? "✏️ متن جدید را بفرست.\nبرای انصراف /cancel را بفرست."
    : "✏️ کپشن جدید را بفرست.\nبرای حذف کپشن، «-» بفرست.\nبرای انصراف /cancel را بفرست.";
export const askPostCaption = (isText: boolean) =>
  isText
    ? "✏️ متن جدید پست را بفرست.\nبرای انصراف /cancel را بفرست."
    : "✏️ کپشن جدید پست را بفرست.\nبرای حذف کپشن، «-» بفرست.\nبرای انصراف /cancel را بفرست.";
export const askTime = (tz: string) =>
  `🕒 زمان انتشار را به وقت ${tz} بفرست.\nقالب: YYYY-MM-DD HH:mm\nمثال: 2026-01-05 20:30\nبرای انصراف /cancel را بفرست.`;
export const timeFormatError = (tz: string) =>
  `⏰ قالب زمان درست نیست. به این شکل بفرست:\nYYYY-MM-DD HH:mm\nمثال: 2026-01-05 20:30 (به وقت ${tz})`;
export const timePastError = (tz: string) =>
  `⏰ این زمان گذشته است. یک زمان آینده به وقت ${tz} بفرست.\nمثال: 2026-01-05 20:30`;
export const linkRemoved = "دکمه لینک حذف شد.";
export const askWordLink =
  "🔗 کلمه و لینک را در یک پیام بفرست:\nکلمه | لینک\nمثال: کانال ما | https://t.me/example\nبرای حذف همه لینکهای داخل متن، «حذف» بفرست.\nبرای انصراف /cancel را بفرست.";
export const askPostWordLink =
  "🔗 کلمه و لینک جدید را در یک پیام بفرست:\nکلمه | لینک\nمثال: کانال ما | https://t.me/example\nبرای حذف همه لینکهای داخل متن، «حذف» بفرست.\nبرای انصراف /cancel را بفرست.";
export const wordNotFound = (word: string) => `کلمه «${word}» در متن پیدا نشد.`;
export const wordLinkFormatError =
  "قالب درست نیست. کلمه و لینک را با علامت | جدا کن:\nمثال: کانال ما | https://t.me/example";
export const noLink = "دکمه لینک وجود ندارد.";
export const silentOn = "🔕 ارسال بیصدا روشن شد.";
export const spoilerOn = "🙈 حالت مخفی (اسپویلر) روشن شد.";
export const spoilerOff = "👁 حالت مخفی (اسپویلر) خاموش شد.";
export const captionAboveOn = "⬆️ کپشن بالای رسانه قرار گرفت.";
export const captionAboveOff = "⬇️ کپشن پایین رسانه قرار گرفت.";
export const spoilerNotSupported =
  "حالت مخفی فقط برای عکس، ویدئو، گیف و آلبوم عکس/ویدئو پشتیبانی می‌شود.";
export const silentOff = "🔔 ارسال بیصدا خاموش شد.";
export const protectOn = "🔒 محافظت از محتوا روشن شد.";
export const protectOff = "🔓 محافظت از محتوا خاموش شد.";
export const cancelled = "لغو شد.";
export const inputCancelled = "عملیات لغو شد. پیشنمایش سر جایش است.";
export const nothingToCancel = "عملیاتی برای لغو وجود ندارد.";
export const previewExpired = "این پیشنمایش منقضی شده است. محتوا را دوباره بفرست.";
export const busy = "یک درخواست دیگر برای این پیشنمایش در جریان است.";
export const postNotFound = "این پست پیدا نشد. شاید حذف شده است.";
export const deleteCancelled = "حذف لغو شد.";
export const postDeleted = "🗑 پست از کانال حذف شد.";
export const editDone = "✅ ویرایش انجام شد.";
export const scheduledNotFound = "این پست زمانبندیشده پیدا نشد.";
export const scheduledAlreadyHandled = "این پست دیگر در صف انتظار نیست.";
export const scheduledCancelled = "زمانبندی لغو شد.";
export const scheduledCancelledText = (when: string, tz: string) =>
  `❌ پست زمانبندیشده برای ${when} (${tz}) لغو شد.`;
export const noScheduled = "🗓 هیچ پست زمانبندیشدهای وجود ندارد.";
export const unknownCommand = "این دستور را نمیشناسم. برای راهنما /start را بفرست.";
export const albumPreviewPanel = (n: number) =>
  `👁 پیشنمایش آلبوم (${n} رسانه)\nپس از انتشار، بهصورت یک آلبوم در کانال قرار میگیرد.\nاز دکمههای زیر استفاده کن:`;
export const copyFailed = (reason: string) => `❌ کپی این پیام برای پیشنمایش ممکن نشد.\n${reason}`;
export const published = (when: string, tz: string) => `✅ پست در کانال منتشر شد.\n🕒 ${when} (${tz})`;
export const scheduledPublished = (when: string, tz: string) =>
  `✅ پست زمانبندیشده در کانال منتشر شد.\n🕒 ${when} (${tz})`;
export const scheduledOk = (when: string, tz: string) =>
  `✅ زمانبندی ثبت شد.\n🕒 ${when} (${tz})\nبا /scheduled لیست را ببین یا لغوش کن.`;
export const scheduledFailed = (when: string, tz: string, reason: string) =>
  `❌ ارسال پست زمانبندیشده ناموفق بود.\n🕒 ${when} (${tz})\nدلیل: ${reason}`;
export const timezoneInfo = (tz: string, now: string) =>
  `🌍 منطقه زمانی: ${tz}\n🕒 ساعت فعلی: ${now}\nبرای تغییر: /timezone Asia/Tehran`;
export const timezoneSet = (tz: string, now: string) =>
  `✅ منطقه زمانی به ${tz} تغییر کرد.\n🕒 ساعت فعلی: ${now}`;
export const invalidTimezone = "❌ نام منطقه زمانی درست نیست. مثال: Asia/Tehran یا UTC";
export const idInfo = (userId: number, chatId: number) =>
  `🆔 شناسه تلگرام تو: ${userId}\n🆔 شناسه این چت: ${chatId}`;
export const scheduledListHeader = (tz: string) => `🗓 پستهای زمانبندیشده (به وقت ${tz}):`;

export const help = (channelConfigured: boolean) =>
  `سلام! 👋\nمن هر چیزی که بفرستی را در کانال منتشر میکنم.\n\n${
    channelConfigured ? "" : "⚠️ هنوز CHANNEL_ID تنظیم نشده است.\n\n"
  }پیامهای پشتیبانیشده:\nمتن، عکس، ویدئو، فایل، صوت، ویس، ویدئو مسیج، گیف، استیکر، نظرسنجی، موقعیت و آلبوم.\n\nروش کار:\n1. محتوا را بفرست.\n2. پیشنمایش را با دکمهها ببین: انتشار فوری، زمانبندی، ویرایش کپشن، دکمه لینک، ارسال بیصدا یا لغو.\n3. بعد از انتشار میتوانی کپشن را ویرایش کنی، دکمه لینک را عوض کنی یا پست را حذف کنی.\n\nآلبومها بهصورت یک آلبوم منتشر میشوند.\nدکمه لینک برای آلبوم پشتیبانی نمیشود.\n\nدستورها:\n/scheduled — لیست و لغو پستهای زمانبندیشده\n/timezone — نمایش یا تغییر منطقه زمانی\n/cancel — انصراف از عملیات فعلی\n/id — نمایش شناسه تلگرام تو`;

export const kindLabels: Record<string, string> = {
  text: "متن",
  photo: "عکس",
  video: "ویدئو",
  animation: "گیف",
  document: "فایل",
  audio: "صوت",
  voice: "ویس",
  video_note: "ویدئو مسیج",
  sticker: "استیکر",
  poll: "نظرسنجی",
  location: "موقعیت",
  contact: "مخاطب",
  dice: "تاس",
  album: "آلبوم",
  paid_media: "پیام پولی",
  other: "پیام",
};
