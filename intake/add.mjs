#!/usr/bin/env node
// 課題に、自分で資料やメモを足す。LMS の外で配られた資料（授業中の配布物、メール、Slack など）のため。
//   node intake/add.mjs                         番号付きの一覧を出す
//   node intake/add.mjs 2 ~/Downloads/a.pdf     2番の課題にファイルを足す（複数可）
//   node intake/add.mjs 2 --note "図は手書き可"  2番の課題にメモを足す
// ファイルは ~/.aima/materials/manual/ にコピーする。元のファイルは動かさない。
import fs from 'node:fs'
import path from 'node:path'
import { read, write, DIR } from './store.mjs'
import { listLines, upcoming } from './list.mjs'

export function addMaterials(tasks, taskId, files, note, now = new Date()) {
  const t = tasks.find(t => t.id === taskId)
  if (!t) throw new Error('その課題が見つかりません')
  const added = []
  for (const src of files) {
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new Error(`ファイルが見つかりません：${src}`)
    const dir = path.join(DIR, 'materials', 'manual', t.id.replace(/[^A-Za-z0-9_-]/g, '_'))
    fs.mkdirSync(dir, { recursive: true })
    const dest = path.join(dir, path.basename(src))
    fs.copyFileSync(src, dest)
    const m = { id: `manual:${path.basename(src)}`, source: 'manual', name: path.basename(src), filename: path.basename(src), path: dest, size: fs.statSync(dest).size, addedAt: now.toISOString() }
    t.materials = [...(t.materials ?? []).filter(x => x.id !== m.id), m]
    added.push(m.filename)
  }
  if (note) t.notes = [...(t.notes ?? []), { text: note, addedAt: now.toISOString() }]
  return { task: t, added }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tasks = read('tasks.json', [])
  const [num, ...rest] = process.argv.slice(2)
  if (!num) { for (const l of listLines(tasks)) console.log(l); console.log('\n使い方：node intake/add.mjs <番号> <ファイル…>　または　node intake/add.mjs <番号> --note "メモ"'); process.exit(0) }
  const target = upcoming(tasks)[Number(num) - 1]
  if (!target) { console.error('その番号の課題はありません。番号なしで実行すると一覧が出ます。'); process.exit(1) }
  const i = rest.indexOf('--note')
  const note = i >= 0 ? rest[i + 1] : ''
  const files = (i >= 0 ? rest.slice(0, i) : rest).map(f => path.resolve(f.replace(/^~(?=\/)/, process.env.HOME)))
  try {
    const r = addMaterials(tasks, target.id, files, note)
    write('tasks.json', tasks)
    console.log(`「${r.task.title}」に${r.added.length ? ` ${r.added.join('、')} ` : ''}${note ? 'メモ' : ''}を足しました。`)
  } catch (e) { console.error(e.message); process.exit(1) }
}
