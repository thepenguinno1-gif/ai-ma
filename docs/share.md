# あいま(AI-ma)を人に配る

## 配るファイルを作る

```bash
cd app && npm run dist
```

```bash
cd app && npm run dist:win
```

`dist/` に3つできる。相手のパソコンに合わせて1つを渡す。Windows 用も Mac で作れる（Wine は要らない）。

| ファイル | 相手の Mac |
| --- | --- |
| `aima-0.1.0-arm64.dmg` | Apple のチップ（M1〜M4 など。2020年末以降のほとんど） |
| `aima-0.1.0-x64.dmg` | Intel のチップ |
| `aima-setup-0.1.0-x64.exe` | Windows（64 ビット） |

相手の Mac がどちらか分からないときは、「アップルメニュー →『この Mac について』の『チップ』の欄」を見てもらう。Apple M… なら arm64、Intel なら x64。

Windows 版は、Windows の実機ではまだ試していない。最初に渡す人に、隣で一緒に入れてもらうとよい。

## ダウンロードのページ

`site/index.html` は、開いた人のパソコン（Windows・Apple のチップの Mac・Intel の Mac）を見分けて、合うファイルを目立たせるページ。ファイルは公開リポジトリ `thepenguinno1-gif/aima-download` のリリースの「最新」から落とす。`cd app && npm run publish:download` で、ページを GitHub Pages に置き、dist/ のファイルをリリースに載せる。実行すると、ページとアプリが誰でも落とせる状態になる（アプリの中のコードも読める）。

## 新しい版の知らせ

アプリは起動のときと 1 日に 1 回、`aima-download` の最新のリリースの版を見る。自分より新しければ、壁に「新しい版があります」と出し、押すとダウンロードのページが開く。入れ替えは自分でしてもらう（設定と記録は `~/.aima` に残る）。問い合わせに、その PC の情報は付けない。この知らせは 0.1.7 から入るので、0.1.6 までを入れた人には別に知らせる。

新しい版を出すときは、`app/package.json` の `version` を上げてから配布ファイルを作り、リリースに載せる。版を上げないと知らせは出ない。

## 渡し方

1つ 120MB ほどある。AirDrop、Google ドライブなどの共有リンク、GitHub の Releases のどれかで渡す。GitHub のリポジトリは今は非公開なので、Releases で配るなら、公開にするか、相手をリポジトリに招待する。

## 受け取った人がすること

[docs/install.md](install.md) をそのまま渡せばよい。ターミナルは使わない。

1. Mac は dmg を開いて「あいま」を「アプリケーション」に入れる。Windows は exe をダブルクリックする
2. 1回目だけ、OS の確認を通す（下の「なぜ確認が出るか」）
3. 開くと「はじめの設定」が出るので、順に進める

## なぜ確認が出るか

Apple の開発者登録（年 99 ドル）をしていないので、アプリに Apple の証明が付いていない。そのため Mac では、1回目は「Apple は検証できませんでした」と出て、システム設定から「このまま開く」を押してもらう必要がある。Windows でも、コード署名の証明書がないので「Windows によって PC が保護されました」と出る。「詳細情報 → 実行」で入る。どちらも2回目からは出ない。

## 確認画面をなくす

Mac の確認画面は、Apple の開発者登録をして、アプリに署名と公証（Apple による検査）を付ければ出なくなる。お金をかけずに消す方法はない。

1. Apple Developer Program に個人で登録する（年 99 ドル。日本の料金は登録の画面に出る）。
2. Xcode の「Settings → Accounts → Manage Certificates」で「Developer ID Application」の証明書を作り、このMacのキーチェーンに入れる。
3. App Store Connect の「ユーザとアクセス → 統合 → App Store Connect API」でキーを作り、.p8 ファイルを落とす。
4. 環境変数 `APPLE_API_KEY`（.p8 の場所）・`APPLE_API_KEY_ID`・`APPLE_API_ISSUER` を入れて、`cd app && npm run dist:signed` を実行する。署名と公証を受けた dmg が `dist/` にできる。

Windows の青い画面は、コード署名の証明書（Microsoft の Trusted Signing は月 10 ドル前後）で署名すると出にくくなる。ダウンロードされた数が増えると、署名がなくても出なくなることもある。

## どのプランで、何が自動で動くか

| 使っているもの | 課題の分解 | 待ち時間の見張り |
| --- | --- | --- |
| Claude の Pro / Max（デスクトップアプリ） | 自動（アプリに入っている Claude Code を使う） | Claude Code は自動。チャットはブラウザなら拡張機能、アプリならショートカット |
| Claude の無料プラン | Gemini の無料キーを入れる（下） | ブラウザなら拡張機能、アプリならショートカット |
| ChatGPT の Plus / Pro など | Codex CLI が入っていれば自動。なければ Gemini の無料キーか OpenAI のキー | ブラウザなら拡張機能、アプリならショートカット |
| ChatGPT の無料プラン | Gemini の無料キー | ブラウザなら拡張機能、アプリならショートカット |
| Gemini（無料・有料） | Gemini の無料キー（Gemini CLI が入っていれば、それも使う） | ブラウザなら拡張機能 |
| どれも使わない | 決まった手順で分ける（AI なし） | ショートカット |

Gemini の API キーは、Google アカウントがあれば無料で作れる（Google AI Studio の「API キーを作成」）。はじめの設定の「キーを作る」から開ける。どのプランの人でも、これを入れておけば分解は自動で動く。

ChatGPT・Claude の月額プランは、チャットの画面でしか使えず、ほかのアプリから呼べない。月額プランのまま自動で分解できるのは、Claude Code（Claude の Pro / Max）と Codex CLI（ChatGPT のプラン）だけ。Codex CLI と Gemini CLI は入れるのにターミナルが要るので、はじめの設定では、ターミナルの要らない Gemini の無料キーを先に勧めている。

## 拡張機能について

ブラウザの ChatGPT・Claude・Gemini の待ち時間は、同梱の拡張機能（`extension/`）で見つける。Chrome ウェブストアには出していないので、はじめの設定の案内に従って「パッケージ化されていない拡張機能を読み込む」で入れてもらう。拡張機能が見るのは、停止ボタンが出ているかどうかと、送った質問の文字数・添付の有無だけ。文字数はページの中で数えて数だけを渡し、質問や返事の文章は送らず、残さない。合図は、その Mac の中のあいま（127.0.0.1:47815）にだけ送る。

ChatGPT・Claude・Gemini は画面の作りをときどき変える。変わると合図が届かなくなることがあるので、そのときは `extension/content.js` の見分け方を直す。

## Windows 版で Mac 版と違うところ

- Dock の代わりに、タスクトレイのアイコンを右クリックして操作する。
- ショートカットは Ctrl + Alt + A、探す・操作するは Ctrl + K。
- 拡張機能のページを開くボタンは、Chrome・Edge・Brave のうち入っているものを開く。
- Codex CLI・Gemini CLI は、npm で入れたもの（`%APPDATA%\npm`）を探す。Claude Code は、Claude デスクトップアプリに入っているものか、`%USERPROFILE%\.local\bin\claude.exe` を探す。
