import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";
import stringWidth from "string-width";
import { renderToString } from "@vue-tui/runtime";
import { h, shallowRef } from "vue";
import { test } from "vite-plus/test";
import { App } from "./app.mjs";
import { loadDeck, resolveDeck } from "./deck.mjs";
import { parseSlideContent } from "./markdown.mjs";
import { createSession, elapsedMs, formatTime } from "./session.mjs";
import { renderSlide } from "./slide.mjs";

const root = resolve(import.meta.dirname, "../../..");

/** Slidev の nav 共有状態と、応答が遅いブラウザを模したサーバー。totals は各ページの v-click 数。 */
async function startFakeSlidev(totals, delay = 20) {
  const visited = [];
  let socket;
  const send = (data) => {
    const body = Buffer.from(
      JSON.stringify({
        type: "custom",
        event: "vue-server-ref",
        data: { key: "nav", source: "browser", data },
      }),
    );
    socket.write(
      Buffer.concat([Buffer.from([0x81, 126, body.length >> 8, body.length & 255]), body]),
    );
  };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { data } = JSON.parse(body);
    res.end();
    const clicksTotal = totals[data.page - 1];
    const clicks = Math.min(data.clicks, clicksTotal);
    visited.push(`${data.page}.${clicks}`);
    setTimeout(() => send({ ...data, clicks, clicksTotal }), delay);
  });
  const connected = new Promise((done) => {
    server.on("upgrade", (req, stream) => {
      const accept = createHash("sha1")
        .update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest("base64");
      stream.on("error", () => {});
      stream.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: vite-hmr\r\n\r\n`,
      );
      socket = stream;
      done();
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    connected,
    visited,
    close() {
      socket?.destroy();
      server.closeAllConnections();
      server.close();
    },
  };
}

test("rapid key presses walk through every click step in both directions", async () => {
  const slidev = await startFakeSlidev([0, 2, 0]);
  const session = createSession({ url: slidev.url, getTotal: () => 3, getClicks: () => 0 });
  try {
    await slidev.connected;
    await Promise.all(Array.from({ length: 6 }, () => session.next()));
    assert.deepEqual(slidev.visited, ["2.0", "2.1", "2.2", "3.0"]);
    slidev.visited.length = 0;
    await Promise.all(Array.from({ length: 6 }, () => session.prev()));
    assert.deepEqual(slidev.visited, ["2.2", "2.1", "2.0", "1.0"]);
  } finally {
    session.close();
    slidev.close();
  }
});

test("a failed request leaves the current page unchanged", async () => {
  const session = createSession({
    url: "http://127.0.0.1:1/",
    getTotal: () => 3,
    getClicks: () => 0,
  });
  try {
    await session.next();
    assert.equal(session.state.page, 1);
  } finally {
    session.close();
  }
});

test("timer keeps elapsed time across a pause", () => {
  assert.equal(elapsedMs({ status: "stopped", startedAt: 0 }, 5000), 0);
  assert.equal(elapsedMs({ status: "running", startedAt: 1000 }, 5000), 4000);
  assert.equal(elapsedMs({ status: "paused", startedAt: 1000, pausedAt: 3000 }, 9000), 2000);
  assert.equal(formatTime(3_661_000), "61:01");
  assert.equal(formatTime(-5000), "-00:05");
});

const publicDir = join(root, "apps/web/public");
const plain = (lines) => stripVTControlCharacters(lines.join("\n"));
const render = (content, { frontmatter = {}, ...options } = {}) =>
  renderSlide(
    { frontmatter: { layout: "content", ...frontmatter }, ...parseSlideContent(content) },
    { width: 60, height: 20, publicDir, ...options },
  );

test("without a browser, v-click steps come from the Markdown", async () => {
  const clicks = [0, 2, 0];
  const session = createSession({ getTotal: () => 3, getClicks: (page) => clicks[page - 1] });
  const visited = [];
  for (const step of ["next", "next", "next", "next", "next", "prev"]) {
    await session[step]();
    visited.push(`${session.state.page}.${session.state.clicks}`);
  }
  assert.deepEqual(visited, ["2.0", "2.1", "2.2", "3.0", "3.0", "2.2"]);
});

test("Slidev Markdown is drawn without markup or MDC attributes", async () => {
  const { lines } = await render(
    '# 見出し<br>二行目\n\n- **太字** [リンク](https://example.com){class="x"} `<head>`\n{class="y"}\n\n```ts\nconst a = "<b>";\n```\n\n| A | B |\n| - | - |\n| 1 | 2 |',
  );
  const screen = plain(lines);
  for (const expected of ["見出し", "二行目", "• 太字 リンク <head>", 'const a = "<b>";', "A   B"])
    assert(screen.includes(expected), `${expected}\n${screen}`);
  assert.doesNotMatch(screen, /class=|\*\*|```/);
});

test("every line fills the width exactly, including wrapped Japanese", async () => {
  const { lines } = await render("- 選択肢が多く、新たな出会いがある。オプションも優秀", {
    width: 24,
  });
  for (const line of lines) assert.equal(stringWidth(line), 24);
  assert.doesNotMatch(plain(lines), /^\s*[、。]/m);
});

test("v-click reveals and hides content without moving the rest", async () => {
  const content = "<v-clicks>\n\n- 一つ目\n- 二つ目\n\n</v-clicks>\n\n最後の行";
  assert.equal(parseSlideContent(content).clicks, 2);
  const [first, last] = await Promise.all(
    [1, 2].map(async (clicks) => plain((await render(content, { clicks })).lines).split("\n")),
  );
  const row = (lines, text) => lines.findIndex((line) => line.includes(text));
  assert.equal(row(first, "二つ目"), -1);
  assert(row(last, "二つ目") > 0);
  assert.equal(row(first, "最後の行"), row(last, "最後の行"));

  const images = parseSlideContent('![a](/a.png){v-click.hide="1"}\n\n![b](/b.png){v-click="1"}');
  assert.deepEqual(
    images.slots.default.map(({ from, until }) => [from, until]),
    [
      [undefined, 1],
      [1, undefined],
    ],
  );
});

test("text stays readable when its color matches the background", async () => {
  const { lines } = await render("本文", { frontmatter: { backgroundColor: "#fff" } });
  assert(lines.some((line) => line.includes("38;2;0;0;0") && line.includes("本")));
});

test("every registered deck renders inside a normal terminal", { timeout: 60_000 }, async () => {
  const decks = JSON.parse(await readFile(join(root, "apps/decks/decks.json"), "utf8"));
  for (const slug of Object.keys(decks)) {
    const { slides } = await loadDeck(resolveDeck(root, slug));
    assert.equal(slides.length, decks[slug].count);
    for (const [index, slide] of slides.entries()) {
      const { lines, clipped } = await renderSlide(slide, {
        width: 120,
        height: 34,
        clicks: slide.clicks,
        publicDir,
      });
      assert.equal(lines.length, 34);
      assert.equal(clipped, false, `${slug}/${index + 1}`);
    }
  }
});

test("notes, duration and hidden slides follow Slidev's own parser", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "myslides-present-"));
  try {
    const entry = join(cwd, "slides.md");
    await writeFile(
      entry,
      "---\ntitle: Talk\nduration: 5min\n---\n\n# One\n\n<!-- ひとこと -->\n\n---\nhide: true\n---\n\n# Hidden\n\n---\n\n# Two\n",
    );
    const deck = await loadDeck({ entry, cwd });
    assert.equal(deck.durationMs, 300_000);
    assert.deepEqual(
      deck.slides.map(({ slots, note }) => [slots.default[0].runs[0].text, note]),
      [
        ["One", "ひとこと"],
        ["Two", ""],
      ],
    );
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});

test("registered decks resolve, including nested slugs", () => {
  assert.match(resolveDeck(root, "vite-plus-retro-v2/en").cwd, /vite-plus-retro-v2-en$/);
  assert.throws(() => resolveDeck(root, "missing"), /登録されていません/);
});

test("the app starts on the slide with only a page number around it", () => {
  const deck = shallowRef({
    title: "Talk",
    durationMs: 0,
    slides: [1, 2].map(() => ({ frontmatter: {}, note: "話すこと", ...parseSlideContent("本文") })),
  });
  const session = createSession({ getTotal: () => 2, getClicks: () => 0 });
  const screen = renderToString(
    { render: () => h(App, { deck, session, publicDir }) },
    { width: 100, height: 24 },
  );
  assert.match(screen, /1\/2/);
  assert.doesNotMatch(screen, /話すこと/);
});
