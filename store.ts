import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function isBanned(db: SupabaseClient, userId: number): Promise<boolean> {
  const { data } = await db.from("bot_users").select("banned").eq("user_id", userId).maybeSingle();
  return Boolean(data?.banned);
}

export async function setBanned(db: SupabaseClient, userId: number, banned: boolean): Promise<void> {
  const { error } = await db.from("bot_users").upsert({ user_id: userId, banned });
  if (error) throw error;
}

export async function dailyLimit(db: SupabaseClient, userId: number, fallback: number): Promise<number> {
  const { data } = await db.from("bot_users").select("daily_limit").eq("user_id", userId).maybeSingle();
  return data?.daily_limit ?? fallback;
}

export async function setLimit(db: SupabaseClient, userId: number, limit: number): Promise<void> {
  const { error } = await db.from("bot_users").upsert({ user_id: userId, daily_limit: limit });
  if (error) throw error;
}

export async function usedToday(db: SupabaseClient, userId: number): Promise<number> {
  const { data } = await db
    .from("bot_usage")
    .select("tokens")
    .eq("user_id", userId)
    .eq("day", todayUtc())
    .maybeSingle();
  return data?.tokens ?? 0;
}

export async function addUsage(db: SupabaseClient, userId: number, tokens: number): Promise<void> {
  const day = todayUtc();
  const current = await usedToday(db, userId);
  const { error } = await db
    .from("bot_usage")
    .upsert({ user_id: userId, day, tokens: current + tokens });
  if (error) throw error;
}

export interface Turn {
  role: "user" | "assistant";
  content: string;
}

export async function history(db: SupabaseClient, userId: number, maxMessages: number): Promise<Turn[]> {
  const { data } = await db
    .from("bot_history")
    .select("role, content")
    .eq("user_id", userId)
    .order("id", { ascending: false })
    .limit(maxMessages);
  return (data ?? []).reverse() as Turn[];
}

export async function addExchange(
  db: SupabaseClient,
  userId: number,
  userText: string,
  botText: string,
  keepMessages: number,
): Promise<void> {
  const { error: insertError } = await db.from("bot_history").insert([
    { user_id: userId, role: "user", content: userText },
    { user_id: userId, role: "assistant", content: botText },
  ]);
  if (insertError) throw insertError;

  // Trim to the last keepMessages rows for this user.
  const { data: keepRows } = await db
    .from("bot_history")
    .select("id")
    .eq("user_id", userId)
    .order("id", { ascending: false })
    .limit(keepMessages);
  const keepIds = (keepRows ?? []).map((r: { id: number }) => r.id);
  if (keepIds.length > 0) {
    await db.from("bot_history").delete().eq("user_id", userId).not("id", "in", `(${keepIds.join(",")})`);
  }
}

export async function clearHistory(db: SupabaseClient, userId: number): Promise<void> {
  const { error } = await db.from("bot_history").delete().eq("user_id", userId);
  if (error) throw error;
}

export async function setLastReply(db: SupabaseClient, userId: number, text: string): Promise<void> {
  const { error } = await db.from("bot_last_reply").upsert({ user_id: userId, content: text });
  if (error) throw error;
}

export async function getLastReply(db: SupabaseClient, userId: number): Promise<string | null> {
  const { data } = await db.from("bot_last_reply").select("content").eq("user_id", userId).maybeSingle();
  return data?.content ?? null;
}

/** Telegram caps a single message at 4096 chars; split on newlines where possible. */
export function splitText(text: string, size = 4000): string[] {
  if (size < 1) throw new Error("size must be positive");
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf("\n", size);
    if (cut <= 0) cut = size;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  if (rest) chunks.push(rest);
  return chunks;
}
