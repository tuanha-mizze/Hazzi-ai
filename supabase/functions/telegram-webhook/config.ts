function required(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`missing required env var: ${name}`);
  return value;
}

function int(name: string, fallback: number, minimum = 1): number {
  const raw = Deno.env.get(name)?.trim();
  const value = raw ? parseInt(raw, 10) : fallback;
  if (!Number.isFinite(value) || value < minimum) {
    throw new Error(`${name} must be a number >= ${minimum}, got ${raw}`);
  }
  return value;
}

export interface Config {
  telegramToken: string;
  ownerId: number;
  webhookSecret: string;
  groqApiKey: string;
  groqModel: string;
  supabaseUrl: string;
  supabaseServiceKey: string;
  defaultDailyTokens: number;
  maxReplyTokens: number;
  historyTurns: number;
  maxInputChars: number;
  systemPrompt: string;
}

export function loadConfig(): Config {
  return {
    telegramToken: required("TELEGRAM_TOKEN"),
    ownerId: parseInt(required("OWNER_ID"), 10),
    webhookSecret: required("TELEGRAM_WEBHOOK_SECRET"),
    groqApiKey: required("GROQ_API_KEY"),
    groqModel: Deno.env.get("GROQ_MODEL")?.trim() || "llama-3.3-70b-versatile",
    supabaseUrl: required("SUPABASE_URL"),
    supabaseServiceKey: required("SUPABASE_SERVICE_ROLE_KEY"),
    defaultDailyTokens: int("DEFAULT_DAILY_TOKENS", 20000),
    maxReplyTokens: int("MAX_REPLY_TOKENS", 1024),
    historyTurns: int("HISTORY_TURNS", 10),
    maxInputChars: int("MAX_INPUT_CHARS", 4000),
    systemPrompt: Deno.env.get("SYSTEM_PROMPT")?.trim() ?? "",
  };
}
