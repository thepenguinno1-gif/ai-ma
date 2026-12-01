// テスト：選び方と見通し。node --test steps/optimize/test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePlan } from '../core/schema.mjs'
import { applyPlan, summary, startStep, finishStep, syncProgress } from '../core/task.mjs'
import { rulePlan } from '../decompose/rules.mjs'
import { rankSteps, pickNext } from './rank.mjs'
import { capacity, outlook, DEFAULTS } from './outlook.mjs'
import { waitSurvival } from '../wait/survival.mjs'

// ---------- 見通し ----------

const job = (id, dueISO, waitMin, blockMin, extra = {}) => ({ id, title: id, due: dueISO, steps: [
  ...(waitMin ? [{ id: 'w', title: 'w', after: [], status: 'todo', fit: 'wait', estimateMin: waitMin }] : []),
  ...(blockMin ? [{ id: 'b', title: 'b', after: [], status: 'todo', fit: 'block', estimateMin: blockMin }] : []),
], ...extra })

const CAP = { waitPerDay: 20, blockWeekday: 60, blockWeekend: 120 }

test('次のステップ：やりかけが最優先。あとは「緊急度 × 進む見込み」の大きい順', () => {
  const now = new Date('2026-11-17T01:00:00Z')
  const mk = (id, due, steps) => ({ id, title: id, due, steps: steps.map((s, i) => ({ id: `s${i + 1}`, title: `${id}-${i + 1}`, after: [], status: 'todo', fit: 'wait', estimateMin: 5, ...s })) })
  const far = mk('far', '2026-11-30T00:00:00Z', [{}, {}])
  const near = mk('near', '2026-11-18T00:00:00Z', [{ fit: 'block', estimateMin: 30 }, { after: ['s1'] }, { estimateMin: 4 }])
  // 締切が近い課題が先。まとまった時間のステップと、前提が済んでいないステップは出さない
  assert.equal(pickNext([far, near], { now }).step.title, 'near-3')
  assert.equal(pickNext([far, near], { now, skip: ['near#s3'] }).step.title, 'far-1')
  far.steps[1].status = 'doing'
  const p = pickNext([far, near], { now })
  assert.equal(p.step.title, 'far-2')
  assert.equal(p.reason, 'やりかけのステップです')
  assert.equal(pickNext([{ ...near, submitted: true }], { now }), null)
})

test('進む見込み：短すぎず長すぎないステップが選ばれる。少しの差では課題を入れ替えない', () => {
  const now = new Date('2026-11-17T01:00:00Z')
  const one = (id, est) => ({ id, title: id, due: '2026-11-25T00:00:00Z', steps: [{ id: 's1', title: id, after: [], status: 'todo', fit: 'wait', estimateMin: est }] })
  // 待ち時間の中央値が 3分45秒 のとき、p × S(p) は 5分あたりで最大になる（2分→1.4、5分→2.0、8分→1.8）
  const r = rankSteps([one('a2', 2), one('b5', 5), one('c8', 8)], { now })
  assert.deepEqual(r.map(c => c.task.id), ['b5', 'c8', 'a2'])
  assert.ok(Math.abs(r[0].gainMin - 5 * Math.pow(0.5, 5 / 3.75)) < 1e-9)
  // 待ち時間が長い人（ほぼ必ず8分以上続く）では、長いステップが選ばれる
  assert.equal(rankSteps([one('a2', 2), one('b5', 5), one('c8', 8)], { now, survival: () => 1 })[0].task.id, 'c8')
  // 点数が同じなら、直前に進めていた課題のまま
  assert.equal(rankSteps([one('x', 5), one('y', 5)], { now, lastTaskId: 'y' })[0].task.id, 'y')
  // 見通しが「間に合わない」課題は、緊急度が最大になる
  const late = { byTask: new Map([['a2', { status: 'late' }]]) }
  const top = rankSteps([one('a2', 2), one('b5', 5)], { now, outlook: late })[0]
  assert.equal(top.task.id, 'a2')
  assert.match(top.reason, /このままだと間に合いません/)
})

test('見通し：締切順に時間を割り当て、間に合う・余裕わずか・間に合わないを判定する', () => {
  const now = new Date(2026, 10, 17, 8, 0) // 火曜の朝8時（その日の時間をすべて使える）
  const at = (d, h) => new Date(2026, 10, d, h, 0).toISOString()
  const o = outlook([
    job('easy', at(24, 23), 30, 60),      // 1週間で 90分 → 余裕あり
    job('tight', at(18, 23), 10, 50),     // 明日の夜まで。今日の時間は late に取られるので、明日の夕方までかかる
    job('late', at(17, 23), 10, 200),     // 今日中に、まとまった時間が 200分要る（使えるのは 60分）
  ], CAP, now)
  assert.equal(o.byTask.get('late').status, 'late')
  assert.equal(o.byTask.get('late').shortMin, 144) // 23時締切なので、今日の60分のうち締切前に使えるのは 56分
  assert.equal(o.byTask.get('tight').status, 'tight')
  assert.equal(o.byTask.get('easy').status, 'ok')
  assert.equal(o.late, 1)
  assert.equal(o.today.blockMin, 60) // 今日のまとまった時間は、締切の早い順に埋まる（late に 56分、残りが tight に）
})

test('見通し：待ち時間向きのステップは、足りなければまとまった時間でも進められる。逆はできない', () => {
  const now = new Date(2026, 10, 17, 8, 0)
  const due = new Date(2026, 10, 17, 23, 59).toISOString()
  assert.equal(outlook([job('w', due, 60, 0)], CAP, now).byTask.get('w').status !== 'late', true)  // 待ち20分＋まとまった60分で足りる
  assert.equal(outlook([job('b', due, 0, 75)], CAP, now).byTask.get('b').shortMin, 15)             // まとまった時間は 60分しかない
  assert.equal(outlook([job('d', due, 0, 0)], CAP, now).byTask.size, 0)                              // ステップのない課題は対象外
})

test('見通し：課題を足すと、ほかの課題の判定がすぐ変わる', () => {
  const now = new Date(2026, 10, 17, 8, 0)
  const a = job('a', new Date(2026, 10, 19, 23, 0).toISOString(), 0, 150)
  assert.equal(outlook([a], CAP, now).byTask.get('a').status !== 'late', true)
  const added = job('new', new Date(2026, 10, 18, 23, 0).toISOString(), 0, 100) // 締切がより早い課題が入る
  assert.equal(outlook([a, added], CAP, now).byTask.get('a').status, 'late')
})

test('使える時間：記録が少ないうちは仮の値、たまったら実績から決める。待ち時間の分布も記録から作る', () => {
  const now = new Date('2026-11-20T12:00:00Z')
  const c0 = capacity([], {}, now)
  assert.equal(c0.waitPerDay, DEFAULTS.waitPerDay)
  assert.deepEqual(c0.assumed, { wait: true, block: true })
  const ev = []
  for (const d of [17, 18, 19]) for (let i = 0; i < 10; i++) ev.push({ at: `2026-11-${d}T03:${10 + i}:00Z`, type: 'arrival', waitSec: 300 })
  ev.push({ at: '2026-11-19T04:00:00Z', type: 'done', duringWait: true, estimateMin: 30 })
  const c = capacity(ev, { blockWeekday: 90, blockWeekend: 180 }, now)
  assert.equal(c.basis.waitMinPerDay, 50)          // 1日 10回 × 5分
  assert.equal(c.basis.util, 0.2)                  // 150分の待ちのうち、30分ぶんを進めた
  assert.equal(c.waitPerDay, 10)
  assert.deepEqual(c.assumed, { wait: false, block: false })
  const S = waitSurvival(ev)
  assert.equal(S.samples, 30)
  assert.ok(S(4) > S(6))                            // 5分の待ちが多いので、6分続く確率は下がる
})

// 速さの上限。手元の PC では 5 ミリ秒。自動テストの計算機は遅く、混み具合で揺れるので、AIMA_PERF_LIMIT_MS で広げる（.github/workflows/test.yml）。
// ねらいは、計算の量が課題の数に対して急に増える書き方（二重三重の繰り返しなど）を見つけること。PC の速さを測るのではない。
const PERF_LIMIT_MS = Number(process.env.AIMA_PERF_LIMIT_MS) || 5
test(`計算は瞬時：課題50件・ステップ500個でも、見通しと順位付けが ${PERF_LIMIT_MS} ミリ秒以内`, () => {
  const now = new Date(2026, 10, 17, 8, 0)
  const tasks = Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, title: `t${i}`, due: new Date(2026, 10, 18 + (i % 30), 23, 0).toISOString(),
    steps: Array.from({ length: 10 }, (_, k) => ({ id: `s${k}`, title: `s${k}`, after: k ? [`s${k - 1}`] : [], status: 'todo', fit: k % 3 ? 'wait' : 'block', estimateMin: 3 + (k % 6) })) }))
  outlook(tasks, CAP, now); rankSteps(tasks, { now }) // 1回目は準備運動
  // 20 回の平均を 5 回測り、いちばん速い回を使う（ほかの処理に割り込まれた回を除くため）
  const rounds = Array.from({ length: 5 }, () => {
    const t0 = performance.now()
    for (let i = 0; i < 20; i++) { const o = outlook(tasks, CAP, now); rankSteps(tasks, { now, outlook: o }) }
    return (performance.now() - t0) / 20
  })
  const ms = Math.min(...rounds)
  assert.ok(ms < PERF_LIMIT_MS, `${ms.toFixed(2)} ms（上限 ${PERF_LIMIT_MS} ms）`)
})

test('見通し：課題の中の順序を守る。前提が済むまで、その先のステップに時間を使えない', () => {
  const now = new Date(2026, 10, 17, 8, 0)
  const due = new Date(2026, 10, 19, 0, 0).toISOString() // 明日いっぱい（まとまった時間は2日で 120分）
  const steps = order => [
    { id: 'write', title: '本文を書く', after: [], status: 'todo', fit: 'block', estimateMin: 120 },
    { id: 'check', title: '見直す', after: order ? ['write'] : [], status: 'todo', fit: 'wait', estimateMin: 30 },
  ]
  // 順序がなければ、見直し30分は2日分の待ち時間（20分×2）に入る
  const free = outlook([{ id: 'r', title: 'r', due, steps: steps(false) }], CAP, now).byTask.get('r')
  assert.notEqual(free.status, 'late')
  // 順序があると、本文が終わる2日目まで待ち時間を使えない。1日目の待ち時間20分が無駄になり、見直しが10分入りきらない
  const ordered = outlook([{ id: 'r', title: 'r', due, steps: steps(true) }], CAP, now).byTask.get('r')
  assert.equal(ordered.status, 'late')
  assert.equal(ordered.shortMin, 10)
  assert.deepEqual(ordered.gate, ['本文を書く']) // 待ち時間向きのステップは、これが済むまで進められない
  assert.deepEqual(free.gate, [])
})

test('Notion のタスク：決まった手順では2ステップにし、所要時間がなければ質問する。重要度は緊急度に掛かる', () => {
  const now = new Date('2026-11-17T01:00:00Z')
  const t = { id: 'notion:1', source: 'notion', kind: 'task', title: '発表スライド作成', due: '2026-11-25T00:00:00Z' }
  applyPlan(t, normalizePlan(rulePlan(t)), 'rules')
  assert.deepEqual(t.steps.map(s => [s.title, s.fit, s.estimateMin]), [['最初の一手を1行で書く', 'wait', 3], ['発表スライド作成', 'block', null]])
  assert.match(t.asks[0].why, /間に合うかどうか/)
  const hinted = { ...t, id: 'notion:2', estimateHint: 120, steps: undefined }
  applyPlan(hinted, normalizePlan(rulePlan(hinted)), 'rules')
  assert.equal(hinted.steps[1].estimateMin, 120)
  assert.equal(hinted.asks.length, 0)
  // 同じ条件なら、重要度が高いほうを先に出す
  const mk = (id, weight) => ({ id, title: id, due: '2026-11-25T00:00:00Z', weight, steps: [{ id: 's1', title: id, after: [], status: 'todo', fit: 'wait', estimateMin: 5 }] })
  assert.equal(rankSteps([mk('low', 0.7), mk('high', 1.5), mk('mid', 1)], { now })[0].task.id, 'high')
  // Notion で完了にしたら、ステップも済みになる
  hinted.done = true
  syncProgress(hinted)
  assert.ok(hinted.steps.every(s => s.status === 'done'))
})
