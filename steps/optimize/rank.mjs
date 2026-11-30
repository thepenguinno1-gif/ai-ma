// 待ち時間に出すステップを選ぶ（最適化）。考え方は docs/selection.md にある。
import { active, ready, summary } from '../core/task.mjs'
import { priorSurvival } from '../wait/survival.mjs'

// 待ち時間に出すステップの順位を決める。考え方は docs/selection.md にある。
//
//   点数 ＝ 緊急度 × 進む見込み × 切り替えの割引
//     進む見込み ＝ p × S(p)      p はステップの見積もり時間、S(p) はAIの待ち時間が p 分以上続く確率
//                                短すぎると少ししか進まず、長すぎると待ち時間内に終わらない。その釣り合いを取る
//     緊急度     ＝ 1 / max(余裕時間, 2時間)   余裕時間＝締切までの時間−残りの作業時間。見通しが「間に合わない」なら最大にする
//     切り替えの割引 ＝ 直前と違う課題なら 0.85 倍   少しの差では課題を入れ替えない
//
//   候補は、各課題の「済んでいない・待ち時間向き・前提が済んでいる」先頭のステップ1つ。やりかけがあれば最優先。
// opts.survival は S(p)、opts.outlook は見通しの結果。skip は「別の」で飛ばしたもの。
export const SWITCH_DISCOUNT = 0.85
export const MIN_SLACK_H = 2
const defaultSurvival = priorSurvival

export function rankSteps(tasks, { lastTaskId = null, now = new Date(), skip = [], survival = defaultSurvival, outlook = null } = {}) {
  const cands = []
  for (const t of tasks) {
    if (!active(t) || new Date(t.due) < now || !t.steps?.length) continue
    const sm = summary(t)
    const remainMin = sm.waitMin + sm.blockMin
    const slackMin = (new Date(t.due) - now) / 60000 - remainMin
    const open = s => !skip.includes(`${t.id}#${s.id}`)
    const doing = t.steps.find(s => s.status === 'doing' && open(s))
    const next = doing ?? t.steps.find(s => open(s) && s.fit === 'wait' && s.estimateMin && ready(t, s))
    if (!next) continue
    const verdict = outlook?.byTask.get(t.id)?.status ?? 'ok'
    const p = next.estimateMin ?? 0
    const prob = survival(p)
    // weight は本人が付けた重要度（Notion の「重要度」など）。高 1.5、中 1、低 0.7
    const urgency = (t.weight ?? 1) / Math.max(verdict === 'late' ? 0 : slackMin / 60, MIN_SLACK_H)
    const same = t.id === lastTaskId
    cands.push({
      task: t, step: next, doing: !!doing, same, verdict, slackMin, remainMin,
      prob, gainMin: p * prob, urgency,
      score: urgency * p * prob * (same || !lastTaskId ? 1 : SWITCH_DISCOUNT),
    })
  }
  cands.sort((a, b) => (a.doing !== b.doing ? (a.doing ? -1 : 1) : b.score - a.score))
  for (const c of cands) {
    const h = (new Date(c.task.due) - now) / 3600000
    const left = h < 24 ? `締切まであと ${Math.max(1, Math.round(h))} 時間` : `締切まであと ${Math.floor(h / 24)} 日`
    c.reason = c.doing ? 'やりかけのステップです' : c.verdict === 'late' ? `このままだと間に合いません・${left}` : c.verdict === 'tight' ? `余裕わずか・${left}` : left
  }
  return cands
}
export const pickNext = (tasks, opts) => rankSteps(tasks, opts)[0] ?? null
