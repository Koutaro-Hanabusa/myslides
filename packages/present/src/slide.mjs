import { isAbsolute, join, relative } from "node:path";
import sharp from "sharp";
import { codeToTokens } from "shiki";
import { Canvas, hexToRgb, lineWidth, wrapRuns } from "./canvas.mjs";

const LINK = [66, 175, 250];
const CODE_THEME = "catppuccin-mocha";
const CODE_BG = [30, 30, 46];
const CODE_BAR = [24, 24, 37];
const CODE_LABEL = [127, 132, 156];
const MIN_FLEXIBLE_ROWS = 4;

const images = new Map();

/** 端末のセルは縦横比がおよそ 1:2 なので、1セルを縦2画素として縮小する。 */
async function loadImage(file, width, height, fit) {
  const key = `${file}:${width}x${height}:${fit}`;
  if (!images.has(key)) {
    if (images.size > 60) images.delete(images.keys().next().value);
    images.set(
      key,
      sharp(file)
        .rotate()
        .resize(width, height * 2, { fit })
        .ensureAlpha()
        .toColourspace("srgb")
        .raw()
        .toBuffer({ resolveWithObject: true })
        .then(({ data, info }) => {
          const rows = Math.ceil(info.height / 2);
          // 奇数行の画像は、最後の半セルを透明にしておく。
          const padded = Buffer.alloc(info.width * rows * 2 * 4);
          data.copy(padded);
          return { data: padded, width: info.width, height: rows };
        })
        .catch(() => undefined),
    );
  }
  return images.get(key);
}

function resolveAsset(publicDir, src) {
  if (!src?.startsWith("/")) return undefined;
  const file = join(publicDir, decodeURIComponent(src.split(/[?#]/)[0]));
  const path = relative(publicDir, file);
  return path.startsWith("..") || isAbsolute(path) ? undefined : file;
}

const isVisible = (block, clicks) =>
  (block.from === undefined || clicks >= block.from) &&
  (block.until === undefined || clicks < block.until);

/** 与えられた高さに合わせて縮められるブロックか。 */
const isFlexible = (block) =>
  ["image", "code"].includes(block.type) || Boolean(block.children?.some(isFlexible));

const isRow = ({ className }) =>
  /(^|\s)grid-cols-/.test(className) ||
  (/(^|\s)flex(\s|$)/.test(className) && !/(^|\s)flex-col(\s|$)/.test(className));

/** ブロックを { width, height, paint(canvas, x, y) } に変換する。 */
async function layout(block, width, height, context) {
  const box = await layoutContent(block, width, height, context);
  // 段階表示の前でも場所は確保し、表示時に周りが動かないようにする。
  return isVisible(block, context.clicks) ? box : { ...box, paint() {} };
}

async function layoutContent(block, width, height, context) {
  const { color, align } = context;
  switch (block.type) {
    case "text": {
      const runs = block.runs.map((run) => ({
        ...run,
        bold: run.bold || Boolean(block.level),
        color: run.link ? LINK : undefined,
        bg: run.code ? CODE_BG : undefined,
      }));
      return textBox(runs, width, color, align);
    }
    case "list": {
      const items = [];
      for (const item of block.items) {
        const indent = item.marker.length;
        const child = { type: "group", className: "", tight: true, children: item.children };
        const body = await layout(child, width - indent, height, { ...context, align: "left" });
        const visible = isVisible(item, context.clicks);
        items.push({
          width: body.width + indent,
          height: body.height,
          paint(canvas, x, y) {
            if (!visible) return;
            canvas.text(x, y, wrapRuns([{ text: item.marker }], indent)[0], color);
            body.paint(canvas, x + indent, y);
          },
        });
      }
      return stack(items, 0, "left");
    }
    case "quote": {
      const child = { type: "group", className: "", children: block.children };
      const body = await layout(child, width - 2, height, { ...context, align: "left" });
      return {
        width: body.width + 2,
        height: body.height,
        paint(canvas, x, y) {
          for (let row = 0; row < body.height; row++)
            canvas.text(x, y + row, [{ char: "▌", size: 1, style: {} }], CODE_LABEL);
          body.paint(canvas, x + 2, y);
        },
      };
    }
    case "code":
      return codeBox(block, width, height);
    case "table":
      return tableBox(block, width, color);
    case "rule":
      return textBox([{ text: "─".repeat(width) }], width, color, "left");
    case "placeholder": {
      const runs = [{ text: `▶ ${block.label}`, bold: true }];
      if (block.url) runs.push({ text: `\n${block.url}`, color: LINK });
      else runs.push({ text: "\n（ブラウザで操作できるデモです）" });
      return textBox(runs, width, color, align);
    }
    case "image": {
      const file = resolveAsset(context.publicDir, block.src);
      const image = file && (await loadImage(file, width, Math.max(height, 1), "inside"));
      if (!image) return textBox([{ text: `[画像: ${block.alt}]` }], width, color, align);
      return { ...image, paint: (canvas, x, y) => canvas.image(x, y, image) };
    }
    case "group":
      return groupBox(block, width, height, context);
    default:
      throw new Error(`未対応のブロックです: ${block.type}`);
  }
}

function textBox(runs, width, color, align) {
  const lines = wrapRuns(runs, width);
  const used = Math.max(...lines.map(lineWidth));
  return {
    width: used,
    height: lines.length,
    paint(canvas, x, y) {
      for (const [row, line] of lines.entries()) {
        const offset = align === "center" ? (used - lineWidth(line)) >> 1 : 0;
        canvas.text(x + offset, y + row, line, color);
      }
    },
  };
}

function stack(boxes, gap, align) {
  const width = Math.max(0, ...boxes.map((box) => box.width));
  return {
    width,
    height: boxes.reduce((sum, box) => sum + box.height, 0) + gap * Math.max(0, boxes.length - 1),
    paint(canvas, x, y) {
      for (const box of boxes) {
        box.paint(canvas, x + (align === "center" ? (width - box.width) >> 1 : 0), y);
        y += box.height + gap;
      }
    },
  };
}

async function groupBox(block, width, height, context) {
  const { children, className, tag } = block;
  const align = /(^|\s)text-left(\s|$)/.test(className) ? "left" : context.align;
  const inner = { ...context, align };
  if (/(^|\s)image-stack(\s|$)/.test(className)) {
    const layers = await Promise.all(children.map((child) => layout(child, width, height, inner)));
    const size = {
      width: Math.max(0, ...layers.map((layer) => layer.width)),
      height: Math.max(0, ...layers.map((layer) => layer.height)),
    };
    return {
      ...size,
      paint(canvas, x, y) {
        for (const layer of layers)
          layer.paint(
            canvas,
            x + ((size.width - layer.width) >> 1),
            y + ((size.height - layer.height) >> 1),
          );
      },
    };
  }
  if (isRow(block) && children.length > 1) return rowBox(children, width, height, inner);
  if (tag === "CodePanel" && block.language)
    for (const child of children) if (child.type === "code") child.label = block.language;

  // 文字を先に配置し、残った高さを画像とコードで分け合う。
  const gap = block.tight ? 0 : 1;
  const flexible = children.filter(isFlexible);
  const boxes = new Map();
  let remaining = height - gap * Math.max(0, children.length - 1);
  for (const child of children) {
    if (isFlexible(child)) continue;
    const box = await layout(child, width, height, inner);
    boxes.set(child, box);
    remaining -= box.height;
  }
  for (const [index, child] of flexible.entries()) {
    const share = Math.max(MIN_FLEXIBLE_ROWS, Math.floor(remaining / (flexible.length - index)));
    const box = await layout(child, width, share, inner);
    boxes.set(child, box);
    remaining -= box.height;
  }
  return stack(
    children.map((child) => boxes.get(child)),
    gap,
    align,
  );
}

async function rowBox(children, width, height, context) {
  const gap = 3;
  const available = width - gap * (children.length - 1);
  // 折り返さずに収まる列は内容の幅だけ使い、余りを残りの列に回す。
  const share = Math.floor(available / children.length);
  const boxes = await Promise.all(children.map((child) => layout(child, share, height, context)));
  const narrow = boxes.filter((box) => box.width < share);
  if (narrow.length && narrow.length < boxes.length) {
    const rest = available - narrow.reduce((sum, box) => sum + box.width, 0);
    const wider = Math.floor(rest / (boxes.length - narrow.length));
    for (const [index, box] of boxes.entries())
      if (box.width >= share) boxes[index] = await layout(children[index], wider, height, context);
  }
  const size = Math.max(...boxes.map((box) => box.height));
  return {
    width: boxes.reduce((sum, box) => sum + box.width, 0) + gap * (boxes.length - 1),
    height: size,
    paint(canvas, x, y) {
      for (const box of boxes) {
        box.paint(canvas, x, y + ((size - box.height) >> 1));
        x += box.width + gap;
      }
    },
  };
}

async function codeBox({ code, language, label }, width, height) {
  const highlight = (lang) => codeToTokens(code, { lang, theme: CODE_THEME });
  const { tokens } = await highlight(language).catch(() => highlight("text"));
  const inner = width - 4;
  const lines = tokens.flatMap((line) =>
    wrapRuns(
      line.map((token) => ({
        text: token.content.replaceAll("\t", "  "),
        color: hexToRgb(token.color),
      })),
      inner,
    ),
  );
  const title = label && label !== "text" ? 1 : 0;
  const used = Math.min(width, Math.max(...lines.map(lineWidth), label?.length ?? 0) + 4);
  const rows = Math.max(1, Math.min(lines.length, height - title - 2));
  const visible = lines.slice(0, rows);
  if (rows < lines.length) visible[rows - 1] = wrapRuns([{ text: "…" }], inner)[0];
  return {
    width: used,
    height: rows + title + 2,
    paint(canvas, x, y) {
      canvas.fill(x, y, used, rows + title + 2, CODE_BG);
      if (title) {
        canvas.fill(x, y, used, 1, CODE_BAR);
        canvas.text(x + 2, y, wrapRuns([{ text: label.toUpperCase() }], inner)[0], CODE_LABEL);
      }
      for (const [row, line] of visible.entries())
        canvas.text(x + 2, y + title + 1 + row, line, [205, 214, 244]);
    },
  };
}

function tableBox({ rows }, width, color) {
  const columns = Math.max(...rows.map((row) => row.length));
  const natural = Array.from({ length: columns }, (_, i) =>
    Math.max(1, ...rows.map((row) => Math.max(...wrapRuns(row[i] ?? [], Infinity).map(lineWidth)))),
  );
  const total = natural.reduce((sum, size) => sum + size, 0);
  const available = width - 3 * (columns - 1);
  const widths = natural.map((size) =>
    total <= available ? size : Math.max(2, Math.floor((size / total) * available)),
  );
  const used = widths.reduce((sum, size) => sum + size, 0) + 3 * (columns - 1);
  const cells = rows.map((row, index) =>
    widths.map((size, i) =>
      wrapRuns(
        (row[i] ?? []).map((run) => ({
          ...run,
          bold: run.bold || index === 0,
          color: run.link ? LINK : undefined,
        })),
        size,
      ),
    ),
  );
  const heights = cells.map((row) => Math.max(...row.map((lines) => lines.length)));
  return {
    width: used,
    height: heights.reduce((sum, size) => sum + size, 0) + rows.length - 1,
    paint(canvas, x, y) {
      for (const [index, row] of cells.entries()) {
        let left = x;
        for (const [i, lines] of row.entries()) {
          for (const [offset, line] of lines.entries()) canvas.text(left, y + offset, line, color);
          left += widths[i] + 3;
        }
        y += heights[index];
        if (index < cells.length - 1)
          canvas.text(x, y++, wrapRuns([{ text: "─".repeat(used) }], used)[0], CODE_LABEL);
      }
    },
  };
}

/** スライドをレイアウトに従って描画し、端末用の行と、入りきらなかったかどうかを返す。 */
export async function renderSlide(slide, { width, height, clicks = 0, publicDir }) {
  const { frontmatter, slots } = slide;
  const { layout: name, background, backgroundColor, contentStyle, contentClass } = frontmatter;
  const canvas = new Canvas(width, height, hexToRgb(backgroundColor) ?? [25, 25, 25]);
  const file = resolveAsset(publicDir, background);
  const backdrop = file && (await loadImage(file, width, height, "fill"));
  if (backdrop) canvas.image(0, 0, backdrop);

  const styleColor = contentStyle?.match(/(?:^|[;\s])color:\s*([^;]+)/)?.[1].trim();
  const context = {
    clicks,
    publicDir,
    color: hexToRgb(styleColor) ?? hexToRgb(frontmatter.color) ?? [255, 255, 255],
    align:
      ["cover", "content", "split", "profile"].includes(name) ||
      /text-align:\s*left/.test(contentStyle ?? "") ||
      /(^|\s)text-left(\s|$)/.test(contentClass ?? "")
        ? "left"
        : "center",
  };
  const marginX = Math.max(1, Math.round(width * 0.05));
  const marginY = height > 14 ? Math.max(1, Math.round(height * 0.06)) : 0;
  const inner = {
    width: Math.max(1, width - marginX * 2),
    height: Math.max(1, height - marginY * 2),
  };
  const group = (children, className = "") => ({ type: "group", className, children });
  const side = { profile: "photo", split: "right" }[name];
  let content = group(slots.default);
  if (side && slots[side]?.length) {
    const columns = [group(slots.default), group(slots[side])];
    content = group(name === "profile" ? columns.reverse() : columns, "flex");
  }
  const box = await layout(content, inner.width, inner.height, context);
  const x = context.align === "center" || side ? (width - box.width) >> 1 : marginX;
  const y = Math.max(marginY, (height - box.height) >> 1);
  box.paint(canvas, x, y);
  return { lines: canvas.toLines(), clipped: box.height > height - y };
}
