import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { load } from "@slidev/parser/fs";
import { parseTimeString } from "@slidev/parser/utils";

/** decks.json の slug（`vite-plus-retro-v2/en` のような入れ子も含む）から slides.md を引く。 */
export function resolveDeck(root, slug) {
  const decksRoot = join(root, "apps/decks");
  const decks = JSON.parse(readFileSync(join(decksRoot, "decks.json"), "utf8"));
  if (!slug || !Object.hasOwn(decks, slug)) {
    const reason = slug ? `'${slug}' は登録されていません` : "スライド名を指定してください";
    throw new Error(`${reason}\n\n利用できるスライド:\n  ${Object.keys(decks).join("\n  ")}`);
  }
  const entry = join(decksRoot, decks[slug].file);
  return { slug, entry, cwd: dirname(entry) };
}

/** Markdown をターミナルで読めるプレーンテキストにする。コードフェンスの中身は変更しない。 */
export function toPlainText(markdown) {
  let fence = "";
  const lines = [];
  for (const line of markdown.split(/\r?\n/)) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (marker?.startsWith(fence)) fence = "";
      else lines.push(`  ${line}`);
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    // 名前付きスロットと、直前の要素に付くMDC属性だけの行は表示しない。
    if (/^\s*(::[\w-]+::|\{[^{}]*\})\s*$/.test(line)) continue;
    // インラインコード内の `<head>` などをHTMLタグとして消さないよう、分割して処理する。
    lines.push(
      line
        .split(/(`[^`]+`)/)
        .map((part, index) => (index % 2 ? part.slice(1, -1) : stripInline(part)))
        .join("")
        .replace(/^#{1,6}\s+/, "")
        // 長い日本語は1語として折り返されるため、行頭記号だけが前の行に残らないようつなぐ。
        .replace(/^(\s*(?:[-*+]|\d+\.)) +/, "$1\u00a0")
        .trimEnd(),
    );
  }
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function stripInline(text) {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)(\{[^}]*\})?/g, "[画像: $1]")
    .replace(/\[([^\]]+)\]\([^)]*\)(\{[^}]*\})?/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/(\*\*|__)(.+?)\1/g, "$2");
}

export async function loadDeck({ entry, cwd }) {
  const data = await load({ userRoot: cwd, roots: [cwd] }, entry, {}, "dev");
  const { title, duration } = data.headmatter;
  return {
    title: typeof title === "string" ? title : "Untitled",
    durationMs: duration ? parseTimeString(duration).seconds * 1000 : 0,
    slides: data.slides.map((slide) => ({
      body: toPlainText(slide.content.replace(/<!--[\s\S]*?-->\s*$/, "")),
      note: slide.note?.trim() ?? "",
    })),
  };
}
