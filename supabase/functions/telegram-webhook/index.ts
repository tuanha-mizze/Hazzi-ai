import { createClient } from "npm:@supabase/supabase-js@2";
import { loadConfig } from "./config.ts";
import { buildFilename, extractCodeBlocks, plainTextFile } from "./files.ts";
import * as store from "./store.ts";

const cfg = loadConfig();
const db = createClient(cfg.supabaseUrl, cfg.supabaseServiceKey);

const TG_API = `https://api.telegram.org/bot${cfg.telegramToken}`;

async function tgSendMessage(chatId: number, text: string): Promise<void> {
  for (const chunk of store.splitText(text)) {
    const res = await fetch(`${TG_API}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: chunk }),
    });
    if (!res.ok) console.error("sendMessage failed", res.status, await res.text());
  }
}

async function tgSendDocument(chatId: number, filename: string, data: Uint8Array): Promise<void> {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("document", new Blob([data as BlobPart]), filename);
  const res = await fetch(`${TG_API}/sendDocument`, { method: "POST", body: form });
  if (!res.ok) console.error("sendDocument failed", res.status, await res.text());
}

interface GroqResult {
  text: string;
  tokens: number;
}

async function groqChat(
  messages: { role: string; content: string }[],
  maxTokens: number | null,
): Promise<GroqResult> {
  const body: Record<string, unknown> = { model: cfg.groqModel, messages };
  if (maxTokens !== null) body.max_tokens = maxTokens;
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${cfg.groqApiKey}`,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`groq ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const text: string = data.choices?.[0]?.message?.content ?? "";
  const tokens: number = data.usage?.total_tokens ?? 0;
  return { text, tokens };
}

function parseArgs(text: string, cmd: string): string[] {
  return text.slice(cmd.length).trim().split(/\s+/).filter(Boolean);
}

async function handleCommand(chatId: number, userId: number, isOwner: boolean, text: string): Promise<boolean> {
  const cmd = text.split(/\s+/)[0];

  if (cmd === "/start") {
    await tgSendMessage(
      chatId,
      "Chào bạn! Cứ nhắn tin là mình trả lời.\n" +
        `Hạn mức mặc định: ${cfg.defaultDailyTokens} token/ngày (reset 00:00 UTC).\n` +
        "/usage xem đã dùng bao nhiêu, /reset xoá ngữ cảnh hội thoại, /file xuất câu trả lời gần nhất.",
    );
    return true;
  }
  if (cmd === "/usage") {
    const used = await store.usedToday(db, userId);
    if (isOwner) {
      await tgSendMessage(chatId, `Hôm nay đã dùng ${used} token. Bạn là owner nên không bị giới hạn.`);
    } else {
      const limit = await store.dailyLimit(db, userId, cfg.defaultDailyTokens);
      await tgSendMessage(chatId, `Hôm nay đã dùng ${used}/${limit} token.`);
    }
    return true;
  }
  if (cmd === "/reset") {
    await store.clearHistory(db, userId);
    await tgSendMessage(chatId, "Đã xoá ngữ cảnh hội thoại.");
    return true;
  }
  if (cmd === "/file") {
    const last = await store.getLastReply(db, userId);
    if (!last) {
      await tgSendMessage(chatId, "Chưa có câu trả lời nào để xuất file, nhắn gì đó trước đã.");
      return true;
    }
    const { filename, data } = plainTextFile(last);
    await tgSendDocument(chatId, filename, data);
    return true;
  }
  if (cmd === "/setlimit") {
    if (!isOwner) return true; // silently ignore, same as the Python version
    const [uidRaw, limitRaw] = parseArgs(text, "/setlimit");
    const uid = Number(uidRaw);
    const limit = Number(limitRaw);
    if (!uidRaw || !limitRaw || !Number.isFinite(uid) || !Number.isFinite(limit) || limit < 0) {
      await tgSendMessage(chatId, "Dùng: /setlimit <user_id> <token/ngày>");
      return true;
    }
    await store.setLimit(db, uid, limit);
    await tgSendMessage(chatId, `Đã đặt hạn mức ${limit} token/ngày cho ${uid}.`);
    return true;
  }
  if (cmd === "/ban" || cmd === "/unban") {
    if (!isOwner) return true;
    const [uidRaw] = parseArgs(text, cmd);
    const uid = Number(uidRaw);
    if (!uidRaw || !Number.isFinite(uid)) {
      await tgSendMessage(chatId, `Dùng: ${cmd} <user_id>`);
      return true;
    }
    await store.setBanned(db, uid, cmd === "/ban");
    await tgSendMessage(chatId, cmd === "/ban" ? `Đã chặn ${uid}.` : `Đã bỏ chặn ${uid}.`);
    return true;
  }
  return false;
}

async function handleText(chatId: number, userId: number, isOwner: boolean, text: string): Promise<void> {
  if (!isOwner && (await store.isBanned(db, userId))) return;

  if (text.length > cfg.maxInputChars) {
    await tgSendMessage(chatId, `Tin nhắn quá dài (tối đa ${cfg.maxInputChars} ký tự).`);
    return;
  }

  let maxTokens: number | null = null;
  if (!isOwner) {
    const limit = await store.dailyLimit(db, userId, cfg.defaultDailyTokens);
    const remaining = limit - (await store.usedToday(db, userId));
    if (remaining <= 0) {
      await tgSendMessage(chatId, `Hết hạn mức hôm nay (${limit} token). Reset lúc 00:00 UTC.`);
      return;
    }
    maxTokens = Math.min(cfg.maxReplyTokens, remaining);
  }

  const messages: { role: string; content: string }[] = [];
  if (cfg.systemPrompt) messages.push({ role: "system", content: cfg.systemPrompt });
  for (const turn of await store.history(db, userId, cfg.historyTurns * 2)) {
    messages.push(turn);
  }
  messages.push({ role: "user", content: text });

  let result: GroqResult;
  try {
    result = await groqChat(messages, maxTokens);
  } catch (err) {
    console.error("groq call failed", err);
    await tgSendMessage(chatId, "Model đang lỗi hoặc Groq từ chối yêu cầu, thử lại sau nha.");
    return;
  }

  await store.addUsage(db, userId, result.tokens);
  if (!result.text.trim()) {
    await tgSendMessage(chatId, "(model trả về rỗng)");
    return;
  }
  await store.addExchange(db, userId, text, result.text, cfg.historyTurns * 2);
  await store.setLastReply(db, userId, result.text);
  await tgSendMessage(chatId, result.text);

  let i = 1;
  for (const block of extractCodeBlocks(result.text)) {
    const filename = buildFilename(i++, block);
    await tgSendDocument(chatId, filename, new TextEncoder().encode(block.content));
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok", { status: 200 });

  // Telegram sets this header on every webhook call when a secret_token was
  // registered with setWebhook; reject anything else so randoms can't hit
  // this public URL and spend your Groq quota.
  if (req.headers.get("x-telegram-bot-api-secret-token") !== cfg.webhookSecret) {
    return new Response("forbidden", { status: 403 });
  }

  let update: Record<string, unknown>;
  try {
    update = await req.json();
  } catch {
    return new Response("bad request", { status: 400 });
  }

  const message = update.message as Record<string, unknown> | undefined;
  const text = message?.text as string | undefined;
  const chat = message?.chat as Record<string, unknown> | undefined;
  const from = message?.from as Record<string, unknown> | undefined;
  if (!text || !chat?.id || !from?.id) return new Response("ok", { status: 200 });

  const chatId = chat.id as number;
  const userId = from.id as number;
  const isOwner = userId === cfg.ownerId;

  try {
    if (text.startsWith("/")) {
      const handled = await handleCommand(chatId, userId, isOwner, text);
      if (!handled) await handleText(chatId, userId, isOwner, text);
    } else {
      await handleText(chatId, userId, isOwner, text);
    }
  } catch (err) {
    console.error("unhandled error", err);
  }

  // Always 200 so Telegram doesn't retry-storm a failing update.
  return new Response("ok", { status: 200 });
});
