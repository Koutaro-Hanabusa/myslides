import { Box, Text, useApp, useBoxMetrics, useInput, useLayoutSize } from "@vue-tui/runtime";
import { computed, defineComponent, h, onScopeDispose, ref, shallowRef, watch } from "vue";
import { elapsedMs, formatTime } from "./session.mjs";
import { renderSlide } from "./slide.mjs";

const ACCENT = "cyan";
const text = (props, content) => h(Text, props, () => content);
const box = (props, children) => h(Box, props, () => children);

/** スライド1枚を、指定された大きさで描画する。 */
const SlideView = defineComponent({
  props: { slide: Object, clicks: Number, width: Number, height: Number, publicDir: String },
  emits: ["clipped"],
  setup(props, { emit }) {
    const lines = shallowRef([]);
    let latest = 0;
    watch(
      () => [props.slide, props.clicks, props.width, props.height],
      async ([slide, clicks, width, height]) => {
        const id = ++latest;
        if (!slide || width < 1 || height < 1) {
          lines.value = [];
          return;
        }
        let result;
        try {
          result = await renderSlide(slide, { width, height, clicks, publicDir: props.publicDir });
        } catch (error) {
          result = { lines: [`描画できません: ${error.message}`.slice(0, width)], clipped: false };
        }
        // ページ送りが速いとき、先に始めた描画が後から届いても表示しない。
        if (id !== latest) return;
        lines.value = result.lines;
        emit("clipped", result.clipped);
      },
      { immediate: true },
    );
    return () =>
      box(
        { flexDirection: "column", flexShrink: 0 },
        lines.value.map((line, index) => h(Text, { key: index, wrap: "truncate" }, () => line)),
      );
  },
});

/** 発表者画面の中に、枠に合わせた大きさでスライドを表示する。 */
const SlidePanel = defineComponent({
  props: { title: String, slide: Object, clicks: Number, publicDir: String },
  setup(props) {
    const viewport = shallowRef(null);
    const { width, height } = useBoxMetrics(viewport);
    return () =>
      box({ flexDirection: "column", flexGrow: 1, flexBasis: 0, overflow: "hidden" }, [
        box({ flexShrink: 0, paddingX: 1 }, [text({ bold: true, color: ACCENT }, props.title)]),
        h(Box, { ref: viewport, flexGrow: 1, flexBasis: 0, overflow: "hidden" }, () => [
          props.slide
            ? h(SlideView, {
                slide: props.slide,
                clicks: props.clicks,
                width: width.value,
                height: height.value,
                publicDir: props.publicDir,
              })
            : text({ dimColor: true }, " （最後のスライドです）"),
        ]),
      ]);
  },
});

/** 見出し付きの枠。はみ出した分は scroll で送って表示する。 */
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
      const offset = Math.min(props.scroll, limit.value);
      const more = limit.value ? ` (↑↓ ${offset}/${limit.value})` : "";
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
  props: { deck: Object, session: Object, url: String, publicDir: String },
  setup(props) {
    const { exit } = useApp();
    const { width, height } = useLayoutSize();
    const { state } = props.session;
    const now = ref(Date.now());
    const scroll = ref(0);
    const scrollLimit = ref(0);
    const digits = ref("");
    const confirmQuit = ref(false);
    const showNotes = ref(false);
    const clipped = ref(false);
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
      n: () => (showNotes.value = !showNotes.value),
      t: toggleTimer,
      r: resetTimer,
    };

    function press(key) {
      if (key === "q") {
        // ブラウザに投影しているときは配信も止まるため、誤操作を防ぐ。
        if (!props.url || confirmQuit.value) exit();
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
        "→/Space 次  ← 前  n スライドのみ  ↑↓ ノート  数字+Enter 移動  t 計時  r リセット  q 終了",
      );
    };

    // 投影の邪魔にならないよう、普段はページ番号だけを出す。
    const slideStatus = () => {
      if (confirmQuit.value || digits.value) return footer();
      if (props.url && !state.connected)
        return text({ color: "red", wrap: "truncate" }, "Slidev に接続しています…");
      const warning = clipped.value ? "画面が小さく、一部を表示できていません  " : "";
      return text(
        { dimColor: true, wrap: "truncate" },
        `${warning}${state.page}/${slides.value.length}`,
      );
    };

    return () => {
      const total = slides.value.length;
      if (!showNotes.value)
        return box({ flexDirection: "column", width: width.value, height: height.value }, [
          h(SlideView, {
            slide: slide.value,
            clicks: state.clicks,
            width: width.value,
            height: height.value - 1,
            publicDir: props.publicDir,
            onClipped: (value) => (clipped.value = value),
          }),
          box({ flexShrink: 0, height: 1, justifyContent: "flex-end", paddingX: 1 }, [
            slideStatus(),
          ]),
        ]);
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
              box({ flexDirection: "column", flexGrow: 1, flexBasis: 0 }, [
                h(SlidePanel, {
                  title: "現在",
                  slide: slide.value,
                  clicks: state.clicks,
                  publicDir: props.publicDir,
                }),
                h(SlidePanel, {
                  title: "次",
                  slide: nextSlide.value,
                  clicks: 0,
                  publicDir: props.publicDir,
                }),
              ]),
              box({ flexDirection: "column", flexGrow: 1, flexBasis: 0 }, [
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
          props.url &&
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
