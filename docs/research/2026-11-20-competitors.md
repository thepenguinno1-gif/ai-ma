# 競合調査：「AI の待ち時間」に小さな作業を出すデスクトップアプリ

調査日：2026-11-20。Web 検索と各ページの取得で調べた。

## 0. 読み方

- 【事実】出どころのページで確かめた。
- 【自称】会社や作者が言っている数字。第三者の確認はない。
- 【二次】まとめサイトや解説ブログの数字。一次情報は未確認。
- 【推定】私の見立て。
- 【不明】探したが分からなかった。

X（旧 Twitter）は直接検索できなかった。X 上の話題は、記事や HN 経由でしか拾えていない。

---

## 1. 結論を先に

1. **「AI の待ち時間」はもう空き地ではない。** 2026年6月以降、この時間を直接ねらう製品が一気に増えた。ただし中身は「広告」「ゲーム」「呼吸」「クイズ」「通知」にかたよる。
2. **「自分の本当の用事を、数分のステップにして、待ち時間に1枚だけ出す」製品は見つからなかった。** いちばん近いのは、Claude Code の mod「glance」（予定・PR・課題・DM を1行で出す）と、CLI ツール「idle-hands」（待ちごとにカードを1枚出す）。どちらも用事の分解はしない。待ち時間の長さに合わせて選ぶこともしない。
3. **伸びたのは「お金がもらえる」ものだけ。** 広告型の Chatwait は Chrome で約7万ユーザー。Kickbacks は2.5万ダウンロード（自称）。一方、「学ぶ」「休む」「遊ぶ」型は、星が0〜100台、利用者が1桁〜2桁にとどまる。「良いことで埋める」需要は、まだ数字で示されていない。
4. **土台が変わった。** Anthropic が Claude Code に「Mods」を入れた（2026年10月に一般提供、と第三者記事）。誰でも、Claude が動いている間だけ出るパネルを数十行で作れる。Claude Code の中だけなら、同じ機能はすぐ真似される。
5. **ベンダーの答えは「並行」と「離席」。** Anthropic・OpenAI・Cursor・Google は、待ち時間を「別のエージェントを走らせる」「席を離れて通知で戻る」で埋める方向にそろっている。独立系の並行管理ツールは、買収（Conductor→Meta）か終了（Vibe Kanban）になった。
6. **空いているのは4か所。** (a) 複数の AI をまたぐ待ち検知、(b) 自分の用事を中身にすること、(c) 待ち時間の長さの予測と作業の長さ合わせ、(d) 開発者ではない人（学生など）。くわしくは 7 章。

---

## 2. 群2：AI の待ち時間・並行作業を直接ねらう製品（最重要）

### 2-1. 全体像

| 型 | 待ち時間に出すもの | 代表 | 埋まり具合 |
|---|---|---|---|
| A. 広告 | スポンサーの1行。見ると報酬 | Kickbacks、Chatwait、Idlen、IdleAds、WaitSpin、Relo、uwait | 混んでいる |
| B. 遊び・休憩 | ゲーム、動画、呼吸、ペット | cc-arcade、sidequest、Mindful Claude、Waiting on AI、Drift、Chad IDE | 混んでいる。無料ばかり |
| C. 学び | クイズ、暗記カード、作業内容の解説 | quizwhile、idle-hands、Foyer | 試作どまり |
| D. 自分の用事を見せる | 予定、PR、ToDo | glance、claude-mod-open-todos、pin-memo | 少ない。分解も長さ合わせもない |
| E. 並行エージェント管理 | 別のエージェント | Claude Code デスクトップ、Codex アプリ、Cursor 3、Conductor、Vibe Kanban | ベンダーが押さえた |
| F. 完了通知・状態表示 | 「終わった」「承認待ち」 | Vibe Island、claude-notify、Happy、Omnara | 混んでいる。公式機能もある |

### 2-2. A：待ち時間を広告にする

| 製品 | 何をするか | 規模・お金 | 弱み |
|---|---|---|---|
| **Kickbacks.ai** | Claude Code / Codex の「thinking」表示をスポンサーの1行に置きかえる。見た開発者に広告収入の約50%を払う。 | 【自称】2.5万ダウンロード、日次利用5,000〜1万人、平均月25ドル、上位10%は月75ドル以上（作者談、2026-07-08）https://martechedition.com/news/ai-agents-wait-time-just-became-ad-inventory/ 。【事実】規約上の見積もりは「1人あたり年75ドルほど」で、作者談と合わない https://adguard.com/en/blog/ai-coding-ads-kickbacks-vscode.html 。【事実】Product Hunt で295票、2026-06-15 に日次4位 https://www.producthunt.com/products/kickbacks-ai/alternatives | Claude Code の表示ファイルを書きかえ、セキュリティ設定をゆるめる、と複数のレビューが指摘。レビューによれば VS Code マーケットプレイスから外れた【二次】https://dariusjdavis.com/blog/kickbacks-ai-reverse-engineering/ 。公式 FAQ は「自社サイトから配る」と書く【事実】https://kickbacks.ai/faq 。AdGuard の結論は「小さな報酬に大きなリスク」。 |
| **Chatwait** | ChatGPT・Claude・Gemini の応答待ちに、入力欄の下へスポンサーの1行を出す。5秒見ると1回。収入の50%を払う。 | 【事実】Chrome ウェブストアで約7万ユーザー、評価3.5（946件）、最終更新 2026-10-28。ヘビーユーザーで月3〜8ドル（開発元の見積もり）。最低払い出し10ドル。 https://chromewebstore.google.com/detail/chatwait-get-paid-while-a/fjbgbmkdallahjigblomfalbpblojfng | 報酬が小さい。個人情報・位置・行動を扱うと開示している。評価は高くない。 |
| Idlen | VS Code・Cursor・Chrome・チャットアプリ用 SDK。取り分70%。 | 【二次】Product Hunt 公開 2026-09-15 https://www.stork.ai/blog/ai-wait-state-ad-platforms-compared | 利用者数は【不明】。 |
| IdleAds / IdleDev / WaitSpin / Sponsoric / uwait / Relo | 同じ考え方。取り分は50〜70%。Relo はトークンやステーブルコインで払う。 | 【二次】https://dev.to/digitalcheff/i-compared-every-ai-wait-state-ad-platform-kickbacks-idleads-idlen-more-3m4a 、https://www.producthunt.com/products/uwait 、https://hackernoon.com/ai-coding-created-a-new-attention-market （Relo の記事は宣伝記事と明記あり） | どれも利用者数は【不明】。 |
| Amp Free / Freebuff | 無料のコーディングエージェント。広告で費用をまかなう。 | 【事実】Amp Free は広告つき無料モードを出した https://ampcode.com/news/amp-free 。【自称】Freebuff は23万人超の開発者 https://carbonads.net/blog/freebuff-publisher-spotlight | Amp Free の今の状態は記事によって食い違う（停止、広告撤回など）。【不明】 |

読み取れること【推定】：
- 「待ち時間は売れる画面」という見方は、もう市場にある。広告型は、依頼者の製品と**同じ画面の同じ数秒**を取り合う。
- 払っているのは広告主。利用者は払わない。むしろもらう。
- Anthropic・OpenAI の公式な反応は見つからなかった【不明】。

### 2-3. B：遊び・休憩

| 製品 | 何をするか | 規模 | 出どころ |
|---|---|---|---|
| cc-arcade | Claude Code のプロンプト上でスネーク、テトリス、2048 など。Claude が終わるとゲームが止まり「● Claude is done」と出る。 | 【事実】星47 | https://github.com/sezaakgun/cc-arcade |
| sidequest | 2048 と、自分のプロジェクトの単語で作る Wordle。ターンが20秒続くと自動で開く。終わると1行にたたむ。 | 【事実】星0 | https://github.com/gdalyy/sidequest |
| Mindful Claude | Claude が動く間、呼吸のアニメを出す。 | 【事実】星112 | https://github.com/halluton/Mindful-Claude |
| turntype / spinlings / token-run / snake / reels | タイピング練習、カードバトル、ランナー、スネーク、YouTube ショート。 | 【事実】星は11〜数十。token-run と pin-memo は作者が同じで、置き場のリポジトリは星874（mod 単体の数字ではない） | https://github.com/topics/claude-mods 、https://mods.aidojo.si/ 、https://github.com/hamzafer/claude-code-mods |
| Waiting on AI | ChatGPT・Gemini・Claude の生成中に小さなゲーム窓を出す Chrome 拡張。 | 【事実】ユーザー9人、評価なし、最終更新 2026-01-21 | https://chromewebstore.google.com/detail/waiting-on-ai/lnpaehadgeppkcnpkdphjadfokndbhod |
| Drift | 生成中に別窓でフィードを流し、終わると戻す Chrome 拡張。無料。 | 【事実】Product Hunt 73票、日次28位 | https://www.producthunt.com/products/drift-7 |
| Chad IDE（Clad Labs、YC F25） | AI の作業中に TikTok・Tinder・賭けを IDE の中で見せる「brainrot IDE」。 | 【事実】2025年11月時点で招待制ベータ https://techcrunch.com/2025/11/12/chad-the-brainrot-ide-is-a-new-y-combinator-backed-product-so-wild-people-thought-it-was-fake 。【事実】YC の会社ページは今、サポート業務の製品を説明している https://www.ycombinator.com/companies/clad-labs | 一般公開の報道は見つからず。方向を変えた可能性【推定】。 |
| Bitty | 「AI コーディングの待ち時間を頭の休憩に」。 | 【事実】Show HN で2点、コメント1件。そのコメントは否定的。 | https://news.ycombinator.com/item?id=50133119 |
| 公式への要望 | Claude デスクトップに「待ち時間のミニゲーム」を求める Issue。2〜3分で終わる長さ、終わったら一時停止、管理者が切れる、という案。 | 【事実】2026-10-12 起票。Anthropic の返事なし。2026-11-16 に stale。 | https://github.com/anthropics/claude-code/issues/101523 |

読み取れること【推定】：
- 「終わったら止めて、戻す」という作法は、ゲーム側ですでに形になっている。新しさにはならない。
- どれも無料。利用は小さい。お金を払う人はいない。

### 2-4. C：学び

| 製品 | 何をするか | 規模 | 出どころ |
|---|---|---|---|
| **idle-hands** | エージェントの待ちごとに**カードを1枚**出す。伸び、水、アヒル相談、片づけ、暗記カード（Anki / Markdown）、差分への質問（ローカル LLM）。エージェントが再開すると自動で消える。静かな時間のしきい値を過去から学ぶモードがある。 | 【事実】星0、フォーク0、コミット20、MIT | https://github.com/rwrife/idle-hands |
| quizwhile | Claude が触ったファイルから4択クイズを出す。1問ごとに Haiku を1回呼ぶ。 | 【事実】星1 | https://github.com/ediprodan/quizwhile |
| Foyer | 「エージェントが書いている間に、その内容を学ぶ」。 | 【事実】Show HN で6点、コメント3件。「スクショを見るかぎり、待ち時間に読むとは思えない」という声。リポジトリは 404。 | https://news.ycombinator.com/item?id=48479165 |

idle-hands は形がいちばん近い。「1枚」「自動で消える」「待ちを検知」「しきい値を学ぶ」がそろう。ただし用事の取りこみはない。「片づけ」カードが「古い TODO を1つ見直そう」と言うだけ。利用もほぼない。

### 2-5. D：自分の用事を見せる（中身がいちばん近い）

| 製品 | 何をするか | 規模 | 足りないところ |
|---|---|---|---|
| **glance**（Claude Code mod） | プロンプトの上に1行。「今/次の会議」「頼まれたレビュー」「CI が落ちた自分の PR」「進行中の Linear 課題」「Slack の DM とメンション」を、種類ごとに最も急ぐ1件だけ出す。データは `gh` と claude.ai のコネクタ（Google カレンダー、Linear、Slack）。5分ごとに取得。 | 【事実】入っているリポジトリは星499、フォーク66 https://github.com/hamzafer/claude-code-mods | 常時表示。待ち時間だけに出すのではない。分解しない。長さ合わせをしない。作者の個人設定で「フォークして直して使う」前提。 |
| claude-mod-open-todos | Claude デスクトップの横に、全セッションの未完了 ToDo をプロジェクト別に出す。 | 【事実】星13、最終更新 2026-10-06 https://github.com/letswritetw/claude-mod-open-todos | Claude Code 内の ToDo だけ。 |
| pin-memo / workbench | プロンプト上にメモとチェックボックス。今のタスクを見せる。 | 【事実】https://mods.aidojo.si/ 、https://github.com/eascendco/workbench | 手入力。外部から集めない。 |
| Taskhold | 人とエージェントが共有するタスク表（MCP 経由）。進行中タスクに**残り時間の見積もり**を出す。 | 【事実】月12ドル/年120ドル。無料プランなし。利用者数は非公開 https://taskhold.com/ | 人に「今これをやって」とは言わない。 |
| Super Productivity（記事） | OSS のタスクアプリ。「待ち時間の長さ別に何をするか」の記事を出した（2026-01-07）。 | 【事実】https://super-productivity.com/blog/what-to-do-while-waiting-for-claude-code/ | 製品機能はない。しかも記事は「**別のタスクを始めるな**」と書く。 |

### 2-6. E：並行エージェント管理（待ち時間を別のエージェントで埋める）

| 製品 | 状態 | 数字 | 出どころ |
|---|---|---|---|
| Conductor（Melty Labs） | 2025年7月公開。Mac で Claude Code / Codex を並行実行。**2026-11-04 に Meta が買収**。新規登録は停止。クラウド版は 11-13 に読み取り専用、**11-20（今日）に終了**。ローカル版は2027年初めから縮小。 | 【事実】買収額は非公開。【二次】2026年にシリーズ A で2,200万ドル（https://thenewstack.io/?p=22823326 ）。利用者数は【不明】。 | https://www.infoworld.com/article/4245065/meta-acquires-conductor-as-ai-coding-shifts-toward-multi-agent-development.html 、https://axios.com/2026/11/04/meta-acquires-ai-coding-startup-conductor 、https://thenewstack.io/a-hands-on-review-of-conductor-an-ai-parallel-runner-app/ |
| Vibe Kanban（bloop） | **会社は 2026-04-10 に終了を発表**。理由は「納得できる事業モデルが見つからなかった」。利用者の大半が無料。OSS として継続。 | 【二次】GitHub 星は約2.75万（2026年7月）。 | https://vibekanban.com/blog/shutdown 、https://github.com/BloopAI/vibe-kanban |
| Claude Code デスクトップ | 2026-04-14 に並行セッション向けに作り直し。サイドバーで全セッションを一覧。各セッションは別の worktree。 | Pro / Max / Team / Enterprise に含まれる。【二次】Claude Code の年換算売上は2026年2月に25億ドル超。 | https://claude.com/blog/claude-code-desktop-redesign 、https://www.mindstudio.ai/blog/claude-code-2-5-billion-annualized-revenue-terminal-tool |
| OpenAI Codex アプリ | 2026-02-02 に macOS 版。「エージェントの司令室」。Windows 版は 03-04。 | 【二次】公開1週間で100万ダウンロード超。2026-07-09 に ChatGPT デスクトップへ統合（1つの記事のみ）。料金は ChatGPT の各プランに含まれる。 | https://www.implicator.ai/openai-launches-codex-desktop-app-for-macos-with-multi-agent-workflows-and-doubled-rate-limits.md 、https://verdent.ai/guides/codex-app-first-impressions-2026 |
| Cursor（background / cloud agents） | 2026年4月の Cursor 3 で「Agents Window」。ローカル・クラウドで並行。 | 【二次】2026年2月に年換算売上20億ドル。【自称】社内 PR の35%がクラウドのエージェント製。 | https://thenextweb.com/news/cursor-anysphere-2-billion-funding-50-billion-valuation-ai-coding |
| Devin（Cognition） | 自律型のクラウドエージェント。 | 【二次・自称】2026年5月に年換算売上4.92億ドル、評価額260億ドル。料金は無料 / 月20ドル / 月200ドル、チームは月80ドル＋席40ドル。 | https://www.kucoin.com/news/flash/cognition-ai-raises-1b-valuation-hits-26b-as-arr-surpasses-492m |
| Google Jules / Antigravity | Jules は非同期のクラウドエージェント。Antigravity は Agent Manager と受信箱。 | 【二次】Jules：無料15件/日、Pro 月19.99ドルで100件/日、Ultra 月124.99ドルで300件/日。利用者数は【不明】。 | https://www.activepieces.com/blog/google-jules-pricing-free-pro-and-ultra-plans-2026 、https://antigravity.google/docs/changelog.md |
| Superset / cmux / Claude Squad / Sculptor / Nimbalyst | 独立系の並行管理。 | 星や調達額は【不明】。 | https://superset.sh/compare 、https://cmux.com/compare |

読み取れること【推定】：
- 重い利用者ほど「待たずに次のエージェントを投げる」。この層では、待ち時間そのものが消える。
- 独立系は「無料の利用者ばかりでお金にならない」（Vibe Kanban）か「大手に吸われる」（Conductor）。ベンダーが同じ機能を標準で出したため。

### 2-7. F：完了通知・状態表示

| 製品 | 何をするか | 料金・規模 | 出どころ |
|---|---|---|---|
| Vibe Island | Mac のノッチに全セッションの状態。承認もそこで。 | 【自称】買い切り19.99ドル、30種のエージェント対応 | https://vibeisland.app/ |
| Vibe Notch（旧 Claude Island）/ Vitals / Monish | ノッチ、iPhone のロック画面に進行と承認依頼。 | OSS または小規模 | https://www.producthunt.com/products/monish |
| claude-notify / Nudgy / agentoast / claudecode-macmenu | フックで完了・承認待ちを通知するメニューバーアプリ。 | 無料の OSS。星は少ない。 | https://github.com/armandsalle/claude-notify |
| Happy / Omnara（YC S25） | スマホから Claude Code / Codex を見る・動かす。通知つき。 | 【二次】Happy は App Store 評価4.9（938件）。Omnara は無料・無制限。調達額は【不明】。 | https://seawork.ai/en/blogs/omnara-vs-happy-vs-seawork/ |
| 公式機能 | Claude Code のフック（Stop / Notification）、Remote Control、離席後の「Session recap」。 | 標準機能 | https://code.claude.com/docs/en/interactive-mode.md |

ここは完全に埋まっている。通知は差別化にならない。ただし「待ちの始まりと終わりを取る技術」は、フックで誰でも手に入る。

### 2-8. 利用者の声

- HN「待ち時間をどう使う？」：立つ、伸びる、水を飲む。複数のチャットを並行。軽い学習。HN や Reddit をだらだら見る。【事実】https://news.ycombinator.com/item?id=46377017
- Elixir Forum（58件）：Claude の思考を読む。次の仕様を書く。別セッションを走らせる。Slack。外に出る。「1分待つのか10分待つのか、いつも分からない」。【事実】https://elixirforum.com/t/what-do-you-do-while-waiting-for-it-claude-code/75143
- Bitty への反論：「待たない。時間がかかると分かっているから」「このアプリは気を散らすだけ」「生産性の最大の敵は文脈の切りかえ」。【事実】https://news.ycombinator.com/item?id=50133119
- Qiita（2025-12-01）：複雑な指示だと回答に10〜20分。連絡の返信に使うと、回答が来たとき思考が切られる。今は別の Codex を並行で走らせている。【事実】https://qiita.com/tttol777/items/5ff8021d8f5a0d76370d
- Zenn / note にも「待ち時間をレビュー準備に」「休むのも生産性」という記事がある。https://zenn.dev/kaji_kaji/articles/ai-wait-time-judgment-prep 、https://note.com/kiyo_ai_note/n/n0d96ec9a4a4e
- 研究：開発者11人を約15時間観察。時間の33.4%がプロンプト作成と AI 出力の確認。タスク切りかえは1時間あたり0〜101.6回。待ち時間そのものの計測はない。【事実】https://arxiv.org/abs/2610.33588
- 「開発者は1日に何分待つか」を測った調査は見つからなかった。【不明】

まとめ【推定】：悩みは本物。みんな口にする。だが答えは割れている。「並行で投げる」「休む」「同じ作業の準備をする」が多数派。「関係ない用事を片づける」は少数派で、反対意見（文脈の切りかえ）がいつも付く。

### 2-9. 土台の変化：Claude Code Mods

- 【事実】Mods は、Claude Code の画面と動きを変えるプラグイン。横のパネル、プロンプト上の帯、スピナーの置きかえができる。ターンの開始・終了やツール呼び出しを受け取れる。CLI は v2.1.287 以降、デスクトップは v2.1.286 以降、VS Code 拡張は 2.1.299 以降。標準でオン。https://code.claude.com/docs/en/plugins/mods
- 【二次】2026-09-14 に告知、10-02 に一般提供。https://www.explainx.ai/blog/claude-code-mods-community-extensions-2026
- 【事実】一覧サイトは 8,898 個の mod を載せる。GitHub の `claude-mods` トピックは187リポジトリ。https://mods.aidojo.si/ 、https://github.com/topics/claude-mods
- 【事実】Mods はサンドボックスなし。ファイル、秘密情報、全プロンプトに届く。組織の管理者は読みこみを制限できる。

意味【推定】：
- Claude Code の中だけなら、「待ち時間にカードを出す」は週末で作れる。守れる強みにならない。
- 逆に、依頼者にとっても配布路になる。mod として出せば、待ちの検知を自前で作らずにすむ。
- ChatGPT・Gemini・Cursor・Codex には同じ仕組みがない。そこをまたぐ検知は、まだ手間がかかる。

---

## 3. 群1：タスクを集めて予定に入れる AI 系ツール

「弱み」の列は、待ち時間という観点での私の見立て【推定】。

| 製品 | 何をするか | 料金 | 規模 | 払う人 | 弱み |
|---|---|---|---|---|---|
| **Motion** | タスクを自動でカレンダーに置く。2025年から「AI 社員」へ広げた。 | 【事実】Pro AI 19ドル/席/月、Business AI 29ドル/席/月 https://www.usemotion.com/pricing | 【二次】2025年9月にシリーズ C。評価額5.5億ドル。調達額は3,800万ドルと6,000万ドルの2説 https://techcrunch.com/2025/09/08/y-combinator-backed-motion-raises-fresh-38m-to-build-the-microsoft-office-of-ai-agents 、https://signalfire.com/blog/motion-investor 。【自称】有料顧客10万超。Sacra は2025年売上を5,000万ドルと推定 https://sacra.com/c/motion | 個人の専門職、中小企業 | 予定は15分以上の枠。数分の割りこみ枠を扱わない。個人向けカレンダーは継続率が悪かった、との記述あり【二次】https://rosetta.to/u/ycrootaccess/motion-redefining-how-work-gets-done 。 |
| **Reclaim.ai** | 習慣・タスク・会議を自動で予定に入れる。2024年8月に Dropbox が買収。 | 【事実】Lite 無料、Starter 10ドル、Business 15ドル、Enterprise 22ドル（席/月、年払い）https://reclaim.ai/pricing | 【事実】買収時は22人。買収額は非公開 https://www.geekwire.com/2024/dropbox-acquires-reclaim-a-calendar-app-that-uses-ai-scheduling-to-boost-productivity/ | チーム、会社 | カレンダーが基準。イベント（AI の待ち）を合図にしない。 |
| Sunsama | 1日の計画を手で組む「静かな」プランナー。 | 【事実】年払い17ドル/月、月払い22ドル。無料プランなし https://www.sunsama.com/pricing | 【事実】2022年に黒字化 https://sunsama.com/about 。【二次】2023年売上110万ドル https://getlatka.com/companies/sunsama | 個人の知識労働者 | 朝の計画が中心。割りこみには向かない。 |
| Akiflow | 各ツールのタスクを1つの受信箱に集め、時間枠に置く。 | 【事実】年払い19ドル/月、月払い34ドル。学生は40%引き https://akiflow.com/pricing | 【二次】調達は180〜230万ドル https://seedtable.com/companies/akiflow | 創業者、フリーランス、開発者 | 高い。集約は強いが、合図がない。 |
| Amie | カレンダー＋ToDo。今は AI 議事録が中心。 | 【二次】Pro 20ドル、Business 40ドル（席/月、年払い）https://ellieplanner.com/productivity-copilot/amie-app-pricing | 調達額・利用者数は【不明】 | 個人、小チーム | 会議の記録に寄った。 |
| Morgen | 複数カレンダー＋タスクの計画。 | 【自称】年払い15ドル/月、月払い30ドル https://www.morgen.so/blog-posts/sunsama-vs-akiflow | 【不明】 | 個人 | 同上。 |
| Todoist | 定番の ToDo。音声でタスク化する Ramble など AI 機能あり。 | 【事実】無料、Pro 年払い5ドル/月、Business 年払い8ドル/席/月 https://www.todoist.com/pricing | 【自称】5,000万人超（同ページ） | 個人、小チーム | 「いつやるか」を決めない。 |
| TickTick | ToDo＋カレンダー＋ポモドーロ。 | 【二次】Premium は年27.99〜49.99ドルと記事ごとに違う https://clickup.com/blog/ticktick-vs-todoist/ 、https://2sync.com/blog/ticktick-vs-todoist | 【二次】3,000万人超との記述。公式の数字は【不明】 https://clickup.com/learn/topic/task-management/tools/ticktick/ | 個人 | 同上。 |
| **Notion**（AI・Mail・Calendar） | 文書とデータベース。Notion AI とカスタムエージェント。Mail と Calendar は別アプリ。 | 【二次】カスタムエージェントは1,000クレジット10ドル https://sacra.com/research/notion-at-865m-year-growing-82-yoy/ | 【二次】年換算売上は約8.65億ドル（2026年7月、Sacra 推定）、評価額110億ドル、利用者1億人 https://aimagazine.com/news/notion-ai-agents-for-a-workspace-used-by-100-million-people | チーム、会社。学生は Plus が無料 | 「置き場」。今やる1つを出す仕組みではない。 |
| Superhuman（旧 Grammarly 傘下の統合スイート） | 速いメール＋AI。2025-10-29 に Grammarly が社名を Superhuman に変更。 | 【二次】メールは月30ドル/人 https://business-standard.com/technology/tech-news/grammarly-rebrand-superhuman-new-ai-tools-plans-price-125103000847_1.html 。社名変更の発表は https://grammarly.com/blog/company/announcing-company-rebrand-to-superhuman | 【自称】Grammarly 全体で年換算売上7億ドル超（2025年5月）https://www.businesswire.com/news/home/20251029236844/en | 専門職、会社 | メールの中だけ。 |
| Shortwave | Gmail 用の AI メール。メールを1クリックで ToDo に。 | 【事実】Business 30ドル、Premier 45ドル、Max 120ドル（席/月）https://www.shortwave.com/pricing/ | 【不明】 | 専門職、チーム | メールの中だけ。高い。 |
| **Gemini in Workspace** | Gmail の「AI Inbox」が**メールから ToDo 候補を出す**。2026-01-08 発表。2026-10-15 に有料 Workspace へ。 | 【二次】Business Standard 14ドル/人/月などに含まれる https://coworker.ai/blog/gemini-enterprise-pricing | Workspace 全体が対象 | 会社、学校 | メール→ToDo は無料で付いてくる。ここで勝負しても勝てない。 https://workspaceupdates.googleblog.com/2026/10/gmails-ai-inbox-is-rolling-out-to-paid-Workspace-users.html |
| Microsoft 365 Copilot | Office 全体の AI。 | 【二次】30ドル/人/月（年契約）https://coworker.ai/blog/microsoft-copilot-enterprise-pricing | 【二次】有料1,500万席 https://techjacksolutions.com/ai-tools/microsoft-copilot/microsoft-copilot-vs-gemini/ | 会社 | 個人の数分には目を向けない。 |
| （参考）ChatGPT Pulse | 寝ている間に調べ、朝にカードで出す。Gmail と Google カレンダーをつなげる。 | 2025-09-25 に Pro 向け公開 https://openai.com/index/introducing-chatgpt-pulse/ | Plus への拡大は【不明】 | — | 朝の1回。待ち時間とは無関係。 |

この群のまとめ【推定】：
- 「集める」「分ける」「予定に入れる」は、強い会社がもう持っている。Gmail は標準でメールから ToDo を出す。
- どの製品も基準は**カレンダーの空き**。「AI の待ちが今始まった」という**出来事**を合図にする製品は、この群にはない。
- 依頼者の製品がこの群と同じ土俵（一元管理）で見られると、負ける。悩みは当たっている。

---

## 4. 群3：学生向け

| 製品 | 何をするか | 料金 | 規模 | 払う人 | 弱み |
|---|---|---|---|---|---|
| Shovel | Canvas・Brightspace・Moodle・Google Classroom と読み取り同期（約24時間ごと）。空き時間と必要時間を比べる。 | 【二次】月9.79ドル、年35〜39ドル。7日間お試し https://geekchamp.com/products/shovel/ 、https://dormway.app/blog/dormway-vs-shovel | 【二次】App Store 評価は約4.0（181件）。利用者数は【不明】 | 学生。大学がまとめて買う例もある（Purdue は全学生に無料）https://www.purdue.edu/teaching-learning/programs/sst/assets/Shovel---Overview.docx | 初期設定は PC が要る。Blackboard なし。 |
| MyStudyLife | 時間割・課題・試験のプランナー。 | 【事実】月6.99ドル、年39.99ドル https://apps.apple.com/app/id910639339 | 【自称】2,400万人の学生。別ページは「200万人超」で食い違う | 学生、保護者 | LMS の自動取りこみが弱い【推定】。 |
| Coursicle / DormWay / Planory / PassAI など | LMS 同期つきの課題トラッカー。無料から始められる。 | 多くは無料または低価格 | 【不明】 | 学生 | 乱立。差が小さい。 https://www.coursicle.com/blog/best-free-assignment-tracker/ |
| Notion（学生） | 学校メールで Plus が無料。AI は50%引き。課題管理テンプレートは多数。 | 無料 https://Notion.com/product/notion-for-education | — | 学生は払わない | 自分で組む手間。 |
| Penmark（日本） | シラバスから時間割。課題・出欠の管理。 | 無料 | 【自称】累計約50万インストール。「大学生の4人に1人」「2人に1人」と発表ごとに食い違う。2019年にシードで5,800万円 https://thebridge.jp/2019/11/penmark-seed-round-fundraise-calendar-app | 学生は払わない。収益源は【不明】 | LMS 連携の有無は確認できず【不明】。 |
| すごい時間割（日本） | 1,400万件超の授業データ。出欠・課題。 | 無料 | 【自称】国内ダウンロード No.1（2025年10月、data.ai 調べと記載）https://apps.apple.com/JP/app/id440720442 | 同上 | 同上。 |
| Duedle / Manaba Plus など | 大学別の Chrome 拡張。Moodle や manaba の締切を一覧にする。 | 無料 | 利用者数は【不明】 | — | 大学ごとに別物。個人開発。 https://chromewebstore.google.com/detail/duedle/bbepilmbnkgbjnpecphajobphmgopmjm |
| LMS 自体 | Moodle はカレンダーを iCal の URL で外に出せる。立命館は2026年度から moodle+R で締切のタイムラインを出す。 | — | — | 大学 | https://moodle.el.okayama-u.ac.jp/mod/book/view.php?id=127058&chapterid=10486&lang=en 、https://www.ritsumei.ac.jp/file.jsp?id=647729 |

この群のまとめ【推定】：
- 学生は払わない。払うのは大学か、広告主・採用企業。
- 「LMS の課題を集める」だけなら、無料アプリと LMS の標準機能で足りてきている。
- 「課題を数分のステップに割る」「AI を使っている最中に出す」は、この群の誰もやっていない。

---

## 5. 群4：すきま時間・集中・ビルド待ち

| 製品 | 何をするか | 料金 | 規模 | 学べること |
|---|---|---|---|---|
| Duolingo | 数分のレッスン。連続記録と通知で毎日戻す。 | 無料＋有料 | 【事実】2026年 Q3：DAU 6,490万（前年比+29%）、MAU 1.531億、有料1,310万人、売上3.09億ドル https://www.sec.gov/Archives/edgar/data/0001562088/000162828026069474/q3fy26duolingo9-30x26share.htm | 数分単位の作業は巨大な事業になる。ただし鍵は「自分から開く習慣」。待ちの穴埋めではない。 |
| RescueTime | 自動の時間記録と集中セッション。 | 【二次】無料 Lite、Solo 年払い7ドル/月 https://www.stackscored.com/pricing/time-tracking/rescuetime/ | 【不明】 | 記録だけでは行動は変わりにくい【推定】。 |
| Rize | AI つきの時間記録。休憩をすすめる。 | 【二次】月9.99〜49.99ドルの幅で記事ごとに違う https://www.saasworthy.com/product/rize-io | 【不明】 | 同上。 |
| Raycast Focus | 目標と時間を決め、アプリとサイトを止める。2025-01-16 公開。2026年6月に Windows へ。 | 【二次】Focus は無料との記述（紹介ブログ）https://samuelhorncom.pages.dev/posts/stop-losing-time-with-raycast-focus 。Pro は月8〜10ドル https://costbench.com/software/ai-productivity/raycast/ 。機能の説明は https://www.raycast.com/core-features/focus | 【二次】2024年に50万人超、累計調達4,782万ドル https://www.techlila.com/raycast-company-growth-funding-and-market-share-statistics/ | ランチャーの一機能として無料で入る。集中支援は単体では売りにくい。 |
| ロード画面のミニゲーム | ナムコが「ロード中のミニゲーム」の特許を持っていた（US 5,718,632）。2015-11-27 に失効。失効を祝うゲームジャムも開かれた。 | — | — | 失効後もロード画面のゲームは広がらなかった【推定】。業界はロード時間を消す方へ進んだ。 https://gamedeveloper.com/business/2015-the-year-we-get-loading-screen-mini-games-back |
| コンパイル待ち | xkcd 303「Compiling」は定番のネタ。itch.io に「ビルド待ち」を題材にしたゲームはある。 | — | — | コンパイル待ちを事業にした製品は見つからなかった【不明】。伸びたのは Hot Reload など「待ちを消す」道具。 https://xkcd.com/303/ |

この群のまとめ【推定】：
- 待ちの穴埋めは、歴史的に「機能」か「冗談」で終わってきた。事業になったのは、待ちを**消す**側。
- AI の待ちは少し違う。短い応答は速くなる。長い自律作業は伸びる。待ちは消えずに、形が二つに割れる（8 章）。

---

## 6. AI ベンダー自身がやる可能性

### 6-1. もう入っているもの

| ベンダー | 待ち時間に関わる機能 | 出どころ |
|---|---|---|
| Anthropic | **You should know**：長い作業の間、横のエージェントが会話を読み直し、見落としそうな点をプロンプト上に出す（標準はオフ）。**Prompt suggestions**：次の入力を提案。**Session recap**：3分以上離れると、戻ったときに1行の要約。**/btw**：作業中でも横で質問。**Mods**：第三者が待ち時間の画面を作れる。 | https://code.claude.com/docs/en/interactive-mode.md 、https://code.claude.com/docs/en/plugins/mods |
| Anthropic | 2026-02-04 に「Claude は広告なしを続ける」と表明。 | https://www.axios.com/2026/02/04/anthropic-ads-openai-super-bowl |
| OpenAI | Deep research は5〜30分。「席を離れてよい。終わったら通知する」と案内。Codex アプリは並行の司令室。**Codex pets**（2026年5月）は進み具合を知らせるペット。ChatGPT の広告は 2026-02-09 に米国の Free / Go で開始。位置は**回答の下**。生成中ではない。 | https://openai.com/index/introducing-deep-research/ 、https://gigazine.net/news/20260507-openai-codex-pets 、https://keywordseverywhere.com/news/chatgpt-updates/chatgpt-ads/ |
| Google | Gemini Deep Research は非同期。「PC を切ってもよい」。Gmail AI Inbox が ToDo 候補を出す。Antigravity は受信箱と通知。 | https://gemini.google/deep-research/ 、https://blog.google/products-and-platforms/products/gmail/gmail-is-entering-the-gemini-era/ |
| Cursor | Agents Window とクラウドエージェント。 | 2-6 節 |

### 6-2. 見立て【推定】

- **方向は3つにそろっている。** (1) 同じ作業の中に注意をとどめる（You should know、次の入力の提案）。(2) 別のエージェントを並行で走らせる。(3) 席を離れさせ、通知と要約で戻す。「関係ない自分の用事を出す」は、どのベンダーもやっていない。
- **Anthropic：自社で「別の用事」を出す可能性は低〜中。** 理由は3つ。待ち時間の遊びを求める Issue は返事なしで stale。広告なしの方針で、待ち時間を売る動機がない。そして Mods で第三者に任せる形を選んだ。ただし材料は全部ある。Gmail・カレンダー・Notion・Slack のコネクタ、ターンの状態、利用者の履歴。glance がすでにコネクタで予定と課題を出している。「公式の見本 mod」として出る可能性は残る。
- **OpenAI：待ち時間の広告は中。別の用事の提案は低〜中。** 広告の在庫を広げる動機がある。第三者（Chatwait、Kickbacks）が「待ちの枠は売れる」と先に示した。Pulse は Gmail とカレンダーを読むが、朝の1回。
- **Google：材料は最もそろうが、可能性は低〜中。** Gmail・カレンダー・Tasks・Classroom と Gemini を全部持つ。ただし製品が分かれていて、「Gemini が考えている間に Gmail の ToDo を出す」ような横ぐしの動きは見えない。
- **Cursor：低。** 並行と自律に全力。

まとめ：ベンダーが「待ち時間に自分の用事を出す」を1年以内に正面から入れる兆しは弱い。危ないのは別の形。**ベンダーが待ち時間そのものを変えてしまうこと**（並行化、非同期化、高速化）と、**Mods のような拡張路で誰でも同じ物を作れること**。

---

## 7. 空いている場所と、埋まっている場所

### 埋まっている（ここで戦わない）

| 場所 | 誰が押さえたか |
|---|---|
| 待ち時間の広告 | Kickbacks、Chatwait ほか6社以上 |
| Claude Code 内のゲーム・ペット・呼吸 | 無料 mod が数十 |
| 完了通知・承認待ちの通知 | 公式フック＋無料ツール多数＋買い切り20ドル級 |
| 並行エージェント管理 | Anthropic、OpenAI、Cursor、Google。独立系は買収か終了 |
| タスクの集約と自動の予定入れ | Motion、Reclaim、Akiflow、Sunsama、Notion |
| メール→ToDo | Gmail AI Inbox、Shortwave、Superhuman、Notion Mail |
| LMS の課題一覧 | Shovel、Coursicle、大学別の拡張、LMS 標準 |

### 空いている（見つからなかった）

| # | 場所 | 根拠 |
|---|---|---|
| a | **複数の AI をまたぐ待ち検知。** ChatGPT・Claude・Gemini のブラウザ、Claude Code、Cursor、Codex を1つのデスクトップ常駐で見る。 | 既存は面ごとに別物。Chrome 拡張（Chatwait、Drift）、Claude Code mod、VS Code 拡張（Kickbacks）。全部をまたぐのは Idlen が広告で主張するだけ。 |
| b | **中身が「自分の本当の用事」。** | 他は広告・ゲーム・呼吸・クイズ。glance は用事を出すが、常時表示で分解なし。 |
| c | **待ち時間の長さの予測と、作業の長さ合わせ。** | Taskhold はエージェントの残り時間を出す。idle-hands はしきい値を学ぶ。pi-eta は過去の実績で見積もりを直す（12件以上で有効）https://cdn.jsdelivr.net/npm/pi-eta@0.1.1/CALIBRATION.md 。だが「人に出す作業を長さで選ぶ」例はゼロ。エージェントは自分の所要時間を長く見積もりすぎる、という研究もある https://www.lesswrong.com/posts/eAbuPXbjakop5rSJx/your-agents-are-not-time-aware 。実測の履歴を持つ側が有利。 |
| d | **開発者ではない人。** 学生、事務職。ChatGPT や Gemini の Thinking、Deep Research を待つ人。 | 群2 のほぼ全部が開発者向け。チャット側は広告（Chatwait）と小さなゲームだけ。学生向けは群3 にあるが、AI の待ちとは結びついていない。 |
| e | **戻すところまでの設計。** 止める、どこまでやったか残す、AI の回答に戻す。 | ゲームではもうある（cc-arcade）。用事では例がない。 |

### 注意：空いているのは「難しいから」かもしれない【推定】

- 反対意見ははっきりしている。「文脈の切りかえが一番の敵」「待たずに次を投げる」。Super Productivity の記事も「10分未満の待ちで別のタスクを始めるな」と書く。
- 良いことで埋める系（Foyer、Bitty、quizwhile、idle-hands、Waiting on AI）は、どれも数字が出ていない。出たのはお金を配る系だけ。
- つまり「待ち時間に用事を出せば使われる」は、まだ誰も証明していない。最初に確かめるべきはここ。

---

## 8. 待ち時間そのものは残るか

- 短い応答は速くなる。【事実】Claude の fast mode は出力が最大2.5倍。https://platform.claude.com/docs/en/build-with-claude/fast-mode
- 長い自律作業は伸びる。【事実】METR の測定では、AI がこなせる作業の長さは2023年以降およそ131日で倍。https://metr.org/blog/2026-01-29-time-horizon-1-1/ 【二次】Claude Opus 4.6 は50%成功の長さが約14.5時間。
- Deep research は5〜30分。【事実】https://openai.com/index/introducing-deep-research/
- 規模の参考。【二次】ChatGPT は2026年2月に週9億人。2026年夏に10億人超との報道。https://www.eweek.com/news/chatgpt-hits-900m-weekly-users/

見立て【推定】：待ちは二つに割れる。「数秒〜数十秒」（何も出せない）と「数分〜数時間」（席を離れる、並行する）。数分の作業がちょうど入る「1〜10分」の帯は、コーディングエージェントの1ターン、Thinking モデル、Deep Research にある。この帯がどれだけ太いかは、公開の統計では分からなかった。依頼者自身の記録が、最初の独自データになる。

---

## 9. 依頼者の製品への含意（短く）【推定】

1. 「一元的なタスク管理」に見えると、群1 と Gmail に負ける。入口は「待ちの検知」と「1枚だけ」に寄せるほうが、どの競合とも重ならない。
2. 守れる強みになりうるのは、(a) 複数 AI をまたぐ検知、(c) 待ちの長さの実測と予測、の2つ。どちらも使うほどたまる。Mods で真似されにくいのもここ。
3. Claude Code の中は、mod として出すのが早い。ただしそこは無料の mod と同じ棚に並ぶ。差は中身（自分の用事）と長さ合わせで出すしかない。
4. 広告型と同じ画面を取り合う。利用者から見ると「待ち時間にお金がもらえる」対「待ち時間に用事が片づく」。後者の価値を数字で見せる必要がある。
5. 学生は払わない。払い手を誰にするか（本人、大学、別の誰か）は、群3 を見るかぎり難所。

---

## 10. 確かめられなかったこと

- X（旧 Twitter）上の話題。直接検索できなかった。
- 開発者や一般利用者が1日に AI を何分待っているか。測った調査は見つからず。
- Kickbacks の利用者数と報酬。作者談と規約の見積もりが食い違う。Anthropic / OpenAI の公式見解も見つからず。
- Chatwait の「約7万ユーザー」は Chrome ウェブストアの表示。実際に動いている人数は不明。
- Conductor の利用者数と買収額。非公開。
- Claude Code Mods の一般提供日（2026-10-02）と告知日。第三者記事のみ。公式ドキュメントは機能と版番号を確認した。
- Motion の調達額（3,800万ドルか6,000万ドルか）。Penmark と MyStudyLife の利用者数（自称が食い違う）。Amie の調達。TickTick の公式利用者数。
- Codex アプリの ChatGPT デスクトップ統合（1記事のみ）。Cursor の評価額や買収の報道（まとめサイトのみで、ここには載せていない）。
- Amp Free の現状。記事によって食い違う。
- Product Hunt の個別ページは一部が取得できなかった（404 / 403）。
- 日本の大学向けアプリの LMS 連携の有無。公式の説明を確認できず。
- ChatGPT Pulse の Plus への拡大。
