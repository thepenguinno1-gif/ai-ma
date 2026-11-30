// テスト：共通（課題とステップの形・状態）。node --test steps/core/test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePlan, extractJSON } from './schema.mjs'
import { applyPlan, applyInputs, summary, startStep, finishStep, syncProgress } from './task.mjs'
import { rulePlan } from '../decompose/rules.mjs'
import { planFromText } from '../decompose/plan.mjs'

const forumTask = () => ({
  id: 'moodle:1@x', kind: 'due', title: 'Lecture 6 Assignment', courseName: 'スマート製造', due: '2026-11-18T14:59:00.000Z',
  description: 'Post your opinion by Nov 17 and comment by Nov 18.', url: 'https://x/mod/forum/view.php?id=1', posted: true,
  materials: [{ filename: 'Lec6.pdf', path: '/m/Lec6.pdf', origin: '同じ授業回の資料' }],
  related: [{ type: 'mediasite', name: 'Lec6_Part1', url: 'https://x/1' }],
})

test('AI の返事から JSON を取り出し、形を整える', () => {
  const raw = extractJSON('了解です。\n```json\n{"steps":[{"title":"骨組みを書く","kind":"write","estimateMin":5,"fit":"wait","after":["zz"]},{"title":"動画を見る","kind":"watch","estimateMin":null,"fit":"wait","needs":"video:a"},{"title":"本文を書く","estimateMin":30,"fit":"wait"}],"asks":[{"key":"video:a","label":"動画の長さ","unit":"分","why":"見積もれる"}]}\n```')
  const p = normalizePlan(raw)
  assert.deepEqual(p.steps.map(s => [s.id, s.fit, s.kind]), [['s1', 'wait', 'write'], ['s2', 'block', 'watch'], ['s3', 'block', 'check']])
  assert.deepEqual(p.steps[0].after, []) // 存在しない前提は外す
  assert.equal(p.asks.length, 1)
  assert.throws(() => normalizePlan({ steps: [] }))
})

test('作り直しても進み具合を引き継ぐ。入力した動画の長さが見積もりに入る', () => {
  const t = forumTask()
  t.posted = false
  applyPlan(t, normalizePlan(rulePlan(t)), 'rules')
  startStep(t, 's1', new Date('2026-11-17T01:00:00Z'))
  const s = finishStep(t, 's1', new Date('2026-11-17T01:03:30Z'))
  assert.equal(s.actualSec, 210)
  applyPlan(t, normalizePlan(rulePlan(t)), 'rules')
  assert.equal(t.steps[0].status, 'done')
  assert.equal(t.steps[0].actualSec, 210)
  const watch = t.steps.find(s => s.kind === 'watch')
  assert.equal(watch.estimateMin, null)
  assert.equal(summary(t).unknown, 1)
  t.inputs = { 'video:Lec6_Part1': 25 }
  applyInputs(t)
  assert.equal(watch.estimateMin, 25)
  assert.equal(watch.fit, 'block')
  assert.equal(summary(t).unknown, 0)
})

test('LMS で投稿・提出が済むと、対応するステップに自動でチェックが付く', () => {
  const forum = forumTask()
  forum.posted = false
  applyPlan(forum, normalizePlan(rulePlan(forum)), 'rules')
  assert.equal(forum.steps.filter(s => s.status === 'done').length, 0)
  forum.posted = true
  const n = syncProgress(forum)
  const left = forum.steps.filter(s => s.status !== 'done').map(s => s.title)
  assert.equal(n, forum.steps.length - 2)
  assert.deepEqual(left, ['ほかの人の投稿を2件読み、コメントしたい点を1つずつメモする', '1件にコメントを書いて投稿する']) // 返信は LMS から分からない
  assert.ok(forum.steps[0].auto)

  const report = { id: 'moodle:2@x', kind: 'assign-due', title: 'レポート', due: '2026-11-30T00:00:00.000Z', submitted: false }
  applyPlan(report, normalizePlan(rulePlan(report)), 'rules')
  startStep(report, 's1'); finishStep(report, 's1')
  report.submitted = true
  syncProgress(report)
  assert.ok(report.steps.every(s => s.status === 'done'))
  assert.equal(report.steps[0].auto, undefined) // 自分で完了したものは、そのまま
  assert.equal(syncProgress(report), 0)
})
