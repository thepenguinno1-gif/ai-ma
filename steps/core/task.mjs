// 課題とステップの状態を扱う。どのグループも使う共通の部品（形の約束は docs/contracts.md）。
import { WAIT_MAX_MIN } from './schema.mjs'

// プランを課題に反映する。作り直しても、同じ題のステップの進み具合（済み・やりかけ・実績）は引き継ぐ。
export function applyPlan(task, plan, provider, now = new Date()) {
  const old = new Map((task.steps ?? []).map(s => [s.title, s]))
  task.steps = plan.steps.map(s => {
    const o = old.get(s.title)
    const { done, ...rest } = s
    return { ...rest, status: o?.status === 'done' || done ? 'done' : o?.status ?? 'todo', startedAt: o?.startedAt, doneAt: o?.doneAt, actualSec: o?.actualSec }
  })
  // まだ済んでいないステップの見積もりに要る質問だけを残す
  task.asks = plan.asks.filter(a => task.steps.some(s => s.needs === a.key && s.status !== 'done'))
  task.plan = { provider, generatedAt: now.toISOString(), note: plan.note }
  applyInputs(task)
  syncProgress(task, now)
  return task
}

// LMS の状態から、済みにできるステップに自動でチェックを付ける。付けた数を返す。
//   提出済み → すべてのステップ　／　投稿済み → doneBy が posted のステップ
// 個々のステップ（骨組みを書いた、など）は LMS からは分からないので、本人が完了を押す。
export function syncProgress(task, now = new Date()) {
  let n = 0
  for (const s of task.steps ?? []) {
    if (s.status === 'done') continue
    // submitted：LMS で提出済み　done：Notion で完了にした
    if (task.submitted === true || task.done === true || (task.posted === true && s.doneBy === 'posted')) {
      s.status = 'done'
      s.doneAt = now.toISOString()
      s.auto = true // LMS の状態から付けた印
      n++
    }
  }
  return n
}

// 本人が入力した情報（動画の長さなど）を、対応するステップの見積もりに入れる
export function applyInputs(task) {
  for (const s of task.steps ?? []) {
    const v = Number(task.inputs?.[s.needs])
    if (s.needs && v > 0) { s.estimateMin = v; s.fit = s.kind !== 'watch' && v <= WAIT_MAX_MIN ? 'wait' : 'block' }
  }
  return task
}

export const active = t => !t.done && t.submitted !== true && t.kind !== 'quiz-open'
export const ready = (t, s) => s.status !== 'done' && s.after.every(a => t.steps.find(x => x.id === a)?.status === 'done')

export function summary(task) {
  const left = (task.steps ?? []).filter(s => s.status !== 'done')
  const sum = f => left.filter(f).reduce((a, s) => a + (s.estimateMin ?? 0), 0)
  return {
    total: (task.steps ?? []).length, done: (task.steps ?? []).length - left.length,
    waitMin: sum(s => s.fit === 'wait'), blockMin: sum(s => s.fit === 'block'),
    unknown: left.filter(s => s.estimateMin === null).length,
  }
}

export function startStep(task, stepId, now = new Date()) {
  const s = task.steps.find(s => s.id === stepId)
  if (s && s.status !== 'done') { s.status = 'doing'; s.startedAt = now.toISOString() }
  return s
}
export function finishStep(task, stepId, now = new Date()) {
  const s = task.steps.find(s => s.id === stepId)
  if (!s) return null
  if (s.startedAt && s.status === 'doing') s.actualSec = Math.round((now - new Date(s.startedAt)) / 1000)
  s.status = 'done'
  s.doneAt = now.toISOString()
  return s
}
