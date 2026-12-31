import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: true, linkify: false });
const ATTRS = /^\s*\{[^{}]*\}/;

/** Slidev の1枚分の Markdown を、描画用のブロックと v-click の段階数に変換する。 */
export function parseSlideContent(content) {
  const steps = { auto: 0, total: 0 };
  const slots = { default: [] };
  let slot = "default";
  let lines = [];
  const flush = () => {
    (slots[slot] ??= []).push(...parseBlocks(lines, steps));
    lines = [];
  };
  for (const { line, code } of classifyLines(content)) {
    const name = !code && line.match(/^::([\w-]+)::\s*$/)?.[1];
    if (name) {
      flush();
      slot = name;
    } else lines.push(line);
  }
  flush();
  return { slots, clicks: steps.total };
}

function* classifyLines(source) {
  let fence;
  for (const line of source.split(/\r?\n/)) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    const code = Boolean(fence || marker);
    if (fence) {
      if (marker?.startsWith(fence)) fence = undefined;
    } else fence = marker;
    yield { line, code };
  }
}

/** 行単位のコンポーネントタグを入れ子のグループにし、その間を通常の Markdown として読む。 */
function parseBlocks(lines, steps) {
  const root = { type: "group", tag: "", className: "", children: [] };
  const stack = [root];
  let pending = [];
  const flush = () => {
    const parent = stack.at(-1);
    const blocks = tokensToBlocks(markdown.parse(pending.join("\n"), {}), steps);
    if (parent.tag === "v-clicks")
      for (const block of blocks) {
        if (block.type === "list") for (const item of block.items) addStep(item, steps);
        else addStep(block, steps);
      }
    parent.children.push(...blocks);
    pending = [];
  };
  for (const { line, code } of classifyLines(lines.join("\n"))) {
    const tag = !code && line.match(/^\s*<(\/?)([A-Z][\w]*|v-clicks?)\b([^>]*?)(\/?)>\s*$/);
    if (!tag) {
      pending.push(line);
      continue;
    }
    flush();
    const [, closing, name, source, selfClosing] = tag;
    if (closing) {
      const index = stack.findLastIndex((group) => group.tag === name);
      if (index > 0) stack.length = index;
      continue;
    }
    const attrs = parseAttrs(source);
    if (selfClosing) {
      stack.at(-1).children.push({
        type: "placeholder",
        label: attrs.title || name,
        url: attrs.src ?? "",
      });
      continue;
    }
    const group = { type: "group", tag: name, className: attrs.class ?? "", children: [] };
    if (attrs.language) group.language = attrs.language;
    if (name === "v-click") addStep(group, steps, attrs.at);
    stack.at(-1).children.push(group);
    stack.push(group);
  }
  flush();
  return root.children;
}

function parseAttrs(source) {
  const attrs = {};
  for (const [, name, value] of source.matchAll(/([\w:.-]+)(?:="([^"]*)")?/g))
    attrs[name] = value ?? "";
  return attrs;
}

function addStep(target, steps, at) {
  const step = Number(at) || steps.auto + 1;
  steps.auto = Math.max(steps.auto, step);
  steps.total = Math.max(steps.total, step);
  target.from = step;
}

function tokensToBlocks(tokens, steps) {
  let index = 0;
  function until(close) {
    const blocks = [];
    while (index < tokens.length) {
      const token = tokens[index++];
      if (token.type === close) break;
      switch (token.type) {
        case "heading_open":
          blocks.push(...inlineBlocks(tokens[index], steps, { level: Number(token.tag[1]) }));
          index += 2;
          break;
        case "paragraph_open":
          blocks.push(...inlineBlocks(tokens[index], steps));
          index += 2;
          break;
        case "bullet_list_open":
        case "ordered_list_open": {
          const ordered = token.type === "ordered_list_open";
          let number = Number(token.attrGet("start") ?? 1);
          const items = [];
          while (tokens[index].type === "list_item_open") {
            index++;
            items.push({
              marker: ordered ? `${number++}. ` : "• ",
              children: until("list_item_close"),
            });
          }
          index++;
          blocks.push({ type: "list", items });
          break;
        }
        case "blockquote_open":
          blocks.push({ type: "quote", children: until("blockquote_close") });
          break;
        case "fence":
        case "code_block":
          blocks.push({
            type: "code",
            language: token.info.trim().split(/[\s{]/)[0] || "text",
            code: token.content.replace(/\n$/, ""),
          });
          break;
        case "table_open": {
          const rows = [];
          while (tokens[index].type !== "table_close") {
            const cell = tokens[index++];
            if (cell.type === "tr_open") rows.push([]);
            else if (cell.type === "inline") rows.at(-1).push(parseInline(cell.children));
          }
          index++;
          blocks.push({ type: "table", rows });
          break;
        }
        case "hr":
          blocks.push({ type: "rule" });
          break;
      }
    }
    return blocks;
  }
  return until();
}

/** 段落中の画像は独立したブロックに分ける。 */
function inlineBlocks(token, steps, props = {}) {
  const blocks = [];
  let children = [];
  const flush = () => {
    const runs = parseInline(children);
    if (runs.some((run) => run.text.trim())) blocks.push({ type: "text", runs, ...props });
    children = [];
  };
  for (let i = 0; i < token.children.length; i++) {
    const child = token.children[i];
    if (child.type !== "image") {
      children.push(child);
      continue;
    }
    flush();
    const image = { type: "image", src: child.attrGet("src"), alt: child.content };
    const next = token.children[i + 1];
    const source = next?.type === "text" && next.content.match(ATTRS)?.[0];
    if (source) {
      next.content = next.content.slice(source.length);
      const attrs = parseAttrs(source);
      for (const [name, value] of Object.entries(attrs)) {
        if (!/^v-click(\.|$)/.test(name)) continue;
        addStep(image, steps, value);
        if (name.includes(".hide")) {
          image.until = image.from;
          delete image.from;
        }
      }
    }
    blocks.push(image);
  }
  flush();
  return blocks;
}

function parseInline(tokens) {
  const runs = [];
  const style = {};
  let previous;
  for (const token of tokens) {
    const { type } = token;
    if (type === "text") {
      let text = token.content;
      // リンク等の直後と行全体の `{class="..."}` は MDC の属性なので表示しない。
      const attached = /_close$|^code_inline$|^softbreak$/.test(previous ?? "softbreak");
      const attrs = attached && text.match(ATTRS)?.[0];
      if (attrs) text = text.slice(attrs.length);
      if (text) runs.push({ text, ...style });
    } else if (type === "code_inline") runs.push({ text: token.content, ...style, code: true });
    else if (type === "softbreak") runs.push({ text: " ", ...style });
    else if (type === "hardbreak") runs.push({ text: "\n" });
    else if (type === "html_inline") {
      if (/^<br\s*\/?>$/i.test(token.content)) runs.push({ text: "\n" });
    } else {
      const name = { strong: "bold", em: "italic", s: "strike", link: "link" }[
        type.replace(/_(open|close)$/, "")
      ];
      if (name) style[name] = type.endsWith("_open");
    }
    previous = type;
  }
  return runs;
}
