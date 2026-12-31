// Registers the Telegram webhook for the Worker.
//
// Usage:
//   node scripts/set-webhook.mjs <BOT_TOKEN> <WORKER_URL> <WEBHOOK_SECRET>
//   node scripts/set-webhook.mjs --delete <BOT_TOKEN>          (removes the webhook)
//   node scripts/set-webhook.mjs --info <BOT_TOKEN>            (shows webhook info)
//
// WORKER_URL is the base URL of the deployed Worker, for example:
//   https://telegram-publisher.your-name.workers.dev

const [a, b, c] = process.argv.slice(2);

async function callApi(token, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
  return res.json();
}

function fail(message) {
  console.error("خطا: " + message);
  process.exit(1);
}

if (!a) {
  fail("استفاده: node scripts/set-webhook.mjs <BOT_TOKEN> <WORKER_URL> <WEBHOOK_SECRET>");
}

if (a === "--delete") {
  if (!b) fail("توکن ربات را بده.");
  const out = await callApi(b, "deleteWebhook", { drop_pending_updates: true });
  console.log(JSON.stringify(out, null, 2));
  process.exit(out.ok ? 0 : 1);
}

if (a === "--info") {
  const token = b ?? a;
  const out = await callApi(token, "getWebhookInfo");
  console.log(JSON.stringify(out, null, 2));
  process.exit(out.ok ? 0 : 1);
}

const token = a;
const workerUrl = b;
const secret = c;

if (!token.includes(":")) fail("BOT_TOKEN درست نیست. توکن را از BotFather بگیر.");
if (!workerUrl || !/^https:\/\//i.test(workerUrl)) fail("WORKER_URL باید با https:// شروع شود.");
if (!secret || !/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
  fail("WEBHOOK_SECRET باید ۱ تا ۲۵۶ کاراکتر از حروف انگلیسی، عدد، _ یا - باشد.");
}

const webhookUrl = new URL("/webhook", workerUrl).toString();
const setOut = await callApi(token, "setWebhook", {
  url: webhookUrl,
  secret_token: secret,
  allowed_updates: ["message", "callback_query"],
});
if (!setOut.ok) {
  console.error(JSON.stringify(setOut, null, 2));
  process.exit(1);
}

const info = await callApi(token, "getWebhookInfo");
console.log("✅ وبهوک ثبت شد:");
console.log("URL:", webhookUrl);
console.log(JSON.stringify(info, null, 2));
