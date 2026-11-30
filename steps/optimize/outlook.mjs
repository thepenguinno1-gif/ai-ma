// 見通しの計算：今ある課題が、すべて締切に間に合うかを確かめる。
//
// 考え方（docs/selection.md）
//   使える時間を2種類に分ける。
//     待ち時間：AIの回答待ちで進められる分。待ち時間向きのステップにしか使えない
//     まとまった時間：本人が1日に課題へ使える時間。どのステップにも使える
//   締切の早い課題から順に、1日ずつ時間を割り当てていく（締切順の割り当て）。
//   課題の中の順序も守る。前提のステップが済むまで、その先のステップには時間を割り当てない。
//   たとえば「本文を書く（まとまった時間）」の後にしかできない「見直す（待ち時間向き）」は、
//   本文が終わる日まで待ち時間を使えない。
//   1人で作業する場合、締切順に割り当てて間に合わないなら、どの順番でも間に合わない。
//   だから、ここで「足りない」と出た課題は、時間を増やすか内容を減らすしかない。
//
// 計算は足し算と並べ替えだけなので、課題が数十件あっても 1 ミリ秒かからない。タスクが変わるたびに解き直す。

const DAY_START_H = 8     // 1日のうち、作業できるとみなす時間帯（8時〜24時）
const DAY_HOURS = 16
const HORIZON_DAYS = 60
export const DEFAULTS = { waitPerDay: 20, blockWeekday: 60, blockWeekend: 120, util: 0.4 }

const median = a => (a.length ? [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)] : null)
const dayKey = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`

// 1日に使える時間を決める。
//   待ち時間で進められる分 ＝（1日のAI待ち時間の合計の中央値）×（そのうち実際にステップへ使えた割合）
//   記録が3日分に満たないうちは、仮の値を使う。まとまった時間は本人の入力を使い、未入力なら仮の値を使う。
export function capacity(events, settings = {}, now = new Date()) {
  const since = now - 14 * 86400e3
  const perDay = new Map()
  let waitMin = 0, usedMin = 0
  for (const e of events) {
    const at = new Date(e.at)
    if (at < since) continue
    if (e.type === 'arrival' && e.waitSec > 0) {
      perDay.set(dayKey(at), (perDay.get(dayKey(at)) ?? 0) + e.waitSec / 60)
      waitMin += e.waitSec / 60
    } else if (e.type === 'done' && e.duringWait && e.estimateMin) usedMin += e.estimateMin
  }
  const days = [...perDay.values()]
  const measured = days.length >= 3
  const util = measured && waitMin > 0 ? Math.min(0.8, Math.max(0.1, usedMin / waitMin)) : DEFAULTS.util
  return {
    waitPerDay: measured ? Math.round(median(days) * util) : DEFAULTS.waitPerDay,
    blockWeekday: settings.blockWeekday ?? DEFAULTS.blockWeekday,
    blockWeekend: settings.blockWeekend ?? DEFAULTS.blockWeekend,
    assumed: { wait: !measured, block: settings.blockWeekday == null || settings.blockWeekend == null },
    basis: { days: days.length, waitMinPerDay: measured ? Math.round(median(days)) : null, util: Math.round(util * 100) / 100 },
  }
}

const isActive = t => !t.done && t.submitted !== true && t.kind !== 'quiz-open' && t.steps?.length

// 課題ごとに、間に合うかどうかを判定する。
//   ok：間に合う見込み　tight：間に合うが余裕が小さい　late：このままでは間に合わない　done：残りなし
export function outlook(tasks, cap, now = new Date()) {
  const jobs = tasks.filter(t => isActive(t) && new Date(t.due) > now).map(t => {
    const left = t.steps.filter(s => s.status !== 'done')
    // 済んでいないステップごとに、残りの分数と、まだ済んでいない前提を持つ
    const items = left.filter(s => s.estimateMin).map(s => ({ id: s.id, title: s.title, fit: s.fit, rem: s.estimateMin, after: (s.after ?? []).filter(a => left.some(x => x.id === a)) }))
    return { id: t.id, due: new Date(t.due), items, unknown: left.filter(s => s.estimateMin == null).length, finishAt: null, total: items.reduce((a, s) => a + s.rem, 0) }
  }).sort((a, b) => a.due - b.due)
  const EPS = 1e-9
  const remaining = j => j.items.reduce((a, s) => a + s.rem, 0)
  for (const j of jobs) if (j.total === 0) j.finishAt = now

  const today = { blockMin: 0, waitMin: 0, spillMin: 0 }
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const lastDue = jobs.length ? jobs[jobs.length - 1].due : now
  for (let k = 0; k < HORIZON_DAYS; k++) {
    const dayStart = new Date(midnight.getTime() + k * 86400e3)
    if (dayStart > lastDue) break
    const from = new Date(Math.max(now, dayStart.getTime() + DAY_START_H * 3600e3))
    const end = new Date(dayStart.getTime() + 24 * 3600e3)
    if (from >= end) continue
    const frac = (end - from) / (DAY_HOURS * 3600e3)
    const weekend = dayStart.getDay() === 0 || dayStart.getDay() === 6
    const W = cap.waitPerDay * frac
    const B = (weekend ? cap.blockWeekend : cap.blockWeekday) * frac
    let usedW = 0, usedB = 0
    for (const j of jobs) {
      if (remaining(j) <= EPS || j.due <= from) continue
      // この日のうち、この課題の締切より前に使える割合
      const f = Math.min(1, (Math.min(j.due, end) - from) / (end - from))
      for (const s of j.items) {
        if (s.rem <= EPS) continue
        // 前提が済んでいないステップには、まだ時間を割り当てない（同じ日のうちに前提が終われば、続けて進められる）
        if (s.after.some(a => j.items.find(x => x.id === a)?.rem > EPS)) continue
        if (s.fit === 'wait') {
          const a = Math.min(s.rem, Math.max(0, W * f - usedW))     // 待ち時間向き → 待ち時間で
          s.rem -= a; usedW += a
          const c = Math.min(s.rem, Math.max(0, B * f - usedB))     // 足りない分は、まとまった時間で
          s.rem -= c; usedB += c
          if (k === 0) { today.waitMin += a; today.spillMin += c }
        } else {
          const b = Math.min(s.rem, Math.max(0, B * f - usedB))     // まとまった時間が要る分 → まとまった時間で
          s.rem -= b; usedB += b
          if (k === 0) today.blockMin += b
        }
      }
      if (remaining(j) <= EPS) {
        // その日のどのあたりで終わるかを、使った時間の割合から見積もる
        const at = new Date(from.getTime() + (end - from) * Math.min(1, (usedW + usedB) / Math.max(EPS, W + B)))
        j.finishAt = new Date(Math.min(at, j.due))
      }
    }
  }

  const byTask = new Map()
  for (const j of jobs) {
    const shortMin = Math.round(remaining(j))
    const marginH = j.finishAt ? (j.due - j.finishAt) / 3600e3 : null
    const spanH = (j.due - now) / 3600e3
    const status = j.total === 0 ? 'done' : shortMin > 0 ? 'late' : marginH < 12 || marginH / spanH < 0.15 ? 'tight' : 'ok'
    byTask.set(j.id, { status, shortMin, finishAt: j.finishAt?.toISOString() ?? null, marginH: marginH == null ? null : Math.round(marginH * 10) / 10, unknown: j.unknown, totalMin: j.total })
  }
  for (const k of Object.keys(today)) today[k] = Math.round(today[k])
  // 待ち時間向きのステップが残っているのに、前提のステップが済んでいないために今は進められない課題
  for (const t of tasks) {
    const v = byTask.get(t.id)
    if (!v) continue
    const left = t.steps.filter(s => s.status !== 'done')
    const blocked = s => (s.after ?? []).some(a => left.some(x => x.id === a))
    const waits = left.filter(s => s.fit === 'wait')
    v.gate = waits.length && waits.every(blocked) ? [...new Set(waits.flatMap(s => s.after).filter(a => left.some(x => x.id === a)))].map(a => left.find(x => x.id === a).title) : []
  }
  return { byTask, today, late: jobs.filter(j => byTask.get(j.id).status === 'late').length, tight: jobs.filter(j => byTask.get(j.id).status === 'tight').length }
}
