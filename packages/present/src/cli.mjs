import { spawn } from "node:child_process";
import { watch } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createApp } from "@vue-tui/runtime";
import { shallowRef } from "vue";
import { App } from "./app.mjs";
import { loadDeck, resolveDeck } from "./deck.mjs";
import { createSession } from "./session.mjs";

const ROOT = resolve(import.meta.dirname, "../../..");
const USAGE = "使い方: task present -- <スライド名> [--port 3030] [--no-open]";

function isFree(port) {
  return new Promise((done) => {
    const server = createServer()
      .once("error", () => done(false))
      .once("listening", () => server.close(() => done(true)))
      .listen(port, "localhost");
  });
}

async function findPort(requested) {
  if (requested !== undefined) {
    const port = Number(requested);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error(`ポート番号が正しくありません: ${requested}`);
    if (!(await isFree(port))) throw new Error(`ポート ${port} は使用中です`);
    return port;
  }
  for (let port = 3030; port < 3130; port++) if (await isFree(port)) return port;
  throw new Error("空いているポートが見つかりません");
}

/** Slidev を起動する。stdin は TUI が使うので渡さず、出力は失敗時の表示用に末尾だけ残す。 */
function startSlidev(deck, port, open) {
  const args = ["slides.md", "--theme", "../../theme", "--port", String(port)];
  if (open) args.push("--open");
  const child = spawn(
    process.execPath,
    [join(deck.cwd, "node_modules/@slidev/cli/bin/slidev.mjs"), ...args],
    {
      cwd: deck.cwd,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let log = "";
  const collect = (chunk) => (log = (log + chunk).slice(-8000));
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  const exited = new Promise((done) => {
    child.once("error", (error) => done(error.message));
    child.once("exit", (code, signal) => done(`Slidev が終了しました (${signal ?? code})`));
  });
  return { child, exited, getLog: () => log.trim() };
}

async function waitForServer(url, slidev) {
  const failed = slidev.exited.then((reason) => {
    throw new Error(`${reason}\n${slidev.getLog()}`);
  });
  const ready = (async () => {
    const deadline = Date.now() + 60_000;
    while (Date.now() < deadline) {
      try {
        if ((await fetch(url)).ok) return;
      } catch {
        // まだ起動していない
      }
      await new Promise((done) => setTimeout(done, 200));
    }
    throw new Error(`Slidev が起動しませんでした\n${slidev.getLog()}`);
  })();
  await Promise.race([ready, failed]);
}

/** 発表直前の修正もノートに反映する。保存途中で読めない間は前の内容を保つ。 */
function watchDeck(deck, data) {
  let timeout;
  const reload = () => {
    clearTimeout(timeout);
    timeout = setTimeout(async () => {
      try {
        data.value = await loadDeck(deck);
      } catch {
        // 次の保存で読み直す
      }
    }, 100);
  };
  const watcher = watch(deck.cwd, (_, file) => file?.endsWith(".md") && reload());
  return () => {
    clearTimeout(timeout);
    watcher.close();
  };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: "string" },
      "no-open": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(USAGE);
  const deck = resolveDeck(ROOT, positionals[0]);
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw new Error("発表者モードは対話できるターミナルで実行してください");
  const data = shallowRef(await loadDeck(deck));
  const port = await findPort(values.port);
  const url = `http://localhost:${port}/`;

  console.log(`Slidev を起動しています… ${url}`);
  const slidev = startSlidev(deck, port, !values["no-open"]);
  const stop = () => slidev.child.kill();
  process.once("exit", stop);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, () => process.exit(1));

  await waitForServer(url, slidev);
  const session = createSession({ url, getTotal: () => data.value.slides.length });
  const unwatch = watchDeck(deck, data);
  const app = createApp(App, { deck: data, session, url });
  app.mount({ mode: "fullscreen", exitOnCtrlC: true });
  const crash = await Promise.race([app.waitUntilExit().then(() => undefined), slidev.exited]);
  if (crash) app.unmount();
  unwatch();
  session.close();
  if (crash) throw new Error(`${crash}\n${slidev.getLog()}`);
}

try {
  await main();
  process.exit();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
