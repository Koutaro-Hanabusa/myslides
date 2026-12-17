---
theme: none
title: "オレオレサイトOG画像冒険記"
titleTemplate: "%s | 中野.dev #1"
lang: ja
favicon: "/assets/favicon.ico"
seoMeta:
  ogTitle: "オレオレサイトOG画像冒険記"
  ogDescription: "中野.dev #1 での発表資料 by ぶりお @burio_16"
  ogImage: "https://slide.burio16.com/void-og-image/og-image.png"
  ogUrl: "https://slide.burio16.com/void-og-image/"
  twitterCard: "summary_large_image"
  twitterTitle: "オレオレサイトOG画像冒険記"
  twitterDescription: "中野.dev #1 での発表資料 by ぶりお @burio_16"
  twitterImage: "https://slide.burio16.com/void-og-image/og-image.png"
  twitterSite: "@burio_16"
  twitterUrl: "https://slide.burio16.com/void-og-image/"
layout: cover
canvasWidth: 1920
aspectRatio: 16/9
routerMode: hash
wakeLock: false
preloadImages: false
transition: slide-left
mdc: true
fonts:
  provider: none
  sans: Source Sans Pro, Helvetica, sans-serif
defaults:
  layout: content
background: "/slides/templates/4830e1037835.png"
---

### 中野.dev #1

# オレオレサイトOG画像冒険記

### ぶりお @burio_16

---
background: "/slides/templates/af4e26a78715.png"
layout: profile
color: white
---

## 自己紹介

- ぶりお [@burio_16](https://x.com/burio_16)
- 神奈川県茅ヶ崎市在住←⁉️
- タコスとTottenham Hotspur FCが好き
- 先日、Yoriai.cafeというイベントにて約20人に<br>タコスを振る舞いました←⁉️
::photo::

![ぶりおの写真](/slides/vitest5-vrt/assets/profile.png){width="500" height="500" class="natural-image" style="height:500px;border-radius:50%;object-fit:cover"}

---
layout: statement
background: "/slides/templates/af4e26a78715.png"
contentClass: "statement-prose"
---

# みなさん個人ブログサイト<br>持っていますか？

---
layout: statement
background: "/slides/templates/af4e26a78715.png"
contentClass: "statement-prose"
---

# もちろん持ってますね！

![burio16.com のブログ一覧](/slides/void-og-image/assets/blog-top.png){width="1274" height="1233" class="rounded-lg" style="display:block;margin:24px auto 0;height:640px;width:auto"}
ひとりアドカレ投稿中!

---
layout: statement
background: "/slides/templates/af4e26a78715.png"
contentClass: "statement-prose"
---

# せっかくブログを書くなら<br>読んでもらいたい


---
layout: statement
background: "/slides/templates/af4e26a78715.png"
contentClass: "statement-prose"
---

# そんなときにOpen Graph Protocol

---
background: "/slides/templates/af4e26a78715.png"
layout: split
---

## Open Graph Protocolとは

- Webページをソーシャルグラフ上の「リッチなオブジェクト」にする仕組み
- Facebook発の仕様、<br>Web標準ではないがデファクトスタンダード
- `<head>` の `<meta>` タグで 記述

```html
<meta property="og:title"
      content="YAPC Tokyo 2026に参加しました！" />
<meta property="og:type" content="article" />
<meta property="og:image"
      content="https://burio16.com/api/og/blog/23" />
<meta property="og:url"
      content="https://burio16.com/blog/23" />
```

- 画像は1200×630が定番

[ogp.me](https://ogp.me/){class="slide-note"}

::right::

![XでシェアしたブログのOGPカード](/slides/void-og-image/assets/x-card.png){width="494" height="492" class="natural-image rounded-lg" style="width:100%;height:100%;object-fit:contain"}

---
background: "/slides/templates/af4e26a78715.png"
---

## burio16.com のブログOGP

![burio16.com のブログ記事のOG画像](/slides/void-og-image/assets/blog-og.png){width="1200" height="630" class="rounded-lg" style="display:block;margin:20px auto;width:960px;height:auto"}

- 記事ごとにタイトル・抜粋・タグを描画した画像を生成
- ちなみに月次のふりかえりと、カンファレンス参加記を書いています
- メガネと髭とぶりおの「B」でロゴ作成したりもした

---
background: "/slides/templates/af4e26a78715.png"
contentClass: "large-type"
---

## 動的OG画像の仕組み

```tsx
return new ImageResponse(
  <div style={{ display: "flex", flexDirection: "column", width: "1200px", height: "630px" }}>
    <img src={bgImageDataUrl} width={1200} height={630} style={{ position: "absolute" }} />
    <h1 style={{ fontSize: "64px", color: "#ffffff" }}>{title}</h1>
    {tags.map((tag) => <span key={tag} style={{ fontSize: "24px" }}>{tag}</span>)}
  </div>,
  { width: 1200, height: 630, fonts: [{ name: "Noto Sans JP", data: fontData, weight: 700 }] },
);
```

JSX → SatoriがSVGへ → resvgが PNGへ

- `@vercel/og`（`next/og`）、`workers-og`、`@cf-wasm/og` すべてこの構成
- Wasmを同梱してWorkers上で実行

---
background: "/slides/templates/af4e26a78715.png"
---

## 冒険の歴史

| 時期 | 実行環境 | フレームワーク | 画像生成 |
| --- | --- | --- | --- |
| 2025/10〜11 | Pages Functions ⇄ Workers | TanStack Router | `@vercel/og`<br>実装と削除の繰り返し |
| 2025/11〜2026/01 | ― | TanStack Router | あきらめ期（全記事同じ画像） |
| 2026/02 | Pages Functions | TanStack Router | `@vercel/og` で復活 |
| 2026/05 | Workers | TanStack Start | `workers-og` → `@cf-wasm/og` |
| 2026/10 | Workers | Void | `@cf-wasm/og` のまま |
| 2026/12 | Workers | Void | `void/image` に刷新 |

---
layout: statement
background: "/slides/templates/af4e26a78715.png"
contentClass: "statement-prose"
---

# VoidにOG画像生成が来た！

## `void/image`（Void 1.13.0）


---
background: "/slides/templates/af4e26a78715.png"
contentClass: "large-type"
---

## 移行してみた

```ts
// routes/og/blog/[id].ts
export const GET = defineHandler(async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isSafeInteger(id) || id < 1) return c.text("Not Found", 404);
  return buildOgResponse({ d1: c.env.DB, id });
});

// server/og/build-og-response.ts（D1から記事を取得したあと）
return new OgImageResponse(
  buildOgImageHtml({ title: row.title, excerpt: row.excerpt, tags }),
  { lang: "ja", font: ["Noto Sans CJK JP", "sans-serif"] },
);
```

- フォント取得・背景画像のbase64化・手動エスケープが不要

---
background: "/slides/templates/af4e26a78715.png"
contentClass: "large-type"
---

## テンプレートは `html` タグ

```ts
// server/og/build-og-html.ts（抜粋）
import { html } from "void/html";

return html`<div
  style="display:flex;flex-direction:column;width:1200px;height:630px;position:relative;"
>
  <img src="${BG_IMAGE_URL}" alt="" style="position:absolute;top:0;left:0;width:1200px;height:630px;" />
  …
  <h1
    style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;…"
  >
    ${truncateText(title, 50)}
  </h1>
  …
</div>`;
```

- 埋め込んだ値は自動エスケープ
- Hono JSXでも記述可

---
background: "/slides/templates/af4e26a78715.png"
---

## 実ブラウザ描画の違い

|  | Satori（これまで） | Browser Run（`void/image`） |
| --- | --- | --- |
| 描画 | 自前のレイアウト計算 | 本物のChrome |
| 動く場所 | Workerの中（Wasm同梱） | Cloudflareのブラウザ（ローカルはChromium） |
| CSS | 一部のみ | ほぼ全部 |
| フォント | 毎回ファイルを渡す | 内蔵フォントを指定 |
| コスト | バンドルが重い | 描画ごとに利用枠を消費 |

- 折り返しも別物、3行タイトルでタグが画面外へ → `-webkit-line-clamp: 2`

---
background: "/slides/templates/af4e26a78715.png"
---

## なぜBrowser Runなのか

|  | Takumi（自前で描画） | Browser Run（スクショ） |
| --- | --- | --- |
| 描画速度 | 約10倍速い | 遅い |
| Workerサイズ | 約5MB | 約159KB |
| 影響範囲 | アプリ全体 | 画像のURLだけ |

- OG画像のエンドポイントはSNSクローラー向けなので速度より軽さを取る
- 当初のTakumiは サードパーティとして `void-image-takumi` へ

[voidzero-dev/void#688](https://github.com/voidzero-dev/void/pull/688){class="slide-note"}

---
background: "/slides/templates/af4e26a78715.png"
---

## 所感

- 書き方が決まっているのは楽
- `void/image` のimportだけでBrowser Runのbindingまで用意
  - ただしCloudflare以外では標準のBrowser Runが使えず、rendererの差し替えが必要
  - そもそもVoidはCloudflare前提なので、そこは受け入れて使うもの
- Browser Runの利用枠は少し気になるが、個人では問題無し

---
layout: statement
background: "/slides/templates/af4e26a78715.png"
contentClass: "statement-prose"
---

# Voidめっちゃいいぞ！！！
