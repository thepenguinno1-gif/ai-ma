# 形の約束

3 つのグループが別々に作業するための約束。グループの間で受け渡すのは、ここに書いた形のデータと関数だけにする。
ここに書いた形を変えるときは、先にリーダーに相談し、この文書とテストを同じプルリクエストで直す。

## フォルダと受け持ち

| フォルダ | 受け持ち | 中身 |
| --- | --- | --- |
| `eval/` | G1 評価と事業 | 評価の計画、記録の集計と分析、アンケートの集計 |
| `steps/optimize/` | G2 最適化 | 出すステップの選び方（`rank.mjs`）、見通し（`outlook.mjs`） |
| `steps/wait/` | G2 最適化 | AI の待ち時間の分布と推定（`survival.mjs`） |
| `steps/decompose/` | G2 最適化 | 課題をステップに分ける（AI への依頼文、決まった手順、AI の呼び出し） |
| `sim/` | G2 最適化 | 選び方を比べるシミュレーション |
| `app/`・`extension/`・`intake/`・`steps/log.mjs` | G3 アプリと試行の土台 | アプリ、拡張機能、取り込み、記録 |
| `steps/core/`・`steps/plan.mjs`・`steps/outlook.mjs`・`steps/claude-cli.mjs`・この文書 | リーダー | 共通の形と、アプリが使う入口 |

`steps/plan.mjs`・`steps/outlook.mjs`・`steps/claude-cli.mjs` は入口で、中身を持たない。アプリはこの入口だけを使う。
中身を足すときは、それぞれのフォルダに書き、入口から出す名前を増やすときだけ入口を直す。

## 課題（`~/.aima/tasks.json` の 1 件）

| 項目 | 形 | 意味 |
| --- | --- | --- |
| `id` | 文字 | 取り込み元ごとに決まる。例 `moodle:123@…`、`notion:…` |
| `source` | 文字 | `moodle-ical`・`moodle-ws`・`notion` など |
| `title`・`courseName` | 文字 | 課題名と科目名 |
| `due` | ISO 8601 の日時 | 締切 |
| `weight` | 数（なくてもよい） | 重要度。高 1.5・中 1・低 0.7。なければ 1 |
| `done`・`submitted`・`posted` | 真偽（なくてもよい） | 完了・提出済み・投稿済み |
| `steps` | ステップの配列 | 下の表 |
| `plan` | `{ provider, generatedAt, note }` | どの AI で分けたか |

## ステップ（課題の `steps` の 1 件）

形をそろえるのは `steps/core/schema.mjs` の `normalizePlan`。AI の返事も、手で作ったプランも、必ずここを通す。

| 項目 | 形 | 意味 |
| --- | --- | --- |
| `id` | 文字 | 課題の中で一意。例 `s1` |
| `title` | 文字 | やること |
| `kind` | `read`・`watch`・`write`・`solve`・`submit`・`check` | 種類 |
| `estimateMin` | 数か `null` | 見積もり時間（分） |
| `fit` | `wait`・`block` | 待ち時間向き（8 分以下）か、まとまった時間が要るか |
| `after` | id の配列 | 先に済ませるステップ |
| `status` | `todo`・`doing`・`done` | 状態 |
| `startedAt`・`doneAt` | ISO 8601 | 始めた・済んだ時刻 |
| `actualSec` | 数 | 実際にかかった秒数 |

## 記録（`~/.aima/events.jsonl` の 1 行）

1 行が 1 件の JSON。すべてに `at`（ISO 8601）と `type` がある。書くのは `steps/log.mjs` の `logEvent` だけ。

| `type` | ほかの項目 | いつ |
| --- | --- | --- |
| `submit` | `session`・`via`（`sessions`・`extension`・`shortcut`） | AI に送信した（待ちの始まり） |
| `arrival` | `session`・`waitSec` | AI の返事が届いた（待ちの終わり） |
| `shown` | `task`・`step`・`estimateMin` | ボードにステップを出した |
| `start` | `task`・`step`・`estimateMin` | 「始める」を押した |
| `done` | `task`・`step`・`estimateMin`・`actualSec`・`kind`・`duringWait`・`manual`・`taskTitle`・`stepTitle` | ステップを済ませた |
| `dismiss`・`timeout`・`other`・`pause` | `task`・`step` | 閉じた・無視されて消えた・別のを選んだ・中断した |

試行で記録を集めるときは、`taskTitle`・`stepTitle`・`session` を外してから出してもらう（G3 の「記録を集める仕組み」）。G1 の分析は、これらがない記録で動くように作る。

## 関数

| 関数 | 場所 | 受け取るもの → 返すもの |
| --- | --- | --- |
| `rankSteps(tasks, { now, lastTaskId, skip, survival, outlook })` | `steps/optimize/rank.mjs` | 課題の配列 → 候補の配列（点数の高い順）。1 件は `{ task, step, score, urgency, prob, gainMin, reason, doing }` |
| `outlook(tasks, capacity, now)` | `steps/optimize/outlook.mjs` | 課題と使える時間 → `{ byTask, today, late, tight }` |
| `waitSurvival(events)` | `steps/wait/survival.mjs` | 記録 → 関数 `S(p)`（待ちが p 分以上続く確率）。`S.samples` に使った件数 |
| `makePlan(task, { provider, keys, runners })` | `steps/decompose/plan.mjs` | 課題 → `{ task, provider, fallback }`（`task.steps` が埋まる） |
| `metrics(events, since)` | `steps/log.mjs` | 記録 → 採用率・完了率・待ちで進んだ分数・見積もりの誤差・戻りの遅れ |

待ち時間の推定（G2）を足すときも、`rankSteps` には `survival` として `p => 確率` の関数を渡す。そうすれば、選び方の側を直さずに推定だけを差し替えられる。
