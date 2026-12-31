import { Box, Text, useApp, useBoxMetrics, useInput, useLayoutSize } from "@vue-tui/runtime";
import { computed, defineComponent, h, onScopeDispose, ref, shallowRef, watch } from "vue";
import { elapsedMs, formatTime } from "./session.mjs";

const ACCENT = "cyan";
const text = (props, content) => h(Text, props, () => content);
const box = (props, children) => h(Box, props, () => children);

/** 見出し付きの枠。scroll を渡すと、はみ出した分を送って表示できる。 */
const ScrollPanel = defineComponent({
  props: { title: String, content: String, dim: Boolean, scroll: Number },
  emits: ["limit"],
  setup(props, { emit }) {
    const viewport = shallowRef(null);
    const body = shallowRef(null);
    const outer = useBoxMetrics(viewport);
    const inner = useBoxMetrics(body);
    const limit = computed(() => Math.max(0, inner.height.value - outer.height.value));
    watch(limit, (value) => emit("limit", value));
    return () => {
      const offset = Math.min(props.scroll ?? 0, limit.value);
      const position = props.scroll === undefined ? " …" : ` (↑↓ ${offset}/${limit.value})`;
      const more = limit.value ? position : "";
      return box(
        {
          flexDirection: "column",
          flexGrow: 1,
          flexBasis: 0,
          borderStyle: "round",
          borderColor: "gray",
          paddingX: 1,
          overflow: "hidden",
        },
        [
          box({ flexShrink: 0 }, [text({ bold: true, color: ACCENT }, props.title + more)]),
          h(
            Box,
            {
              ref: viewport,
              flexDirection: "column",
              flexGrow: 1,
              flexBasis: 0,
              overflow: "hidden",
            },
            () => [
              h(Box, { ref: body, flexShrink: 0, width: "100%", marginTop: -offset }, () => [
                text({ dimColor: props.dim }, props.content || " "),
              ]),
            ],
          ),
        ],
      );
    };
  },
});

export const App = defineComponent({
  props: { deck: Object, session: Object, url: String },
  setup(props) {
    const { exit } = useApp();
    const { width, height } = useLayoutSize();
    const { state } = props.session;
    const now = ref(Date.now());
    const scroll = ref(0);
    const scrollLimit = ref(0);
    const digits = ref("");
    const confirmQuit = ref(false);
    const clock = setInterval(() => (now.value = Date.now()), 250);
    onScopeDispose(() => clearInterval(clock));

    const slides = computed(() => props.deck.value.slides);
    const slide = computed(() => slides.value[state.page - 1]);
    const nextSlide = computed(() => slides.value[state.page]);
    watch(
      () => state.page,
      () => (scroll.value = 0),
    );
    const scrollBy = (amount) => {
      scroll.value = Math.min(Math.max(scroll.value + amount, 0), scrollLimit.value);
    };

    const { next, prev, goto, toggleTimer, resetTimer } = props.session;
    const actions = {
      right: next,
      "page-down": next,
      " ": next,
      l: next,
      left: prev,
      "page-up": prev,
      h: prev,
      up: () => scrollBy(-1),
      k: () => scrollBy(-1),
      down: () => scrollBy(1),
      j: () => scrollBy(1),
      home: () => goto(1),
      end: () => goto(slides.value.length),
      t: toggleTimer,
      r: resetTimer,
    };

    function press(key) {
      // 終了すると投影中のサーバーも止まるため、誤操作を防ぐ。
      if (key === "q") {
        if (confirmQuit.value) exit();
        confirmQuit.value = true;
        return;
      }
      confirmQuit.value = false;
      if (/^\d$/.test(key)) {
        digits.value = (digits.value + key).slice(-3);
        return;
      }
      const page = Number(digits.value);
      digits.value = "";
      if (key === "enter") return page ? goto(page) : next();
      actions[key]?.();
    }

    useInput((event) => {
      if (event.type === "paste") return;
      if (event.type === "text") for (const character of event.text) press(character);
      else press(event.key.name ?? event.key.character);
    });

    const timer = computed(() => {
      const elapsed = elapsedMs(state.timer, now.value);
      const duration = props.deck.value.durationMs;
      const icon = { running: "▶", paused: "⏸", stopped: "■" }[state.timer.status];
      const remaining = duration - elapsed;
      let color = state.timer.status === "running" ? "green" : "yellow";
      if (duration && remaining < 0) color = "red";
      return {
        color,
        label: `${icon} ${formatTime(elapsed)}${duration ? ` / 残り ${formatTime(remaining)}` : ""}`,
      };
    });

    const footer = () => {
      if (confirmQuit.value)
        return text(
          { color: "red", bold: true },
          "もう一度 q で終了（スライドの配信も止まります）",
        );
      if (digits.value)
        return text({ color: ACCENT }, `移動先: ${digits.value}（Enterで移動 / Escで取消）`);
      return text(
        { dimColor: true, wrap: "truncate" },
        "→/Space 次  ← 前  ↑↓ ノート  数字+Enter 移動  t 計時  r リセット  q 終了",
      );
    };

    return () => {
      const total = slides.value.length;
      const clicks = state.clicksTotal
        ? `  ◆ ${Math.min(state.clicks, state.clicksTotal)}/${state.clicksTotal}`
        : "";
      return box(
        { flexDirection: "column", width: width.value, height: height.value, overflow: "hidden" },
        [
          box({ flexShrink: 0, paddingX: 1, gap: 2 }, [
            box({ flexGrow: 1, flexShrink: 1, flexBasis: 0 }, [
              text({ bold: true, wrap: "truncate" }, props.deck.value.title),
            ]),
            box({ flexShrink: 0 }, [text({ bold: true }, `${state.page}/${total}${clicks}`)]),
            box({ flexShrink: 0 }, [
              text({ bold: true, color: timer.value.color }, timer.value.label),
            ]),
          ]),
          box(
            {
              flexGrow: 1,
              flexBasis: 0,
              flexDirection: width.value < 80 ? "column-reverse" : "row",
            },
            [
              box({ flexDirection: "column", flexGrow: 2, flexBasis: 0 }, [
                h(ScrollPanel, { title: "現在", content: slide.value?.body }),
                h(ScrollPanel, {
                  title: "次",
                  dim: true,
                  content: nextSlide.value?.body ?? "（最後のスライドです）",
                }),
              ]),
              box({ flexDirection: "column", flexGrow: 3, flexBasis: 0 }, [
                h(ScrollPanel, {
                  title: "ノート",
                  dim: !slide.value?.note,
                  content:
                    slide.value?.note ||
                    "ノートなし。スライド末尾の <!-- コメント --> がここに表示されます。",
                  scroll: scroll.value,
                  onLimit: (value) => (scrollLimit.value = value),
                }),
              ]),
            ],
          ),
          box({ flexShrink: 0, paddingX: 1 }, [footer()]),
          box({ flexShrink: 0, paddingX: 1 }, [
            state.connected
              ? text({ color: "green", wrap: "truncate" }, `● ${props.url}`)
              : text({ color: "red", wrap: "truncate" }, "● Slidev に接続しています…"),
          ]),
        ],
      );
    };
  },
});
