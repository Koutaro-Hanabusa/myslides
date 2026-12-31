import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { load } from "@slidev/parser/fs";
import { parseTimeString } from "@slidev/parser/utils";
import { parseSlideContent } from "./markdown.mjs";

/** decks.json の slug（`vite-plus-retro-v2/en` のような入れ子も含む）から slides.md を引く。 */
export function resolveDeck(root, slug) {
  const decksRoot = join(root, "apps/decks");
  const decks = JSON.parse(readFileSync(join(decksRoot, "decks.json"), "utf8"));
  if (!slug || !Object.hasOwn(decks, slug)) {
    const reason = slug ? `'${slug}' は登録されていません` : "スライド名を指定してください";
    throw new Error(`${reason}\n\n利用できるスライド:\n  ${Object.keys(decks).join("\n  ")}`);
  }
  const entry = join(decksRoot, decks[slug].file);
  return { entry, cwd: dirname(entry), publicDir: join(root, "apps/web/public") };
}

export async function loadDeck({ entry, cwd }) {
  const data = await load({ userRoot: cwd, roots: [cwd] }, entry, {}, "dev");
  const { title, duration } = data.headmatter;
  return {
    title: typeof title === "string" ? title : "Untitled",
    durationMs: duration ? parseTimeString(duration).seconds * 1000 : 0,
    slides: data.slides.map((slide) => ({
      frontmatter: { layout: "default", ...data.headmatter.defaults, ...slide.frontmatter },
      note: slide.note?.trim() ?? "",
      ...parseSlideContent(slide.content),
    })),
  };
}
