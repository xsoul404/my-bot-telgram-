// End-to-end test: runs the Worker locally (wrangler dev + local D1) against a
// fake Telegram Bot API, sends fake updates and checks the Bot API calls.
//
// Run with: npm run test:e2e
// Needs: internet-free, uses localhost ports 8787 (Worker) and 8799 (fake API).

import { spawn } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const FAKE_PORT = 8799;
const DEV_PORT = 8787;
const OWNER = 555;
const STRANGER = 777;
const CHANNEL = "-1001234567890";
const SECRET = "test-secret-123";
const FAKE = `http://127.0.0.1:${FAKE_PORT}`;
const DEV = `http://127.0.0.1:${DEV_PORT}`;
const ENV_FILE = join(ROOT, ".dev.vars.e2e");
const isWin = process.platform === "win32";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Math.floor(Date.now() / 1000);
const log = (name) => console.log("ok - " + name);
const children = [];

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      shell: isWin,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(`${cmd} ${args.join(" ")} exited ${code}\n${out}`))));
    child.on("error", reject);
  });
}

function start(cmd, args, quiet = true) {
  const child = spawn(cmd, args, {
    cwd: ROOT,
    shell: isWin,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true" },
  });
  child.output = "";
  const onData = (d) => {
    child.output += d;
    if (!quiet) process.stdout.write(d);
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  children.push(child);
  return child;
}

async function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (isWin) {
      await new Promise((resolve) => {
        const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        killer.on("close", resolve);
        killer.on("error", resolve);
      });
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
  } catch {
    // already gone
  }
}

async function waitHttp(url, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // not up yet
    }
    await sleep(300);
  }
  throw new Error(`timeout waiting for ${label}`);
}

// ---------- Telegram update helpers ----------

let updateId = 1;
let msgId = 1;
const ownerUser = { id: OWNER, is_bot: false, first_name: "Owner" };
const ownerChat = { id: OWNER, type: "private", first_name: "Owner" };

async function postUpdate(update, secret = SECRET) {
  const res = await fetch(`${DEV}/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret },
    body: JSON.stringify({ update_id: updateId++, ...update }),
  });
  return res.status;
}

async function sendMessage(fields = {}) {
  const message = { message_id: msgId++, date: now(), chat: ownerChat, from: ownerUser, ...fields };
  assert.equal(await postUpdate({ message }), 200);
  return message.message_id;
}

async function click(data, messageId, from = ownerUser) {
  const update = {
    callback_query: {
      id: "cbq" + updateId++,
      from,
      message: { message_id: messageId, date: now(), chat: from.id === OWNER ? ownerChat : { id: from.id, type: "private", first_name: from.first_name } },
      chat_instance: "ci",
      data,
    },
  };
  assert.equal(await postUpdate(update), 200);
}

// ---------- Fake API call helpers ----------

let calls = [];
async function resetCalls() {
  await fetch(`${FAKE}/_reset`, { method: "POST" });
  calls = [];
}
async function refreshCalls() {
  calls = await (await fetch(`${FAKE}/_calls`)).json();
  return calls;
}
async function waitFor(check, label, timeoutMs = 10000) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeoutMs) {
    await refreshCalls();
    try {
      const value = check(calls);
      if (value) return value;
    } catch (err) {
      lastError = err;
    }
    await sleep(150);
  }
  if (process.env.DEBUG_E2E) {
    console.error("--- calls on timeout ---");
    for (const c of calls) console.error(c.method, JSON.stringify(c.args).slice(0, 300));
  }
  throw new Error(`timeout waiting for ${label}${lastError ? ": " + lastError.message : ""}`);
}

const isChat = (call, id) => String(call.args.chat_id) === String(id);
const find = (method, pred = () => true) => calls.find((c) => c.method === method && pred(c));
const all = (method, pred = () => true) => calls.filter((c) => c.method === method && pred(c));
const buttons = (call) => (call?.args?.reply_markup?.inline_keyboard ?? []).flat();
const cbData = (call) => buttons(call).map((b) => b.callback_data).filter(Boolean);
const draftIdOf = (call) => {
  const d = cbData(call).find((x) => x.startsWith("d:"));
  assert.ok(d, "draft keyboard expected");
  return d.split(":")[1];
};
const postIdOf = (call) => {
  const d = cbData(call).find((x) => x.startsWith("p:"));
  assert.ok(d, "post keyboard expected");
  return Number(d.split(":")[1]);
};
const scheduledIdOf = (call) => {
  const d = cbData(call).find((x) => x.startsWith("s:"));
  assert.ok(d, "scheduled keyboard expected");
  return Number(d.split(":")[1]);
};
const lastBotMessage = (chatId) => {
  const list = all("sendMessage", (c) => isChat(c, chatId));
  assert.ok(list.length > 0, "bot message expected in chat " + chatId);
  return list[list.length - 1];
};
const kbAfter = (call) => (call?.args?.reply_markup?.inline_keyboard ?? []);

function formatInTz(ts, tz) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(dtf.formatToParts(new Date(ts * 1000)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

async function triggerCron() {
  const res = await fetch(`${DEV}/__scheduled?cron=*+*+*+*+*`);
  assert.equal(res.status, 200);
}

// ---------- Tests ----------

async function main() {
  // --- webhook secret and health ---
  {
    let res = await fetch(`${DEV}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "wrong" },
      body: "{}",
    });
    assert.equal(res.status, 401);
    res = await fetch(`${DEV}/webhook`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(res.status, 401);
    res = await fetch(`${DEV}/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": SECRET },
      body: "not-json",
    });
    assert.equal(res.status, 400);
    res = await fetch(`${DEV}/`);
    assert.equal(res.status, 200);
    log("webhook secret check");
  }

  // --- non-owner is refused ---
  {
    await resetCalls();
    const stranger = { id: STRANGER, is_bot: false, first_name: "Stranger" };
    await postUpdate({ message: { message_id: msgId++, date: now(), chat: { id: STRANGER, type: "private", first_name: "Stranger" }, from: stranger, text: "hello" } });
    await refreshCalls();
    assert.equal(all("copyMessage").length, 0);
    const reply = find("sendMessage", (c) => isChat(c, STRANGER));
    assert.ok(reply && reply.args.text.includes("خصوصی"), "refusal message");
    log("non-owner blocked");
  }

  // --- 1) simple text publish ---
  let textPostId, textControlsMsgId, textChannelMsgId;
  {
    await resetCalls();
    const input = await sendMessage({ text: "سلام دنیا" });
    await refreshCalls();
    const preview = find("copyMessage", (c) => isChat(c, OWNER));
    assert.ok(preview, "preview copy");
    assert.equal(preview.args.from_chat_id, OWNER);
    assert.equal(preview.args.message_id, input);
    const previewId = preview.result.message_id;
    assert.ok(find("deleteMessage", (c) => isChat(c, OWNER) && c.args.message_id === input), "original removed");
    const draftId = draftIdOf(preview);
    const labels = buttons(preview).map((b) => b.text).join(" | ");
    for (const want of ["انتشار فوری", "زمانبندی", "ویرایش متن", "افزودن دکمه لینک", "بیصدا", "لغو"]) {
      assert.ok(labels.includes(want), "preview button: " + want);
    }
    assert.ok(!cbData(preview).some((d) => d.endsWith(":lndel")), "no remove-link button before a link exists");

    await resetCalls();
    await click(`d:${draftId}:pub`, previewId);
    await refreshCalls();
    const pub = find("copyMessage", (c) => isChat(c, CHANNEL));
    assert.ok(pub, "published to channel");
    assert.equal(pub.args.from_chat_id, OWNER);
    assert.equal(pub.args.message_id, previewId);
    assert.equal(pub.args.disable_notification, undefined);
    assert.equal(pub.args.reply_markup, undefined);
    assert.ok(find("deleteMessage", (c) => isChat(c, OWNER) && c.args.message_id === previewId), "preview removed");
    const confirm = lastBotMessage(OWNER);
    assert.ok(confirm.args.text.includes("منتشر شد"));
    textPostId = postIdOf(confirm);
    textControlsMsgId = confirm.result.message_id;
    textChannelMsgId = pub.result.message_id;
    assert.ok(find("answerCallbackQuery", (c) => c.args.callback_query_id), "callback answered");

    // The same button cannot publish twice.
    await resetCalls();
    await click(`d:${draftId}:pub`, previewId);
    await refreshCalls();
    assert.equal(all("copyMessage", (c) => isChat(c, CHANNEL)).length, 0, "no double publish");
    log("text publish");
  }

  // --- 2) photo: caption edit, link button, silent, publish ---
  {
    await resetCalls();
    const input = await sendMessage({
      photo: [{ file_id: "photo-1", file_unique_id: "u1", width: 100, height: 100 }],
      caption: "کپشن اول",
    });
    await refreshCalls();
    const preview = find("copyMessage", (c) => isChat(c, OWNER));
    const previewId = preview.result.message_id;
    assert.equal(preview.args.message_id, input);
    assert.ok(find("deleteMessage", (c) => c.args.message_id === input));
    const draftId = draftIdOf(preview);

    // edit caption
    await resetCalls();
    await click(`d:${draftId}:cap`, previewId);
    await refreshCalls();
    const prompt = lastBotMessage(OWNER);
    assert.ok(prompt.args.text.includes("کپشن جدید"));
    const input2 = await sendMessage({ text: "کپشن جدید" });
    await refreshCalls();
    const edited = find("editMessageCaption", (c) => isChat(c, OWNER) && c.args.message_id === previewId);
    assert.ok(edited, "preview caption edited");
    assert.equal(edited.args.caption, "کپشن جدید");
    assert.ok(edited.args.reply_markup, "preview keyboard kept");
    assert.ok(find("deleteMessage", (c) => c.args.message_id === prompt.result.message_id), "prompt removed");
    assert.ok(find("deleteMessage", (c) => c.args.message_id === input2), "typed input removed");

    // invalid link input, then /cancel, then valid link
    await resetCalls();
    await click(`d:${draftId}:lnk`, previewId);
    await refreshCalls();
    await sendMessage({ text: "لینک بدون جداکننده" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("قالب درست نیست"), "bad link rejected");
    await resetCalls();
    await sendMessage({ text: "/cancel" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("عملیات لغو شد"), "cancel prompt");

    await resetCalls();
    await click(`d:${draftId}:lnk`, previewId);
    await refreshCalls();
    await sendMessage({ text: "کانال ما | https://t.me/example" });
    await refreshCalls();
    const kbEdit = find("editMessageReplyMarkup", (c) => isChat(c, OWNER) && c.args.message_id === previewId);
    assert.ok(kbEdit, "preview keyboard updated with link");
    const linkBtn = buttons(kbEdit).find((b) => b.callback_data === `d:${draftId}:lnk`);
    assert.ok(linkBtn && linkBtn.text.includes("کانال ما"), "link label on preview");
    assert.ok(cbData(kbEdit).some((d) => d.endsWith(":lndel")), "remove-link button appears");

    // silent toggle
    await resetCalls();
    await click(`d:${draftId}:sil`, previewId);
    await refreshCalls();
    const silEdit = find("editMessageReplyMarkup", (c) => isChat(c, OWNER) && c.args.message_id === previewId);
    assert.ok(silEdit, "silent toggled on preview");
    assert.ok(buttons(silEdit).some((b) => b.text.includes("روشن")), "silent label on");
    assert.ok(find("answerCallbackQuery", (c) => String(c.args.text ?? "").includes("بیصدا")));

    // publish
    await resetCalls();
    await click(`d:${draftId}:pub`, previewId);
    await refreshCalls();
    const pub = find("copyMessage", (c) => isChat(c, CHANNEL));
    assert.ok(pub, "photo published");
    assert.equal(pub.args.from_chat_id, OWNER);
    assert.equal(pub.args.message_id, previewId);
    assert.equal(pub.args.disable_notification, true, "silent post");
    assert.deepEqual(pub.args.reply_markup, { inline_keyboard: [[{ text: "کانال ما", url: "https://t.me/example" }]] });
    const confirm = lastBotMessage(OWNER);
    assert.ok(confirm.args.text.includes("منتشر شد"));
    const confirmLabels = buttons(confirm).map((b) => b.text).join(" | ");
    assert.ok(confirmLabels.includes("تغییر دکمه لینک") && !confirmLabels.includes("افزودن دکمه لینک"), "post keyboard knows the link is set");

    // delete this photo post right away (single deleteMessage)
    const photoPostId = postIdOf(confirm);
    await resetCalls();
    await click(`p:${photoPostId}:del`, confirm.result.message_id);
    await refreshCalls();
    const delKb = find("editMessageReplyMarkup", (c) => isChat(c, OWNER) && c.args.message_id === confirm.result.message_id);
    assert.ok(delKb && cbData(delKb).includes(`p:${photoPostId}:dely`), "delete confirmation");
    await resetCalls();
    await click(`p:${photoPostId}:dely`, confirm.result.message_id);
    await refreshCalls();
    assert.ok(find("deleteMessage", (c) => isChat(c, CHANNEL) && c.args.message_id === pub.result.message_id), "photo deleted");
    log("photo: caption, link, silent, publish, delete");
  }

  // --- 3) album: preview, caption edit, silent, schedule, cron publish, delete ---
  let albumPostId, albumChannelIds;
  {
    await resetCalls();
    const ids = [];
    ids.push(await sendMessage({ media_group_id: "grp-1", photo: [{ file_id: "a1", file_unique_id: "a1", width: 10, height: 10 }], caption: "کپشن آلبوم" }));
    ids.push(await sendMessage({ media_group_id: "grp-1", photo: [{ file_id: "a2", file_unique_id: "a2", width: 10, height: 10 }] }));
    ids.push(await sendMessage({ media_group_id: "grp-1", photo: [{ file_id: "a3", file_unique_id: "a3", width: 10, height: 10 }] }));

    const albumCopy = await waitFor((cs) => cs.find((c) => c.method === "copyMessages" && isChat(c, OWNER)), "album preview copy");
    assert.deepEqual(albumCopy.args.message_ids, ids, "album copied as one group");
    const copiedIds = albumCopy.result.map((r) => r.message_id);
    const panel = await waitFor((cs) => cs.find((c) => c.method === "sendMessage" && isChat(c, OWNER) && String(c.args.text).includes("پیشنمایش آلبوم")), "album panel");
    const panelId = panel.result.message_id;
    await waitFor((cs) => ids.every((id) => cs.some((c) => c.method === "deleteMessage" && isChat(c, OWNER) && c.args.message_id === id)), "album originals deleted");
    const draftId = draftIdOf(panel);
    assert.ok(!cbData(panel).some((d) => d.endsWith(":lnk")), "no link button for album");
    assert.ok(cbData(panel).some((d) => d.endsWith(":cap")), "caption button for album");
    assert.ok(cbData(panel).some((d) => d.endsWith(":sch")), "schedule button for album");

    // edit album caption (first item, no keyboard on the album item)
    await resetCalls();
    await click(`d:${draftId}:cap`, panelId);
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("کپشن جدید"));
    await sendMessage({ text: "کپشن آلبوم جدید" });
    await refreshCalls();
    const edited = find("editMessageCaption", (c) => isChat(c, OWNER) && c.args.message_id === copiedIds[0]);
    assert.ok(edited, "album caption edited on first item");
    assert.equal(edited.args.caption, "کپشن آلبوم جدید");
    assert.equal(edited.args.reply_markup, undefined, "album item has no keyboard");

    // silent on
    await resetCalls();
    await click(`d:${draftId}:sil`, panelId);
    await refreshCalls();
    const silEdit = find("editMessageReplyMarkup", (c) => isChat(c, OWNER) && c.args.message_id === panelId);
    assert.ok(silEdit && buttons(silEdit).some((b) => b.text.includes("روشن")), "album silent on");

    // schedule for now + 5s (in Asia/Tehran, the configured timezone)
    await resetCalls();
    await click(`d:${draftId}:sch`, panelId);
    await refreshCalls();
    const prompt = lastBotMessage(OWNER);
    assert.ok(prompt.args.text.includes("Asia/Tehran"));
    const target = now() + 5;
    await sendMessage({ text: formatInTz(target, "Asia/Tehran").slice(0, 19) });
    await refreshCalls();
    const okMsg = lastBotMessage(OWNER);
    assert.ok(okMsg.args.text.includes("زمانبندی ثبت شد"), "schedule confirmation: " + okMsg.args.text);
    assert.ok(okMsg.args.text.includes(formatInTz(target, "Asia/Tehran").slice(0, 16)), "confirmation shows local time");
    const sid = scheduledIdOf(okMsg);
    assert.ok(find("deleteMessage", (c) => c.args.message_id === panelId), "panel removed after scheduling");

    // cron publishes the album as one album
    await sleep(Math.max(0, target * 1000 - Date.now()) + 2500);
    await resetCalls();
    await triggerCron();
    const pub = await waitFor((cs) => cs.find((c) => c.method === "copyMessages" && isChat(c, CHANNEL)), "scheduled album publish");
    assert.deepEqual(pub.args.message_ids, copiedIds, "album published as one group");
    assert.equal(pub.args.from_chat_id, OWNER);
    assert.equal(pub.args.disable_notification, true, "scheduled silent kept");
    albumChannelIds = pub.result.map((r) => r.message_id);
    const confirm = await waitFor((cs) => cs.find((c) => c.method === "sendMessage" && isChat(c, OWNER) && String(c.args.text).includes("زمانبندیشده") && String(c.args.text).includes("منتشر شد")), "scheduled publish notice");
    albumPostId = postIdOf(confirm);
    for (const id of copiedIds) {
      assert.ok(find("deleteMessage", (c) => isChat(c, OWNER) && c.args.message_id === id), "source copy removed after send");
    }
    // second cron run must not send again
    await resetCalls();
    await triggerCron();
    await sleep(800);
    await refreshCalls();
    assert.equal(all("copyMessages", (c) => isChat(c, CHANNEL)).length, 0, "no duplicate send");
    log("album: preview, caption, silent, schedule, cron publish");
  }

  // --- 4) schedule validation, cancel from confirmation, list & cancel from list ---
  let sid3, preview3;
  {
    await resetCalls();
    await sendMessage({ text: "پست زمانبندی دوم" });
    await refreshCalls();
    const preview = find("copyMessage", (c) => isChat(c, OWNER));
    const previewId = preview.result.message_id;
    const draftId = draftIdOf(preview);

    await resetCalls();
    await click(`d:${draftId}:sch`, previewId);
    await refreshCalls();
    const promptId = lastBotMessage(OWNER).result.message_id;

    await sendMessage({ text: "فردا ساعت ۸" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("قالب زمان درست نیست"), "bad time rejected");

    await sendMessage({ text: "2020-01-01 10:00" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("گذشته است"), "past time rejected");

    // valid time: 30s ahead (also with Persian digits)
    const target = now() + 30;
    const persian = formatInTz(target, "Asia/Tehran").slice(0, 19).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
    await sendMessage({ text: persian });
    await refreshCalls();
    const okMsg = lastBotMessage(OWNER);
    assert.ok(okMsg.args.text.includes("زمانبندی ثبت شد"), "schedule with Persian digits");
    const sid2 = scheduledIdOf(okMsg);
    assert.ok(find("deleteMessage", (c) => c.args.message_id === promptId), "time prompt removed");
    const clearedKb = find("editMessageReplyMarkup", (c) => isChat(c, OWNER) && c.args.message_id === previewId);
    assert.ok(clearedKb && kbAfter(clearedKb).length === 0, "preview buttons removed after scheduling");
    assert.ok(!find("deleteMessage", (c) => c.args.message_id === previewId), "scheduled source stays in owner chat");

    // cancel from the confirmation message
    await resetCalls();
    await click(`s:${sid2}:c`, okMsg.result.message_id);
    await refreshCalls();
    const cancelledText = find("editMessageText", (c) => c.args.message_id === okMsg.result.message_id);
    assert.ok(cancelledText && cancelledText.args.text.includes("لغو شد"), "confirmation edited to cancelled");
    assert.ok(kbAfter(cancelledText).length === 0, "keyboard removed");
    assert.ok(find("answerCallbackQuery", (c) => String(c.args.text ?? "").includes("لغو شد")));

    // list is empty now
    await resetCalls();
    await sendMessage({ text: "/scheduled" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("هیچ پست زمانبندیشدهای وجود ندارد"), "empty list");

    // a third post, listed and cancelled from the list
    await resetCalls();
    await sendMessage({ text: "پست زمانبندی سوم" });
    await refreshCalls();
    const preview3Call = find("copyMessage", (c) => isChat(c, OWNER));
    preview3 = preview3Call.result.message_id;
    const draftId3 = draftIdOf(preview3Call);
    await resetCalls();
    await click(`d:${draftId3}:sch`, preview3);
    await refreshCalls();
    const target3 = now() + 4;
    await sendMessage({ text: formatInTz(target3, "Asia/Tehran").slice(0, 19) });
    await refreshCalls();
    sid3 = scheduledIdOf(lastBotMessage(OWNER));

    await resetCalls();
    await sendMessage({ text: "/scheduled" });
    await refreshCalls();
    const list = lastBotMessage(OWNER);
    assert.ok(list.args.text.includes("پستهای زمانبندیشده"), "list header");
    assert.ok(list.args.text.includes("متن"), "list shows kind");
    assert.ok(cbData(list).includes(`s:${sid3}:l`), "list cancel button");

    await resetCalls();
    await click(`s:${sid3}:l`, list.result.message_id);
    await refreshCalls();
    const listed = find("editMessageText", (c) => c.args.message_id === list.result.message_id);
    assert.ok(listed && listed.args.text.includes("هیچ پست زمانبندیشدهای وجود ندارد"), "list re-rendered empty after cancel");
    assert.ok(find("answerCallbackQuery", (c) => String(c.args.text ?? "").includes("لغو شد")));

    // cancelled post is not sent by cron
    await sleep(Math.max(0, target3 * 1000 - Date.now()) + 2500);
    await resetCalls();
    await triggerCron();
    await sleep(1000);
    await refreshCalls();
    assert.equal(all("copyMessage", (c) => isChat(c, CHANNEL)).length, 0, "cancelled post not sent");
    log("schedule validation, cancel from confirmation, list and cancel from list");
  }

  // --- 5) edit and delete a published text post ---
  {
    await resetCalls();
    await click(`p:${textPostId}:cap`, textControlsMsgId);
    await refreshCalls();
    const prompt = lastBotMessage(OWNER);
    assert.ok(prompt.args.text.includes("متن جدید پست"));
    const input = await sendMessage({ text: "متن ویرایششده" });
    await refreshCalls();
    const edited = find("editMessageText", (c) => isChat(c, CHANNEL) && c.args.message_id === textChannelMsgId);
    assert.ok(edited, "channel text edited");
    assert.equal(edited.args.text, "متن ویرایششده");
    assert.ok(kbAfter(edited).some((row) => row.some((b) => b.callback_data === `p:${textPostId}:del`)), "post controls kept on channel message");
    assert.ok(find("editMessageText", (c) => isChat(c, OWNER) && c.args.message_id === prompt.result.message_id && String(c.args.text).includes("ویرایش انجام شد")), "edit confirmed");
    assert.ok(find("deleteMessage", (c) => c.args.message_id === input), "typed input removed");

    // add link button to the published post
    await resetCalls();
    await click(`p:${textPostId}:lnk`, textControlsMsgId);
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("دکمه جدید"));
    await sendMessage({ text: "سایت | https://example.com" });
    await refreshCalls();
    const kbEdit = find("editMessageReplyMarkup", (c) => isChat(c, CHANNEL) && c.args.message_id === textChannelMsgId);
    assert.ok(kbEdit, "channel link button set");
    assert.deepEqual(kbEdit.args.reply_markup, { inline_keyboard: [[{ text: "سایت", url: "https://example.com" }]] });

    // delete: ask, then confirm
    await resetCalls();
    await click(`p:${textPostId}:del`, textControlsMsgId);
    await refreshCalls();
    const confirmKb = find("editMessageReplyMarkup", (c) => isChat(c, OWNER) && c.args.message_id === textControlsMsgId);
    assert.ok(confirmKb && cbData(confirmKb).includes(`p:${textPostId}:dely`), "delete confirmation shown");

    await resetCalls();
    await click(`p:${textPostId}:deln`, textControlsMsgId);
    await refreshCalls();
    const backKb = find("editMessageReplyMarkup", (c) => isChat(c, OWNER) && c.args.message_id === textControlsMsgId);
    assert.ok(backKb && cbData(backKb).includes(`p:${textPostId}:del`), "delete cancelled");
    assert.equal(all("deleteMessage", (c) => isChat(c, CHANNEL)).length, 0, "nothing deleted after cancel");

    await resetCalls();
    await click(`p:${textPostId}:dely`, textControlsMsgId);
    await refreshCalls();
    assert.ok(find("deleteMessage", (c) => isChat(c, CHANNEL) && c.args.message_id === textChannelMsgId), "channel message deleted");
    const done = find("editMessageText", (c) => isChat(c, OWNER) && c.args.message_id === textControlsMsgId);
    assert.ok(done && done.args.text.includes("حذف شد"), "delete confirmed");
    assert.ok(kbAfter(done).length === 0, "post buttons removed after delete");

    await resetCalls();
    await click(`p:${textPostId}:del`, textControlsMsgId);
    await refreshCalls();
    const alert = find("answerCallbackQuery", (c) => c.args.show_alert === true && String(c.args.text).includes("پیدا نشد"));
    assert.ok(alert, "deleted post is gone");

    // album post delete uses deleteMessages with every message id
    await resetCalls();
    await click(`p:${albumPostId}:del`, 1);
    await refreshCalls();
    await resetCalls();
    await click(`p:${albumPostId}:dely`, 1);
    await refreshCalls();
    const del = find("deleteMessages", (c) => isChat(c, CHANNEL));
    assert.ok(del, "album deleted with deleteMessages");
    assert.deepEqual(del.args.message_ids, albumChannelIds);
    log("edit and delete published posts");
  }

  // --- 6) commands: timezone, id, start, cancel ---
  {
    await resetCalls();
    await sendMessage({ text: "/timezone UTC" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("به UTC تغییر کرد"), "timezone set");

    await resetCalls();
    await sendMessage({ text: "/timezone Mars/Olympus" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("نام منطقه زمانی درست نیست"), "bad timezone rejected");

    await resetCalls();
    await sendMessage({ text: "/timezone Asia/Tehran" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("Asia/Tehran"), "timezone restored");

    await resetCalls();
    await sendMessage({ text: "/timezone" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("ساعت فعلی"), "timezone shown");

    await resetCalls();
    await sendMessage({ text: "/id" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes(String(OWNER)), "id shown");

    await resetCalls();
    await sendMessage({ text: "/start" });
    await refreshCalls();
    const help = lastBotMessage(OWNER);
    assert.ok(help.args.text.includes("سلام") && help.args.text.includes("/scheduled") && help.args.text.includes("/timezone"));

    await resetCalls();
    await sendMessage({ text: "/cancel" });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("عملیاتی برای لغو وجود ندارد"));

    // callback from a stranger is refused
    await resetCalls();
    await click(`p:${albumPostId}:del`, 1, { id: STRANGER, is_bot: false, first_name: "Stranger" });
    await refreshCalls();
    const alert = find("answerCallbackQuery", (c) => c.args.show_alert === true && String(c.args.text).includes("دسترسی ندارید"));
    assert.ok(alert, "stranger callback refused");
    log("commands and callback guard");
  }

  // --- 7) non-copyable content type: "other" is refused, paid media shows error ---
  {
    await resetCalls();
    await sendMessage({ text: undefined, message_id: msgId++, chat: ownerChat, from: ownerUser, pinned_message: { message_id: 1, date: now(), chat: ownerChat } });
    await refreshCalls();
    assert.ok(lastBotMessage(OWNER).args.text.includes("پشتیبانی نمیشود"), "service message refused");
    log("unsupported content refused");
  }

  // --- 8) spoiler toggle: photos, videos, GIFs and albums ---
  {
    // text has no spoiler button
    await resetCalls();
    await sendMessage({ text: "سلام" });
    await refreshCalls();
    const textPreview = find("copyMessage", (c) => isChat(c, OWNER));
    assert.ok(!cbData(textPreview).some((d) => d.endsWith(":spl")), "no spoiler button for text");

    // single photo: toggle spoiler on and publish with sendPhoto
    await resetCalls();
    const input = await sendMessage({
      photo: [{ file_id: "small-photo", file_unique_id: "s1", width: 10, height: 10 }, { file_id: "spoiler-photo", file_unique_id: "s2", width: 100, height: 100 }],
      caption: "عکس مخفی",
    });
    await refreshCalls();
    const preview = find("copyMessage", (c) => isChat(c, OWNER));
    const previewId = preview.result.message_id;
    const draftId = draftIdOf(preview);
    assert.ok(cbData(preview).includes(`d:${draftId}:spl`), "spoiler button shown for photo");

    await resetCalls();
    await click(`d:${draftId}:spl`, previewId);
    await refreshCalls();
    const mediaEdit = find("editMessageMedia", (c) => isChat(c, OWNER) && c.args.message_id === previewId);
    assert.ok(mediaEdit, "preview media edited for spoiler");
    assert.equal(mediaEdit.args.media.type, "photo");
    assert.equal(mediaEdit.args.media.media, "spoiler-photo", "largest photo file id used");
    assert.equal(mediaEdit.args.media.has_spoiler, true);
    assert.equal(mediaEdit.args.media.caption, "عکس مخفی");
    assert.ok(cbData(mediaEdit).includes(`d:${draftId}:spl`), "keyboard kept after media edit");
    assert.ok(buttons(mediaEdit).some((b) => b.text.includes("روشن")), "spoiler label on");

    // toggle off then on again
    await resetCalls();
    await click(`d:${draftId}:spl`, previewId);
    await refreshCalls();
    assert.ok(find("editMessageMedia", (c) => c.args.media.has_spoiler === false), "spoiler toggled off");
    const offAnswer = find("answerCallbackQuery", (c) => String(c.args.text ?? "").includes("خاموش"));
    assert.ok(offAnswer, "spoiler off answer");

    await resetCalls();
    await click(`d:${draftId}:spl`, previewId);
    await refreshCalls();
    assert.ok(find("editMessageMedia", (c) => c.args.media.has_spoiler === true), "spoiler back on");

    await resetCalls();
    await click(`d:${draftId}:pub`, previewId);
    await refreshCalls();
    const pub = find("sendPhoto", (c) => isChat(c, CHANNEL));
    assert.ok(pub, "spoiler photo sent with sendPhoto");
    assert.equal(pub.args.photo, "spoiler-photo");
    assert.equal(pub.args.has_spoiler, true);
    assert.equal(pub.args.caption, "عکس مخفی");
    assert.ok(find("deleteMessage", (c) => isChat(c, OWNER) && c.args.message_id === previewId), "preview removed");
    const confirm = lastBotMessage(OWNER);
    assert.ok(confirm.args.text.includes("منتشر شد"));
    const spoilerPostId = postIdOf(confirm);
    // toggle spoiler off on the published post in the channel
    await resetCalls();
    await click(`p:${spoilerPostId}:spl`, confirm.result.message_id);
    await refreshCalls();
    const channelMediaEdit = find("editMessageMedia", (c) => isChat(c, CHANNEL));
    assert.ok(channelMediaEdit, "published media edited for spoiler");
    assert.equal(channelMediaEdit.args.media.has_spoiler, false);
    assert.equal(channelMediaEdit.args.media.media, "spoiler-photo");
    assert.ok(cbData(channelMediaEdit).includes(`p:${spoilerPostId}:spl`), "post controls kept");
    assert.ok(find("answerCallbackQuery", (c) => String(c.args.text ?? "").includes("خاموش")), "spoiler off answer");
    // clean up
    await resetCalls();
    await click(`p:${spoilerPostId}:dely`, confirm.result.message_id);
    await refreshCalls();

    // video and GIF use sendVideo/sendAnimation
    for (const [kind, field, method] of [["video", "video", "sendVideo"], ["animation", "animation", "sendAnimation"]]) {
      await resetCalls();
      const mediaInput = await sendMessage({ [field]: { file_id: `${kind}-file`, file_unique_id: kind, width: 10, height: 10, duration: 1 }, caption: kind });
      await refreshCalls();
      const pv = find("copyMessage", (c) => isChat(c, OWNER));
      const pvId = pv.result.message_id;
      const did = draftIdOf(pv);
      assert.ok(cbData(pv).includes(`d:${did}:spl`), "spoiler button for " + kind);
      await resetCalls();
      await click(`d:${did}:spl`, pvId);
      await refreshCalls();
      assert.ok(find("editMessageMedia", (c) => c.args.media.type === kind && c.args.media.has_spoiler === true), "media edited for " + kind);
      await resetCalls();
      await click(`d:${did}:pub`, pvId);
      await refreshCalls();
      const sent = find(method, (c) => isChat(c, CHANNEL));
      assert.ok(sent, method + " used");
      assert.equal(sent.args[field], `${kind}-file`);
      assert.equal(sent.args.has_spoiler, true);
      const c2 = lastBotMessage(OWNER);
      const pid = postIdOf(c2);
      await resetCalls();
      await click(`p:${pid}:dely`, c2.result.message_id);
      await refreshCalls();
    }

    // document: no spoiler button
    await resetCalls();
    await sendMessage({ document: { file_id: "doc-1", file_unique_id: "d1", file_name: "a.pdf" }, caption: "فایل" });
    await refreshCalls();
    const docPreview = find("copyMessage", (c) => isChat(c, OWNER));
    assert.ok(!cbData(docPreview).some((d) => d.endsWith(":spl")), "no spoiler button for document");

    // album of photos: spoiler on all items, publish with sendMediaGroup
    await resetCalls();
    const aIds = [];
    aIds.push(await sendMessage({ media_group_id: "grp-spl", photo: [{ file_id: "spl-a1", file_unique_id: "spl-a1", width: 10, height: 10 }], caption: "آلبوم مخفی" }));
    aIds.push(await sendMessage({ media_group_id: "grp-spl", photo: [{ file_id: "spl-a2", file_unique_id: "spl-a2", width: 10, height: 10 }] }));
    const albumCopy = await waitFor((cs) => cs.find((c) => c.method === "copyMessages" && isChat(c, OWNER)), "album preview");
    const copiedIds = albumCopy.result.map((r) => r.message_id);
    const panel = await waitFor((cs) => cs.find((c) => c.method === "sendMessage" && isChat(c, OWNER) && JSON.stringify(c.args.reply_markup ?? {}).includes(":spl")), "album panel");
    const panelId = panel.result.message_id;
    const albumDraftId = draftIdOf(panel);
    assert.ok(cbData(panel).includes(`d:${albumDraftId}:spl`), "spoiler button on album panel");

    await resetCalls();
    await click(`d:${albumDraftId}:spl`, panelId);
    await refreshCalls();
    const albumMediaEdits = all("editMessageMedia", (c) => isChat(c, OWNER));
    assert.equal(albumMediaEdits.length, 2, "both album items edited");
    assert.ok(albumMediaEdits.every((c) => c.args.media.has_spoiler === true), "all items spoilered");
    assert.ok(albumMediaEdits.some((c) => c.args.media.caption === "آلبوم مخفی"), "caption kept on first item");
    const panelEdit = find("editMessageReplyMarkup", (c) => isChat(c, OWNER) && c.args.message_id === panelId);
    assert.ok(panelEdit && buttons(panelEdit).some((b) => b.text.includes("روشن")), "album panel shows spoiler on");

    await resetCalls();
    await click(`d:${albumDraftId}:pub`, panelId);
    await refreshCalls();
    const group = find("sendMediaGroup", (c) => isChat(c, CHANNEL));
    assert.ok(group, "album sent with sendMediaGroup");
    assert.equal(group.args.media.length, 2);
    assert.deepEqual(group.args.media.map((m) => m.media), ["spl-a1", "spl-a2"]);
    assert.ok(group.args.media.every((m) => m.has_spoiler === true), "album items have spoiler");
    assert.equal(group.args.media[0].caption, "آلبوم مخفی");
    log("spoiler toggle for photo, video, GIF and album");
  }

  console.log("\nALL E2E TESTS PASSED");
}

// ---------- Bootstrap ----------

let dev;
let fake;

try {
  console.log("Preparing local Worker...");
  rmSync(join(ROOT, ".wrangler", "state"), { recursive: true, force: true });
  writeFileSync(
    ENV_FILE,
    [
      `BOT_TOKEN=123456:TEST-TOKEN`,
      `CHANNEL_ID=${CHANNEL}`,
      `OWNER_ID=${OWNER}`,
      `WEBHOOK_SECRET=${SECRET}`,
      `TELEGRAM_API_ROOT=${FAKE}`,
      "",
    ].join("\n"),
  );

  await run("npx", ["wrangler", "d1", "migrations", "apply", "telegram-publisher-db", "--local"]);

  fake = start("node", ["scripts/fake-telegram.mjs"]);
  await waitHttp(`${FAKE}/_calls`, 15000, "fake Telegram API");

  dev = start("npx", [
    "wrangler",
    "dev",
    "--test-scheduled",
    "--port",
    String(DEV_PORT),
    "--ip",
    "127.0.0.1",
    "--env-file",
    ".dev.vars.e2e",
  ]);
  try {
    await waitHttp(`${DEV}/`, 90000, "wrangler dev");
  } catch (err) {
    console.error("--- wrangler dev output ---\n" + dev.output);
    throw err;
  }

  await main();
  process.exitCode = 0;
} catch (err) {
  console.error("\nE2E TEST FAILED:");
  console.error(err);
  if (dev?.output) console.error("--- wrangler dev output (tail) ---\n" + dev.output.slice(-4000));
  process.exitCode = 1;
} finally {
  await killTree(dev);
  await killTree(fake);
  await sleep(700);
  try {
    rmSync(ENV_FILE, { force: true });
  } catch {
    // ignore
  }
  process.exit(process.exitCode ?? 0);
}
