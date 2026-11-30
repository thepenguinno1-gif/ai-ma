#!/usr/bin/env node
// 初期設定：Notion のどのデータベースからタスクを取るかを、1回だけ登録する。
//   node intake/notion-setup.mjs
// 合言葉（インテグレーションのシークレット）は ~/.aima/config.json に、本人だけが読める権限で保存する。画面には出さない。
import readline from 'node:readline'
import { createNotion, listDatabases, detectMap, buildFilter, projectTargets, isProjectDb } from './notion.mjs'
import { read, write, DIR } from './store.mjs'

console.log(`
Notion と連携します。先に Notion 側で次の準備をしてください（1回だけ）。

  1. https://www.notion.so/profile/integrations を開き、「新しいインテグレーション」を作る
     種類は「内部」。機能は「コンテンツを読み取る」と「コンテンツを更新」（済んだタスクに完了の印を付けるのに使う）
  2. 作ったインテグレーションの「内部インテグレーションシークレット」をコピーする
  3. Notion で、タスクを入れているデータベースを開く
     右上の「…」→「接続」→ 作ったインテグレーションを追加する
     タスクから「所属プロジェクト」のようにつながっているデータベースがあれば、そちらにも同じように接続する
     （接続しないと、つながりの列が読めません）

シークレットは、あなたの Notion を読める合言葉です。人に見せないでください。
`)

// 入力した文字を画面に出さずに受け取る
function askHidden(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    process.stdout.write(question)
    rl._writeToOutput = () => {}
    rl.question('', v => { rl.close(); process.stdout.write('\n'); resolve(v.trim()) })
  })
}
const ask = question => new Promise(resolve => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  rl.question(question, v => { rl.close(); resolve(v.trim()) })
})

const token = await askHidden('シークレットを貼り付けて Enter（文字は表示されません）：')
if (!token) { console.error('入力がありませんでした。'); process.exit(1) }
const notion = createNotion(token)

let dbs
try { dbs = await listDatabases(notion) } catch (e) { console.error(`Notion に接続できませんでした（${e.message}）。シークレットを確かめてください。`); process.exit(1) }
if (!dbs.length) { console.error('共有されているデータベースがありません。手順3の「接続」を確かめてください。'); process.exit(1) }

// 所属プロジェクトのつながり先は、タスクの整理に使う情報なので、取り込み元には選ばせない
const projects = projectTargets(dbs)
console.log('\nインテグレーションに共有されているデータベース：')
dbs.forEach((d, i) => console.log(`  ${i + 1}. ${d.title}${isProjectDb(projects, d.id) ? '　（プロジェクト。タスクの整理に使うので選ばなくて大丈夫です）' : ''}`))
const picks = (await ask('\nタスクを取り込むデータベースの番号（複数ならカンマ区切り）：')).split(/[,\s、]+/).map(Number).filter(n => dbs[n - 1])
  .filter(n => !isProjectDb(projects, dbs[n - 1].id) || (console.log(`「${dbs[n - 1].title}」はプロジェクトなので、取り込み元にはしません。`), false))
if (!picks.length) { console.error('番号を読めませんでした。'); process.exit(1) }

const LABEL = { title: '名前', due: '期限', scheduled: '実施予定', doneCheckbox: '完了のチェック', status: 'ステータス', estimate: '所要時間', importance: '重要度', project: 'プロジェクト', memo: 'メモ' }
const databases = []
for (const n of picks) {
  const d = dbs[n - 1]
  const map = detectMap(d.properties)
  console.log(`\n「${d.title}」の列を、次のように読みます。`)
  for (const [k, label] of Object.entries(LABEL)) console.log(`  ${label.padEnd(8, '　')} ← ${map[k] ?? '（なし）'}${k === 'status' && map.doneValues.length ? `　完了とみなす値：${map.doneValues.join('、')}` : ''}`)
  if (!map.title || !(map.due || map.scheduled)) { console.error('  名前の列か、日付の列（期限・実施予定）が見つからないので、このデータベースは使えません。'); continue }
  try {
    const r = await notion('POST', `/databases/${d.id}/query`, { filter: buildFilter(map), page_size: 100 })
    console.log(`  → 期限か実施予定が入っていて、完了していないページ：${r.results.length}${r.has_more ? ' 件以上' : ' 件'}`)
  } catch (e) { console.error(`  読み取りを試せませんでした（${e.message}）`); continue }
  databases.push({ id: d.id, title: d.title, map })
}
if (!databases.length) process.exit(1)

if (!/^(y|yes|はい|)$/i.test(await ask('\nこの内容で保存しますか？（Enter で保存、n でやめる）：'))) { console.log('保存しませんでした。'); process.exit(0) }
const cfg = read('config.json', {})
cfg.notion = { token, databases }
write('config.json', cfg)
console.log(`保存しました（${DIR}/config.json）。アプリの「課題を取り込む」か node intake/sync.mjs で取り込みます。`)
console.log('列の対応を変えたいときは、config.json の notion.databases[].map を書き換えてください。')
