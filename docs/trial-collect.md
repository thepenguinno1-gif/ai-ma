# 試行の記録を集める

試行（1/11〜1/24）で、参加者の記録とアンケートを集めるやり方。受け口を作るのはリーダーで、1 回だけ行う。

## 集め方の全体

1. 入口は同意書のフォーム。答えた人に、ダウンロードのページを案内する。
2. 試行版を初めて開くと、「試行に参加しますか」と聞く。送るもの・送らないものを見せる。同意しなければ、何も送らない。
3. 参加者のアプリは、記録を PC の中にためる（`~/.aima/events.jsonl`）。
4. 同意した人のアプリは、1 日 1 回、記録を自動で送る。前に送ってから 20 時間たっていれば、起動の少しあとか 3 時間ごとの見回りで送る。失敗したら次の回に送り直す。
5. 送った先は、リーダーの Google ドライブのフォルダ。1 回の送信が 1 つのファイルになる。毎回、その時点の記録の全部（決めた項目だけ）が入るので、分析では番号ごとにいちばん新しいファイルを使う。
6. 参加は、設定の「試行の記録」でいつでもやめられる。やめるときは「参加をやめますか」と聞き、閉じただけでは何も変えない。同じ場所で、送る中身をファイルに保存して確かめられる。「今すぐ送る」もある。
7. 番号を使うアンケート（試行のあとのアンケートなど）は、設定の「アンケートに答える」から開く。参加者の番号が入った状態で開くので、記録と同じ人として結べる。

送る中身は [contracts.md](contracts.md) の「試行で出してもらう記録」にある。質問や返事の文章、課題名、ステップ名、名前は入らない。

## 受け口を作る（Google Apps Script）

お金はかからない。リーダーの Google アカウントで行う。

1. Google ドライブに、記録をためるフォルダを作る。共有は、メンバー 7 人のアカウントを 1 人ずつ足す（閲覧者）。「リンクを知っている全員」にはしない。フォルダを開いたときのアドレス（`https://drive.google.com/drive/folders/…`）の `folders/` の後ろがフォルダの ID。`?` から後ろは入れない。Apps Script のアドレス（`script.google.com/…/projects/…`）の ID はスクリプトの ID なので、使えない。
2. https://script.google.com で「新しいプロジェクト」を作り、下のコードを貼る。
3. 左の歯車「プロジェクトの設定」→「スクリプト プロパティ」に、`FOLDER_ID` という名前でフォルダの ID を入れる。
4. 右上の「デプロイ」→「新しいデプロイ」→ 種類は「ウェブアプリ」。「次のユーザーとして実行」は自分、「アクセスできるユーザー」は「全員」にする。
5. 出てきたウェブアプリの URL（`https://script.google.com/macros/s/…/exec`）を控える。

```js
// あいまの試行の記録を受け取り、フォルダに 1 件 1 ファイルで置く
function doPost(e) {
  const reply = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON)
  try {
    const text = e.postData.contents
    if (text.length > 3000000) return reply({ ok: false, error: '大きすぎます' })
    const d = JSON.parse(text)
    if (d.format !== 'aima-trial-1' || !/^[A-Z2-9]{6}$/.test(d.code) || !Array.isArray(d.events)) return reply({ ok: false, error: '形が違います' })
    const folder = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER_ID'))
    const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd-HHmmss')
    folder.createFile('aima-trial-' + d.code + '-' + stamp + '.json', text)
    return reply({ ok: true })
  } catch (err) {
    return reply({ ok: false, error: '受け取れませんでした' })
  }
}

// 設定を確かめる。上の関数の欄で test を選んで「実行」を押す
function test() {
  const id = PropertiesService.getScriptProperties().getProperty('FOLDER_ID')
  if (!id) return Logger.log('FOLDER_ID が入っていません')
  const type = DriveApp.getFileById(id).getMimeType()
  Logger.log(type === 'application/vnd.google-apps.folder' ? 'フォルダです' : 'フォルダではありません：' + type)
}
```

## うまくいかないとき

- デプロイで「このアプリは Google で確認されていません」と出る。自分で書いたスクリプトには必ず出る。「詳細」→「（プロジェクトの名前）（安全ではないページ）に移動」→「許可」で進む。
- 先に `test` を実行して、ログに「フォルダです」と出ることを確かめる。フォルダでないものの ID を入れると、送信のたびに「受け取れませんでした」になる。
- コードを直したら、「デプロイ」→「デプロイを管理」→ 鉛筆 →「新バージョン」→「デプロイ」で出し直す。「新しいデプロイ」を選ぶと、URL が別のものになる。スクリプト プロパティの入れ替えだけなら、出し直しは要らない。
- 原因が分からないときは、`'受け取れませんでした'` を一時的に `String(err)` に替えて出し直すと、エラーの中身が返る。分かったら戻す。

「全員」にするのは、参加者に Google のログインをさせないため。URL を知っている人は誰でも送れるが、読むことはできない。形の違うものと大きすぎるものは受け取らない。フォルダの ID はスクリプトの設定に置き、このリポジトリには書かない。

## 試行版に入れる

配布ファイルを作る前に、`app/trial.json` を書き換える。この書き換えはコミットしない（受け口の URL を公開のリポジトリに置かないため）。

```json
{
  "boardFrom": "2027-01-18T00:00:00+09:00",
  "ask": true,
  "uploadUrl": "https://script.google.com/macros/s/…/exec",
  "surveyUrl": "https://docs.google.com/forms/d/e/…/viewform?usp=pp_url&entry.123456={code}"
}
```

| 項目 | 意味 |
| --- | --- |
| `boardFrom` | この日時より前は、記録だけ取ってボードを出さない（1 週目） |
| `ask` | 返事が届いたときに、待ち時間の過ごし方を聞く。1 週目も 2 週目も同じ条件で聞く |
| `uploadUrl` | 受け口の URL。入っている版だけが、参加を聞き、同意した人の記録を自動で送る。`null` のときは「記録を書き出す」（ファイルに保存するだけ）になる |
| `surveyUrl` | アンケートの URL。`{code}` が参加者の番号に替わる。Google フォームの「事前入力した URL を取得」で作り、番号の欄の値を `{code}` にする |

作ったら、自分のアプリで参加に同意し、設定の「中身を見る・今すぐ送る」を 1 回押して、ドライブのフォルダにファイルができることを確かめる。

## 待ち時間の過ごし方の質問

- 返事が届いたときに、ボードに「待ち時間は何をしていましたか」と出る。選択肢は「待っていた」「課題・勉強」「ほかの作業」「スマホ・動画」「席を外した」。
- 聞くのは 30 秒以上の待ちだけ。1 日 4 回まで、前の質問から 20 分あける。押さなければ 15 秒で消える。
- その待ちの間にボードの「始める」を押していたら、聞かない（課題をしていたと分かるため）。
- 残るのは選んだ記号だけ。文章を書く欄はない。

あわせて、返事が届いたときに「キーボードとマウスに最後に触れてからの秒数」を残す。PC の前にいたかどうかの目安になる。何を操作していたか、どのアプリを開いていたかは見ない。

## 同意書に書くこと

- 集める項目（[contracts.md](contracts.md) の表のとおり）と、集めない項目。
- 同意した人の記録を、1 日 1 回、自動で送ること。設定でいつでもやめられること。送る中身を自分で見られること。
- 送った先はリーダーの Google ドライブのフォルダで、見られるのはメンバー 7 人だけであること。
- 参加者の番号はでたらめな 6 文字で、名前と結び付けないこと。
- 待ち時間の過ごし方を 1 日に数回聞くこと。答えなくてよいこと。
