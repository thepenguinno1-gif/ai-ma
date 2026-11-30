// 評価のための記録。1行1件で ~/.aima/events.jsonl に足していく。人の行動は予測せず、起きたことだけを書く。
//   shown（出した）/ start（始めた）/ done（完了）/ dismiss（自分で閉じた）/ timeout（無視されて消えた）/ other（別のを選んだ）
//   submit（AIに送信した）/ arrival（回答が届いた）
import fs from 'node:fs'
import path from 'node:path'
import { DIR } from '../intake/store.mjs'

export function logEvent(type, data = {}, now = new Date()) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  fs.appendFileSync(path.join(DIR, 'events.jsonl'), JSON.stringify({ at: now.toISOString(), type, ...data }) + '\n', { mode: 0o600 })
}

export function readEvents(file = path.join(DIR, 'events.jsonl')) {
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch { return [] }
  // 書きかけで壊れた行があっても、ほかの行は読む
  const out = []
  for (const l of text.split('\n')) { if (!l) continue; try { const e = JSON.parse(l); if (e && e.at && e.type) out.push(e) } catch {} }
  return out
}

// 指標をまとめる。since より後の記録だけを見る。
export function metrics(events, since = new Date(0)) {
  const ev = events.filter(e => new Date(e.at) >= since)
  const n = t => ev.filter(e => e.type === t).length
  // 一覧で丸を押して済みにした分（manual）は、ボードから始めたものではないので割合には入れない
  const done = ev.filter(e => e.type === 'done' && !e.manual)
  const ratios = done.filter(e => e.actualSec > 0 && e.estimateMin > 0).map(e => e.actualSec / 60 / e.estimateMin).sort((a, b) => a - b)
  // 戻りの遅れ：回答到着から次の送信まで
  const lags = []
  let arrivedAt = null
  for (const e of ev) {
    if (e.type === 'arrival') arrivedAt = new Date(e.at)
    else if (e.type === 'submit' && arrivedAt) { lags.push((new Date(e.at) - arrivedAt) / 1000); arrivedAt = null }
  }
  lags.sort((a, b) => a - b)
  const median = a => (a.length ? a[Math.floor((a.length - 1) / 2)] : null)
  return {
    shown: n('shown'), started: n('start'), done: done.length, manualDone: ev.filter(e => e.type === 'done' && e.manual).length, dismissed: n('dismiss'), ignored: n('timeout'),
    adoption: n('shown') ? n('start') / n('shown') : null,           // 採用率
    completion: n('start') ? Math.min(1, done.length / n('start')) : null, // 完了率
    waitMinDone: done.filter(e => e.duringWait).reduce((a, e) => a + (e.estimateMin ?? 0), 0), // 待ち時間で進んだ分数
    estimateRatio: median(ratios),                                   // 実際 ÷ 見積もり の中央値
    returnLagSec: median(lags),                                      // 戻りの遅れの中央値
  }
}
