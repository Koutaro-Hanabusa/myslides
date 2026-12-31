import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { renderToString, Text } from "@vue-tui/runtime";
import { h, shallowRef } from "vue";
import { test } from "vite-plus/test";
import { App } from "./app.mjs";
import { loadDeck, resolveDeck, toPlainText } from "./deck.mjs";
import { createSession, elapsedMs, formatTime } from "./session.mjs";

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
  const session = createSession({ url: slidev.url, getTotal: () => 3 });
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
  const session = createSession({ url: "http://127.0.0.1:1/", getTotal: () => 3 });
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

test("Markdown is shown as readable text without touching code", () => {
  assert.equal(
    toPlainText(
      '# A<br>**B**\n::right::\n{class="x"}\n![図](/a.png){width="1"}\n[x](https://x.com) `<head>`\n```html\n<b>**raw**</b>\n```',
    ),
    "A B\n[画像: 図]\nx <head>\n  <b>**raw**</b>",
  );
});

test("a list marker stays on the same line as long Japanese text", () => {
  const body = toPlainText("- 選択肢が多く新たな出会いがある");
  const screen = renderToString({ render: () => h(Text, null, () => body) }, { width: 20 });
  assert.match(screen, /^-\s選択肢/);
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
      deck.slides.map(({ body, note }) => [body, note]),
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

test("the presenter screen shows notes and the upcoming slide", () => {
  const deck = shallowRef({
    title: "Talk",
    durationMs: 0,
    slides: [
      { body: "いまの本文", note: "話すこと" },
      { body: "つぎの本文", note: "" },
    ],
  });
  const state = {
    connected: true,
    page: 1,
    clicks: 1,
    clicksTotal: 2,
    timer: { status: "stopped" },
  };
  const screen = renderToString(
    { render: () => h(App, { deck, session: { state }, url: "http://localhost:3030/" }) },
    { width: 100, height: 24 },
  );
  for (const expected of ["Talk", "1/2", "◆ 1/2", "いまの本文", "つぎの本文", "話すこと"])
    assert(screen.includes(expected), `${expected}\n${screen}`);
});
