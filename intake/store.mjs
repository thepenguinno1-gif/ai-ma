// 設定と課題一覧の置き場所。カレンダーの URL は合言葉を含むので、リポジトリの外に、本人だけが読める権限で置く。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const DIR = process.env.AIMA_HOME || path.join(os.homedir(), '.aima')
const file = name => path.join(DIR, name)

// 読めないとき（ファイルがない・書きかけで壊れた）は、1つ前の控え（.bak）を試し、それもなければ fallback を返す
export function read(name, fallback) {
  for (const f of [file(name), file(name) + '.bak']) {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch {}
  }
  return fallback
}
// 書きかけで止まっても元のファイルが壊れないよう、別名で書いてから置き換える。
// 設定と課題一覧は、置き換える前の版を控え（.bak）に残す
const KEEP_BACKUP = new Set(['config.json', 'tasks.json'])
export function write(name, data) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  const f = file(name), tmp = `${f}.${process.pid}.tmp`
  const text = JSON.stringify(data, null, 2) + '\n'
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600 })
    if (KEEP_BACKUP.has(name)) { try { JSON.parse(fs.readFileSync(f, 'utf8')); fs.copyFileSync(f, f + '.bak'); fs.chmodSync(f + '.bak', 0o600) } catch {} }
    fs.renameSync(tmp, f)
  } catch {
    // 置き換えられないとき（Windows でほかのアプリがファイルをつかんでいる、など）は、じかに書く
    try { fs.rmSync(tmp, { force: true }) } catch {}
    fs.writeFileSync(f, text, { mode: 0o600 })
  }
  try { fs.chmodSync(f, 0o600) } catch {}
}

// 時間のかかる処理（取り込み・分解）の結果を、今のファイルに重ねる。
//   before：処理を始めたときの課題　after：処理を終えたときの課題　latest：今ファイルにある課題
// 処理が変えた項目だけを latest に写す。処理の間に人が変えた項目（済みの印・メモなど）は、処理が触っていなければ残る。
// 同じ項目を両方が変えていたら、onConflict(項目名, 人の値, 処理の値, 始めの値) で決める（なければ処理の値）。
export function mergeChanges(before, after, latest, onConflict = null) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const b = new Map(before.map(t => [t.id, t])), l = new Map(latest.map(t => [t.id, t]))
  const out = []
  for (const a of after) {
    const base = b.get(a.id), cur = l.get(a.id)
    if (!cur) { if (!base) out.push(a); continue }        // 処理の間に人が消した課題は戻さない。新しく取れた課題は足す
    const t = { ...cur }
    for (const k of new Set([...Object.keys(base ?? {}), ...Object.keys(a)])) {
      if (same(base?.[k], a[k])) continue                 // 処理が触っていない項目
      const v = !same(base?.[k], cur[k]) && onConflict ? onConflict(k, cur[k], a[k], base?.[k]) : a[k]
      if (v === undefined) delete t[k]; else t[k] = v
    }
    out.push(t)
  }
  // 処理の間に足された課題（before にも after にもない）は残す
  const ids = new Set(after.map(t => t.id))
  for (const t of latest) if (!ids.has(t.id) && !b.has(t.id)) out.push(t)
  return out
}
