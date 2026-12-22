// 評価のための記録。1行1件で ~/.aima/events.jsonl に足していく。人の行動は予測せず、起きたことだけを書く。
//   shown（出した）/ start（始めた）/ done（完了）/ dismiss（自分で閉じた）/ timeout（無視されて消えた）/ other（別のを選んだ）
//   submit（AIに送信した）/ arrival（回答が届いた）
//   ask（待ち時間の過ごし方を聞いた）/ answer（その答え）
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

// ---------- 試行の記録の書き出し ----------
// 参加者が出すファイルを作る。項目は下の表にあるものだけを写す（表にない項目は、あとから記録に足されても出ない）。
// 課題名・ステップ名・科目名・資料の名前は入れない。課題の番号とセッションの番号は、通し番号に置き換える。
// 質問の文字数は丸める。質問の文章は、もともと記録にない。
const num = (lo, hi) => v => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : undefined)
const bool = v => (typeof v === 'boolean' ? v : undefined)
const oneOf = (...list) => v => (list.includes(v) ? v : undefined)
// 文字数は上から 2 桁に丸める（1234 → 1200）。100 未満は 10 の単位
export const roundChars = v => { const n = num(0, 1e6)(v); if (n === undefined) return undefined; const u = n < 100 ? 10 : 10 ** (String(n).length - 2); return Math.round(n / u) * u }
// 待ち時間の過ごし方の質問の選択肢。順番と言葉は、1 週目も 2 週目も同じにする
export const ASK_CHOICES = [['wait', '待っていた'], ['task', '課題・勉強'], ['work', 'ほかの作業'], ['rest', 'スマホ・動画'], ['away', '席を外した']]
const ASK_KEYS = ASK_CHOICES.map(c => c[0])
export const EXPORT_SITES = ['chatgpt', 'claude', 'gemini', 'claude-code', 'shortcut']
const MIN = num(0, 6000), SEC = num(0, 864000), HOURS = num(-9000, 9000)
const KIND = oneOf('read', 'watch', 'write', 'solve', 'submit', 'check')
const REF = { task: 'task', step: 'step' }
export const EXPORT_FIELDS = {
  submit: { session: 'session', via: oneOf('sessions', 'extension', 'shortcut'), chars: roundChars, attach: bool, board: bool },
  arrival: { session: 'session', waitSec: SEC, idleSec: SEC },
  shown: { ...REF, estimateMin: MIN, dueInH: HOURS },
  start: { ...REF, estimateMin: MIN, dueInH: HOURS },
  done: { ...REF, estimateMin: MIN, actualSec: SEC, kind: KIND, duringWait: bool, manual: bool, via: oneOf('chat'), dueInH: HOURS, taskDone: bool },
  ask: { waitSec: SEC, idleSec: SEC },
  answer: { choice: oneOf(...ASK_KEYS, 'skip', 'none') },
  dismiss: REF, timeout: REF, other: REF, pause: REF,
  launch: { version: v => (/^\d+\.\d+\.\d+$/.test(v) ? v : undefined), platform: oneOf('darwin', 'win32', 'linux') },
  quit: {},
  'trial-join': {}, 'trial-leave': {},
}

export function exportEvents(events, { since = new Date(0), until = new Date(8.64e15) } = {}) {
  const tasks = new Map(), sessions = new Map()
  const taskNo = id => { if (!tasks.has(id)) tasks.set(id, `t${tasks.size + 1}`); return tasks.get(id) }
  const sessionNo = e => {
    const raw = String(e.session)
    if (!sessions.has(raw)) {
      const head = raw.split(':')[0]
      const site = EXPORT_SITES.includes(head) ? head : (e.via === 'sessions' || !raw.includes(':')) ? 'claude-code' : 'other'
      sessions.set(raw, `${site}:${sessions.size + 1}`)
    }
    return sessions.get(raw)
  }
  const out = []
  for (const e of events) {
    const fields = EXPORT_FIELDS[e.type]
    const at = new Date(e.at)
    if (!fields || isNaN(at) || at < since || at > until) continue
    const row = { at: at.toISOString().slice(0, 19) + 'Z', type: e.type }
    for (const [k, f] of Object.entries(fields)) {
      if (e[k] == null) continue
      const v = f === 'task' ? taskNo(String(e[k])) : f === 'session' ? sessionNo(e) : f === 'step' ? (/^s\d{1,3}$/.test(e[k]) ? e[k] : 's0') : f(e[k])
      if (v !== undefined) row[k] = v
    }
    out.push(row)
  }
  return out
}
