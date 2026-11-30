#!/usr/bin/env node
// LMS から課題を取り込み、~/.aima/tasks.json を更新して一覧を表示する。
//   node intake/sync.mjs          取り込んで表示
//   node intake/sync.mjs --json   取り込んで JSON を出す
import { runSync } from './run.mjs'
import { listLines } from './list.mjs'

let r
try { r = await runSync({ log: m => console.error(m) }) } catch (e) { console.error(e.message); process.exit(1) }
if (process.argv.includes('--json')) { console.log(JSON.stringify(r.tasks, null, 2)); process.exit(0) }

console.log(`${r.tasks.length} 件を取り込みました（新規 ${r.fresh} 件）。`)
if (r.notion) console.log(`Notion：${r.notion.databases.join('、')} から ${r.notion.count} 件。`)
if (r.notionError) console.log(`注意：${r.notionError}`)
for (const e of r.errors) console.log(`注意：${e}`)
if (!r.connected) console.log('LMS とは未連携です。科目名・資料・提出状況は、アプリの「LMS と連携する」を押すと取れるようになります。')
else if (r.connectError) console.log(`注意：${r.connectError}`)
else if (r.report) {
  const p = r.report
  console.log(`LMS 連携：履修中 ${p.courses} 科目、科目名 ${p.named} 件、課題ページへのリンク ${p.linked} 件、資料 ${p.files} 個。`)
  if (p.skipped.length) console.log(`取らなかった資料：${p.skipped.join('、')}`)
  if (p.failed.length) console.log(`取れなかった資料：${p.failed.join('、')}`)
}
console.log()
for (const line of listLines(r.tasks)) console.log(line)
