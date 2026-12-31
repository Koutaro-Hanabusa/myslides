import { reactive } from "vue";

const NAV_PATH = "/@server-reactive/nav";
const NAV_EVENT = "vue-server-ref";
const SOURCE = "myslides-present";
// Slidev は実際のクリック数を超える値を最終段階に丸める。
const LAST_CLICK = 999999;

const stoppedTimer = () => ({ status: "stopped", slides: {}, startedAt: 0, pausedAt: 0 });

/**
 * スライドの位置とタイマーを管理する。url を渡すと Slidev の開発サーバーが持つ
 * 共有状態（nav）に発表者として参加し、ブラウザと同期する。同期中は実際の v-click の
 * 段階数をブラウザから受け取るため、移動ごとに応答を待ち、連打しても段階を
 * 飛ばしたり古い応答で巻き戻ったりしないよう直列に処理する。
 */
export function createSession({ url, getTotal, getClicks, ackTimeout = 600, retryDelay = 500 }) {
  const state = reactive({
    connected: false,
    page: 1,
    clicks: 0,
    clicksTotal: getClicks(1),
    timer: stoppedTimer(),
  });
  let socket;
  let retry;
  let closed = false;
  let pending;
  let queue = Promise.resolve();

  function receive(nav) {
    // page: 0 は、まだどのブラウザも接続していない初期状態。
    if (!nav?.page) return;
    if (nav.timer) state.timer = nav.timer;
    if (pending) {
      if (!pending.matches(nav)) return;
      pending.settle();
    }
    state.page = Number(nav.page);
    state.clicks = Number(nav.clicks) || 0;
    state.clicksTotal = Number(nav.clicksTotal) || 0;
  }

  function connect() {
    if (closed) return;
    socket = new WebSocket(url.replace(/^http/, "ws"), "vite-hmr");
    socket.addEventListener("open", () => (state.connected = true));
    socket.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      if (message.type !== "custom" || message.event !== NAV_EVENT) return;
      const payload = message.data;
      if (payload.key === "nav" && payload.source !== SOURCE) receive(payload.data);
    });
    socket.addEventListener("close", () => {
      state.connected = false;
      if (!closed) retry = setTimeout(connect, retryDelay);
    });
    // 失敗時も close が続けて発火し、そこで再接続する。
    socket.addEventListener("error", () => {});
  }

  async function publish() {
    if (!url) return true;
    try {
      const response = await fetch(new URL(NAV_PATH, url), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: SOURCE,
          timestamp: Date.now(),
          data: {
            page: state.page,
            clicks: state.clicks,
            clicksTotal: state.clicksTotal,
            timer: state.timer,
            lastUpdate: { id: SOURCE, type: "presenter", time: Date.now() },
          },
        }),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async function move(page, clicks) {
    page = Math.min(Math.max(page, 1), getTotal());
    if (page === state.page && clicks === state.clicks) return;
    const samePage = page === state.page;
    const clicksTotal = samePage ? state.clicksTotal : getClicks(page);
    if (!url) {
      Object.assign(state, { page, clicks: Math.min(clicks, clicksTotal), clicksTotal });
      return;
    }
    const previous = { page: state.page, clicks: state.clicks, clicksTotal: state.clicksTotal };
    const acknowledged = new Promise((resolve) => {
      const timeout = setTimeout(resolve, ackTimeout);
      pending = {
        matches: (nav) =>
          Number(nav.page) === page && (!samePage || Number(nav.clicks || 0) === clicks),
        settle: () => {
          clearTimeout(timeout);
          pending = undefined;
          resolve();
        },
      };
    });
    const current = pending;
    Object.assign(state, { page, clicks, clicksTotal });
    if (await publish()) {
      await acknowledged;
      if (pending === current) pending = undefined;
    } else {
      current.settle();
      Object.assign(state, previous);
    }
  }

  const enqueue = (task) => (queue = queue.then(task));
  const setTimer = (timer) => {
    state.timer = { ...state.timer, ...timer };
    return publish();
  };

  if (url) connect();

  return {
    state,
    next: () =>
      enqueue(() => {
        if (state.clicks < state.clicksTotal) return move(state.page, state.clicks + 1);
        if (state.page < getTotal()) return move(state.page + 1, 0);
      }),
    prev: () =>
      enqueue(() => {
        // ブラウザが未応答なら clicks は LAST_CLICK のままなので、判明している段階数に収める。
        const clicks = Math.min(state.clicks, state.clicksTotal);
        if (clicks > 0) return move(state.page, clicks - 1);
        if (state.page > 1) return move(state.page - 1, LAST_CLICK);
      }),
    goto: (page) => enqueue(() => move(page, 0)),
    /** 編集でスライドの枚数や段階数が変わったとき、位置を範囲内に収める。 */
    refresh() {
      if (url) return;
      state.page = Math.min(state.page, getTotal());
      state.clicksTotal = getClicks(state.page);
      state.clicks = Math.min(state.clicks, state.clicksTotal);
    },
    toggleTimer() {
      const { status, startedAt, pausedAt } = state.timer;
      const now = Date.now();
      if (status === "running") return setTimer({ status: "paused", pausedAt: now });
      const elapsed = status === "paused" ? pausedAt - startedAt : 0;
      return setTimer({ status: "running", startedAt: now - elapsed });
    },
    resetTimer: () => setTimer(stoppedTimer()),
    close() {
      closed = true;
      clearTimeout(retry);
      socket?.close();
    },
  };
}

export function elapsedMs(timer, now) {
  if (timer.status === "stopped" || !timer.startedAt) return 0;
  return Math.max(0, (timer.status === "paused" ? timer.pausedAt : now) - timer.startedAt);
}

export function formatTime(ms) {
  const seconds = Math.floor(Math.abs(ms) / 1000);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  return `${ms < 0 ? "-" : ""}${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}
