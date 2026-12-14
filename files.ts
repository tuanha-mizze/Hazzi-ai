// Pure functions only — no network, no Deno/Supabase APIs — so they run under
// `deno test` without any secrets or live services.

export interface CodeBlock {
  language: string; // "" when the fence had no language tag
  content: string;
  extension: string; // "txt" when the language is unknown or absent
}

const EXT_BY_LANG: Record<string, string> = {
  python: "py", py: "py",
  javascript: "js", js: "js",
  typescript: "ts", ts: "ts",
  json: "json",
  html: "html",
  css: "css",
  cpp: "cpp", "c++": "cpp",
  c: "c",
  csharp: "cs", "c#": "cs",
  java: "java",
  bash: "sh", sh: "sh", shell: "sh",
  sql: "sql",
  yaml: "yaml", yml: "yaml",
  xml: "xml",
  markdown: "md", md: "md",
  go: "go",
  rust: "rs",
  php: "php",
  ruby: "rb",
};

export const MAX_EXPORTABLE_BLOCKS = 5;
export const MAX_FILE_BYTES = 1_000_000;

const FENCE_RE = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;

export function extractCodeBlocks(
  text: string,
  maxBlocks = MAX_EXPORTABLE_BLOCKS,
): CodeBlock[] {
  const blocks: CodeBlock[] = [];
  for (const match of text.matchAll(FENCE_RE)) {
    if (blocks.length >= maxBlocks) break;
    const lang = match[1].trim().toLowerCase();
    const content = match[2];
    if (!content.trim()) continue;
    const extension = EXT_BY_LANG[lang] ?? "txt";
    blocks.push({ language: lang, content, extension });
  }
  return blocks;
}

export function buildFilename(index: number, block: CodeBlock): string {
  const base = /^[a-z0-9]+$/.test(block.language) ? block.language : "snippet";
  return index > 1
    ? `${base}_${index}.${block.extension}`
    : `${base}.${block.extension}`;
}

export function plainTextFile(text: string): { filename: string; data: Uint8Array } {
  const data = new TextEncoder().encode(text).slice(0, MAX_FILE_BYTES);
  return { filename: "reply.txt", data };
}

const TABLE_ROW_RE = /^\s*\|(.+)\|\s*$/;
const SEPARATOR_CELL_RE = /^\s*:?-{3,}:?\s*$/;

/** Finds the first markdown pipe table in text and returns its rows
 * (header included), or null if there is no table. */
export function parseMarkdownTable(text: string): string[][] | null {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const header = lines[i].match(TABLE_ROW_RE);
    if (!header || i + 1 >= lines.length) continue;
    const sepCells = lines[i + 1].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (sepCells.length === 0 || !sepCells.every((c) => SEPARATOR_CELL_RE.test(c))) continue;
    const rows: string[][] = [header[1].split("|").map((c) => c.trim())];
    for (let j = i + 2; j < lines.length; j++) {
      const m = lines[j].match(TABLE_ROW_RE);
      if (!m) break;
      rows.push(m[1].split("|").map((c) => c.trim()));
    }
    return rows;
  }
  return null;
}
