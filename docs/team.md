# 7 人での進め方

計画（ガントチャート）とメンバーの名前は Google スプレッドシートにある。リンクは Slack にある（公開のリポジトリには書かない）。グループと受け持ちのフォルダは [contracts.md](contracts.md) を見る。

| グループ | 受け持ち | ブランチ |
| --- | --- | --- |
| G1 評価と事業（3 人） | 試行の評価、事業の検討 | `g1-eval` |
| G2 最適化（2 人） | 選び方・分解・待ち時間の計算 | `g2-optimize` |
| G3 アプリと試行の土台（2 人。リーダーを含む） | アプリ・拡張機能・取り込み・配布 | `g3-app` |

## 毎日の作業

1. 自分のグループのブランチに移る：`git switch g2-optimize`（初回は `git fetch` のあと `git switch -c g2-optimize origin/g2-optimize`）
2. 自分のグループのフォルダだけを直す。ほかのフォルダを直したくなったら、そのグループに頼む。
3. テストを流す：`cd steps && node test.mjs`、`cd intake && node test.mjs`。自分のフォルダだけなら `node --test steps/optimize/test.mjs` など。
4. コミットして、自分のグループのブランチに push する。グループのブランチには、いつ push してもよい。

## main に入れる（統合の週）

統合 1（12/14 週）・統合 2（1/4 週）・統合 3（1/25 週）に、各グループがプルリクエストを出す。

1. 出す前に、main の最新を自分のブランチに取り込む：`git fetch origin && git merge origin/main`
2. GitHub で、自分のブランチから main へのプルリクエストを作る。
3. 自動のテストが通り、リーダー（共通の部分を変えたときは、そのフォルダの受け持ち）が確かめたら、main に入れる。
4. 入れたら、ほかのグループは main を自分のブランチに取り込む。

統合の週以外でも、ほかのグループに急いで渡したい直しがあれば、プルリクエストを出してよい。

## 守ること

- main に直接 push しない。
- 秘密の情報（LMS の URL・トークン、Notion のシークレット、API キー）と、試行で集めた記録の元のファイルはコミットしない。
- このリポジトリは公開している。編集できる共有リンク、メンバーの名前やメールアドレスは書かない。記録は、課題名を外したものだけを `eval/data/` に置く。
- [contracts.md](contracts.md) の形を変えるときは、先にリーダーに相談する。
- 文章（コミットメッセージ・文書・画面の言葉）は日本語で、短い文で書く。

## 手元で試す

配っているアプリ（dmg・exe）は中身を直せない。直したところを試すときは、リポジトリから起動する。

1. 入れてあるあいまを終了する（Mac はメニューバー、Windows は右下のアイコンから「終了」）。両方を同時に動かすと、合図を受ける場所とショートカットがぶつかる。
2. 見本のデータを作る。自分の LMS につながなくても試せる。
   - Mac：`node app/scripts/demo-data.mjs ~/aima-try`
   - Windows：`node app/scripts/demo-data.mjs $HOME\aima-try`
3. 見本のデータで起動する。
   - Mac：`cd app && npm install && AIMA_HOME=~/aima-try npm start`
   - Windows（PowerShell）：`cd app; npm install; $env:AIMA_HOME="$HOME\aima-try"; npm start`
4. 試す。
   - ボードを出す：AI に質問しなくても、Ctrl+Alt+A（Mac は ⌃⌥A）でボードが出る。もう一度押すと「返事が届いた」になる。壁の左上の「ボードで出す」でも出せる。
   - コードを直したら、アプリを終了して 3 をもう一度実行する。
   - 見本のデータを最初の状態に戻すときは、フォルダを消して 2 からやり直す。

グループごとの確かめ方。

| グループ | 直す所 | 確かめ方 |
| --- | --- | --- |
| G1 | `eval/` | 見本のデータの `events.jsonl` を分析のスクリプトに読ませる。アプリで操作すると記録が増える |
| G2 | `steps/optimize/`・`steps/wait/`・`steps/decompose/` | まず `node --test steps/optimize/test.mjs` など。次にアプリで、ボードに出るステップや壁の「見通し」がどう変わるかを見る |
| G3 | `app/`・`extension/`・`intake/` | アプリを起動して画面を確かめる。`cd app && npx electron . --selftest` で 27 項目の自己テスト |

自分の本物の課題で試すときは、`AIMA_HOME` を付けずに起動する（`~/.aima` を使う）。本物の記録に試しの操作が混ざるので、試すときは見本のデータを勧める。
