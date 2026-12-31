// Minimal fake Telegram Bot API server for local end-to-end tests.
// It records every API call so scripts/e2e.mjs can check what the bot did.
// Usage: node scripts/fake-telegram.mjs   (listens on 127.0.0.1:8799)

import http from "node:http";

const PORT = Number(process.env.FAKE_PORT ?? 8799);
const calls = [];
let nextMessageId = 1000;

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(text);
}

function chatObj(chatId) {
  const id = Number(chatId);
  if (Number.isFinite(id) && id < 0) return { id, type: "channel", title: "Test Channel" };
  return { id: Number.isFinite(id) ? id : chatId, type: "private", first_name: "Owner" };
}

function makeMessage(chatId, extra = {}) {
  return { message_id: nextMessageId++, date: Math.floor(Date.now() / 1000), chat: chatObj(chatId), ...extra };
}

const handlers = {
  getMe: () => ({
    id: 999,
    is_bot: true,
    first_name: "Test Bot",
    username: "test_publisher_bot",
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  }),
  setMyCommands: () => true,
  copyMessage: (a) => {
    const msg = makeMessage(a.chat_id, {
      from: { id: 999, is_bot: true, first_name: "Test Bot", username: "test_publisher_bot" },
    });
    if (a.caption !== undefined) msg.caption = a.caption;
    if (a.reply_markup !== undefined) msg.reply_markup = a.reply_markup;
    return msg;
  },
  copyMessages: (a) => (a.message_ids ?? []).map(() => ({ message_id: nextMessageId++ })),
  sendMessage: (a) => {
    const msg = makeMessage(a.chat_id, { text: a.text, from: { id: 999, is_bot: true, first_name: "Test Bot" } });
    if (a.reply_markup !== undefined) msg.reply_markup = a.reply_markup;
    return msg;
  },
  editMessageText: (a) => {
    const msg = makeMessage(a.chat_id, { text: a.text, edit_date: 1 });
    msg.message_id = a.message_id;
    if (a.reply_markup !== undefined) msg.reply_markup = a.reply_markup;
    return msg;
  },
  editMessageCaption: (a) => {
    const msg = makeMessage(a.chat_id, { caption: a.caption, edit_date: 1 });
    msg.message_id = a.message_id;
    if (a.reply_markup !== undefined) msg.reply_markup = a.reply_markup;
    return msg;
  },
  editMessageMedia: (a) => {
    const msg = makeMessage(a.chat_id, { edit_date: 1 });
    msg.message_id = a.message_id;
    if (a.reply_markup !== undefined) msg.reply_markup = a.reply_markup;
    return msg;
  },
  sendPhoto: (a) => makeMessage(a.chat_id, { photo: [{ file_id: a.photo, file_unique_id: a.photo, width: 10, height: 10 }] }),
  sendVideo: (a) => makeMessage(a.chat_id, { video: { file_id: a.video, file_unique_id: a.video, width: 10, height: 10, duration: 1 } }),
  sendAnimation: (a) => makeMessage(a.chat_id, { animation: { file_id: a.animation, file_unique_id: a.animation, width: 10, height: 10, duration: 1 } }),
  sendMediaGroup: (a) => (a.media ?? []).map(() => makeMessage(a.chat_id)),
  editMessageReplyMarkup: (a) => {
    const msg = makeMessage(a.chat_id, { edit_date: 1 });
    msg.message_id = a.message_id;
    msg.reply_markup = a.reply_markup;
    return msg;
  },
  pinChatMessage: () => true,
  unpinChatMessage: () => true,
  deleteMessage: () => true,
  deleteMessages: () => true,
  answerCallbackQuery: () => true,
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");

  if (req.method === "POST" && url.pathname.startsWith("/bot")) {
    const method = url.pathname.split("/").pop();
    const args = await readBody(req);
    const entry = { method, args, t: Date.now() };
    const fn = handlers[method];
    if (!fn) {
      console.error("fake-telegram: unknown method", method);
      entry.result = true;
      calls.push(entry);
      send(res, 200, { ok: true, result: true });
      return;
    }
    try {
      entry.result = fn(args);
      calls.push(entry);
      send(res, 200, { ok: true, result: entry.result });
    } catch (err) {
      entry.error = String(err?.message ?? err);
      calls.push(entry);
      send(res, 200, { ok: false, error_code: 400, description: entry.error });
    }
    return;
  }

  if (req.method === "GET" && url.pathname === "/_calls") {
    send(res, 200, calls);
    return;
  }
  if (req.method === "POST" && url.pathname === "/_reset") {
    calls.length = 0;
    send(res, 200, { ok: true });
    return;
  }

  send(res, 404, { ok: false, error: "not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`fake-telegram listening on http://127.0.0.1:${PORT}`);
});
