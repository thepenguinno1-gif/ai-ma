#!/usr/bin/env node
// 初期設定：LMS のカレンダー URL を1回だけ登録する。
//   node intake/setup.mjs
// URL は ~/.aima/config.json に、本人だけが読める権限で保存する。画面にもログにも出さない。
import readline from 'node:readline/promises'
import { tasksFromICS } from './moodle.mjs'
import { lmsFetch } from './moodle-ws.mjs'
import { write, DIR } from './store.mjs'

console.log(`
LMS のカレンダー URL を登録します。次の手順で URL を取得してください。

  1. LMS にログインし、右上のユーザーメニューから「カレンダー」を開く
  2. ページ下部の「カレンダーをインポートまたはエクスポートする」を押す
  3. 「カレンダーをエクスポートする」を押す
  4. エクスポートするイベント：「すべてのイベント」
     期間：「最近および次の60日間」（いちばん長いもの）
  5. 「カレンダー URL を取得する」を押し、表示された URL をコピーする

この URL は、ログインなしであなたの予定を読める合言葉です。人に見せないでください。
`)

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const url = (await rl.question('URL を貼り付けて Enter：')).trim()
rl.close()

let u
try { u = new URL(url) } catch { console.error('URL として読めません。もう一度やり直してください。'); process.exit(1) }
if (u.protocol !== 'https:' || !u.pathname.endsWith('/calendar/export_execute.php') || !u.searchParams.get('authtoken')) {
  console.error('Moodle のカレンダー URL ではないようです（https://…/calendar/export_execute.php?…authtoken=… の形のはずです）。')
  process.exit(1)
}

process.stdout.write('取得を試しています… ')
const res = await lmsFetch(url).catch(e => ({ ok: false, status: String(e) }))
if (!res.ok) { console.error(`取得できませんでした（${res.status}）。`); process.exit(1) }
const text = await res.text()
if (!text.includes('BEGIN:VCALENDAR')) { console.error('カレンダーの形式ではありませんでした。URL を取り直してください。'); process.exit(1) }

const base = u.origin + u.pathname.replace(/\/calendar\/export_execute\.php$/, '')
const tasks = tasksFromICS(text, base)
write('config.json', { moodle: { calendarUrl: url, baseUrl: base } })
console.log(`OK。${tasks.length} 件の予定が読めました。`)
console.log(`設定を ${DIR}/config.json に保存しました。次は node intake/sync.mjs で一覧を取り込みます。`)
