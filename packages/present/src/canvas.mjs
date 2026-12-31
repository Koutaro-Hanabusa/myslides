import stringWidth from "string-width";

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
// 行頭に置かない文字と、行末に置かない文字（簡易的な禁則処理）。
const NOT_AT_START =
  /^[、。，．・：；？！ー）」』】〕〉》,.:;?!)\]}…ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/;
const NOT_AT_END = /^[（「『【〔〈《([{]/;

export const mix = (a, b, ratio = 0.5) => a.map((value, i) => value + (b[i] - value) * ratio);

export function hexToRgb(color) {
  const named = { black: "000000", white: "ffffff" }[color];
  let hex = named ?? color?.match(/^#([\da-f]{3}|[\da-f]{6})\b/i)?.[1];
  if (!hex) return undefined;
  if (hex.length === 3) hex = hex.replace(/./g, "$&$&");
  return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** 背景と文字色が近すぎるときは、読める方の白か黒にする。 */
function readable(fg, bg) {
  if (contrast(fg, bg) >= 2.5) return fg;
  return luminance(bg) > 0.18 ? [0, 0, 0] : [255, 255, 255];
}

/** 装飾付きの文字列を幅に収まる行へ折り返す。日本語は文字間でも改行する。 */
export function wrapRuns(runs, width) {
  const lines = [[]];
  let line = lines[0];
  let used = 0;
  const newLine = () => {
    line = [];
    lines.push(line);
    used = 0;
  };
  for (const { text, ...style } of runs) {
    for (const { segment } of segmenter.segment(text)) {
      if (segment === "\n") {
        newLine();
        continue;
      }
      const size = stringWidth(segment);
      if (!size) continue;
      if (used + size > width && line.length) {
        const rest = segment === " " ? [] : line.splice(breakPoint(line, segment));
        while (line.at(-1)?.char === " ") line.pop();
        newLine();
        line.push(...rest);
        used = rest.reduce((sum, cell) => sum + cell.size, 0);
        if (segment === " ") continue;
      }
      line.push({ char: segment, size, style });
      used += size;
    }
  }
  return lines;
}

function breakPoint(line, next) {
  for (let at = line.length; at > 0; at--) {
    const before = line[at - 1];
    const after = line[at]?.char ?? next;
    if (before.char === " ") return at;
    const wide = before.size === 2 || (line[at]?.size ?? stringWidth(next)) === 2;
    if (wide && !NOT_AT_START.test(after) && !NOT_AT_END.test(before.char)) return at;
  }
  return line.length;
}

export const lineWidth = (line) => line.reduce((sum, cell) => sum + cell.size, 0);

/** 1セルに上下2画素を持つ描画面。文字はその上に重ねる。 */
export class Canvas {
  constructor(width, height, color) {
    this.width = width;
    this.height = height;
    this.cells = Array.from({ length: width * height }, () => ({ top: color, bottom: color }));
  }

  at(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return undefined;
    return this.cells[y * this.width + x];
  }

  fill(x, y, width, height, color, alpha = 1) {
    for (let row = y; row < y + height; row++)
      for (let column = x; column < x + width; column++) {
        const cell = this.at(column, row);
        if (!cell) continue;
        cell.top = mix(cell.top, color, alpha);
        cell.bottom = mix(cell.bottom, color, alpha);
      }
  }

  /** data は幅 width、高さ height * 2 の RGBA。 */
  image(x, y, { data, width, height }) {
    for (let row = 0; row < height * 2; row++)
      for (let column = 0; column < width; column++) {
        const cell = this.at(x + column, y + (row >> 1));
        if (!cell) continue;
        const i = (row * width + column) * 4;
        const half = row % 2 ? "bottom" : "top";
        cell[half] = mix(cell[half], [data[i], data[i + 1], data[i + 2]], data[i + 3] / 255);
      }
  }

  text(x, y, line, color) {
    for (const { char, size, style } of line) {
      const cell = this.at(x, y);
      if (cell && this.at(x + size - 1, y)) {
        const bg = style.bg ?? mix(cell.top, cell.bottom);
        const fg = readable(style.color ?? color, bg);
        this.cells[y * this.width + x] = { char, fg, top: bg, bottom: bg, style };
        if (size === 2) this.cells[y * this.width + x + 1] = { skip: true, top: bg, bottom: bg };
      }
      x += size;
    }
  }

  /** 端末にそのまま出せる、行ごとの ANSI 文字列。 */
  toLines() {
    const lines = [];
    for (let y = 0; y < this.height; y++) {
      let output = "";
      let active = "";
      for (let x = 0; x < this.width; x++) {
        const cell = this.at(x, y);
        if (cell.skip) continue;
        const top = cell.top.map(Math.round).join(";");
        const bottom = cell.bottom.map(Math.round).join(";");
        let codes = `48;2;${bottom}`;
        let char = cell.char;
        if (char) {
          codes += `;38;2;${cell.fg.map(Math.round).join(";")}`;
          if (cell.style.bold) codes += ";1";
          if (cell.style.italic) codes += ";3";
          if (cell.style.link) codes += ";4";
          if (cell.style.strike) codes += ";9";
        } else if (top === bottom) char = " ";
        else {
          char = "▀";
          codes += `;38;2;${top}`;
        }
        if (codes !== active) {
          output += `\u001b[0;${codes}m`;
          active = codes;
        }
        output += char;
      }
      lines.push(`${output}\u001b[0m`);
    }
    return lines;
  }
}
