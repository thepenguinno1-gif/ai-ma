# あいま(AI-ma)：作業の約束事

このフォルダは **あいま(AI-ma)**。文中では「あいま」と書く。AI の返事を待つ数分のあいだに、大学の課題をひと区切り進めるアプリ（学生向け）。

このリポジトリは公開している。誰でも読めるので、下の「守ること」の公開に関する約束を必ず守る。

7 人での進め方（グループ・ブランチ・main への入れ方）は [docs/team.md](docs/team.md) にある。

今の状態・これまでの決定・次にやることは [docs/handoff.md](docs/handoff.md) にある。作業を始める前に読み、作業を終えたら更新する（別のアカウントやグループの人が続きをするため）。

## 構成

- `intake/`：課題の取り込み（LMS の Moodle・Notion）と、はじめの設定の中身（`setup-core.mjs`）
- `steps/`：グループごとのフォルダに分けてある（受け持ちと形の約束は [docs/contracts.md](docs/contracts.md)）
  - `core/`：課題とステップの形（`schema.mjs`）と状態（`task.mjs`）。共通
  - `decompose/`：分解（`plan.mjs` の `makePlan`、`prompt`・`rules`・`providers`・`anthropic-api`・`claude-cli`、コマンドの `cli.mjs`）
  - `optimize/`：選び方（`rank.mjs` の `rankSteps`）と見通し（`outlook.mjs`）
  - `wait/`：AI の待ち時間の分布（`survival.mjs`）
  - `log.mjs`：記録
  - `plan.mjs`・`outlook.mjs`・`claude-cli.mjs`：アプリが使う入口。中身は持たない
  - テストは各フォルダの `test.mjs`。`steps/test.mjs` がまとめて流す
- `eval/`：評価と分析（G1）。`sim/`：選び方のシミュレーション（G2）
- `app/`：Electron。`main.js` が全体をつなぐ。`card/` はボード、`control/` は付箋の壁とはじめの設定、`shared/scene.js` は窓の外の景色
- `extension/`：ブラウザの ChatGPT・Claude・Gemini の待ち時間を知らせる拡張機能
- `docs/`：配り方（`share.md`）、試行の記録の集め方（`trial-collect.md`）、入れ方（`install.md`）、選び方の式（`selection.md`）、引き継ぎ（`handoff.md`）、これからの見通し（`roadmap.md`）、待ち時間と競合の調査（`research/`）、中間発表の資料（`presentation/`）
- `site/`：ダウンロードのページ


## よく使うコマンド

```bash
cd app && npm install && npm start          # 起動
cd app && npx electron . --selftest         # 自己テスト（37項目。ボードの動きも見る）
cd intake && node test.mjs                  # 取り込みのテスト
cd steps && node test.mjs                   # 分解・選び方のテスト
cd app && npm run dist                      # Mac 用の dmg（dist/）
cd app && npm run dist:win                  # Windows 用のインストーラー（dist/）
```

`AIMA_SHOT=<png の保存先>` を付けて起動すると、操作ウインドウの画像を撮って終わる。`AIMA_SHOT_JS` で撮る前に画面を操作できる。`AIMA_SHOT_START=<課題の番号>` は、その課題をチャットと組ませて「始める」を押し、資料とチャットの窓の位置をログに出す。`AIMA_HOME=<空のフォルダ>` を付けると、初めて入れた人と同じ状態で試せる。

`steps/test.mjs` の「計算は瞬時（5 ミリ秒以内）」は、PC の負荷が高いと落ちる。落ちたら負荷の低いときに流し直す。GitHub の自動テストでは、計算機が遅いので上限を 20 ミリ秒にしている（環境変数 `AIMA_PERF_LIMIT_MS`）。

## 守ること

- 秘密の情報（LMS のカレンダー URL・トークン、Notion のシークレット、API キー）は `~/.aima/config.json` にだけ置く。コミットしない。チャットにも貼らない・貼らせない。
- 講義資料（`~/.aima/materials`）はコミットしない。
- このリポジトリは公開している。編集できる共有リンク（Google ドライブ・Notion など）、メンバーの名前やメールアドレス、試行で集めた元の記録は書かない。リンクは Slack とリーダーの非公開のメモに置く。
- 人の行動や集中力を予測してモデル化しない。AI の状態・タスクの状態・記録のように確実に測れるものだけで設計し、人がいつどう動いても得をする形にする。
- 文章（画面の言葉・文書・コミットメッセージ）は日本語で、短い文で書く。「〜を担保」「〜にフォーカス」「シームレス」「まとめると」などの決まり文句、「**太字**：説明」の箇条書きは使わない。
- コミットはユーザーが頼んだときだけ行う。プッシュも同じ。

## つまずきやすいところ

- 画面のスクリプトで、関数に `top` という名前を付けない（`window.top` とぶつかって動かなくなる）。
- CSS のクラス名がほかの部品とぶつかりやすい（`.today`、`.next` で2回崩れた）。新しく付けるときは grep で確かめる。
- 曇りガラス（`backdrop-filter`）の要素を動かし続けると、GPU を食い続ける。動きは一度きりにする。景色は `scene.setFps` で描く回数を抑えている。
- ボードの窓は隠れても止まらない設定（`backgroundThrottling: false`）なので、重い処理は自分で止める。
