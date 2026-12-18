// テスト：分解。node --test steps/decompose/test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizePlan, extractJSON } from '../core/schema.mjs'
import { applyPlan, applyInputs, summary, syncProgress } from '../core/task.mjs'
import { rulePlan } from './rules.mjs'
import { buildPrompt } from './prompt.mjs'
import { makePlan, planFromText } from './plan.mjs'

const forumTask = () => ({
  id: 'moodle:1@x', kind: 'due', title: 'Lecture 6 Assignment', courseName: 'スマート製造', due: '2026-11-18T14:59:00.000Z',
  description: 'Post your opinion by Nov 17 and comment by Nov 18.', url: 'https://x/mod/forum/view.php?id=1', posted: true,
  materials: [{ filename: 'Lec6.pdf', path: '/m/Lec6.pdf', origin: '同じ授業回の資料' }],
  related: [{ type: 'mediasite', name: 'Lec6_Part1', url: 'https://x/1' }],
})

test('決まった手順：投稿済みのフォーラム課題は、残りがコメントだけになる', () => {
  const p = normalizePlan(rulePlan(forumTask()))
  const left = p.steps.filter(s => !s.done).map(s => s.title)
  assert.deepEqual(left, ['ほかの人の投稿を2件読み、コメントしたい点を1つずつメモする', '1件にコメントを書いて投稿する'])
  assert.equal(p.asks[0].key, 'video:Lec6_Part1')
  assert.match(p.asks[0].why, /見積もり/)
})

test('依頼文：解答を書かせない決まりと資料の場所が入る', () => {
  const cli = buildPrompt(forumTask(), 'cli')
  assert.match(cli, /解答や文章そのものは書かないでください/)
  assert.match(cli, /\/m\/Lec6\.pdf/)
  assert.match(buildPrompt(forumTask(), 'paste'), /添付するファイルです：Lec6\.pdf/)
})

test('Claude Code が使えなければ決まった手順に切り替え、理由を返す', async () => {
  const ok = await makePlan(forumTask(), { run: async () => '{"steps":[{"title":"コメント先を決める","kind":"read","estimateMin":4,"fit":"wait"}]}' })
  assert.equal(ok.provider, 'claude-cli')
  assert.equal(ok.task.steps[0].status, 'todo')
  const ng = await makePlan(forumTask(), { run: async () => { throw Object.assign(new Error('Claude Code にログインしていません'), { code: 'not-logged-in' }) } })
  assert.equal(ng.provider, 'rules')
  assert.equal(ng.code, 'not-logged-in')
  const no = await makePlan({ ...forumTask(), noAI: true }, { run: async () => { throw new Error('呼ばれないはず') } })
  assert.equal(no.provider, 'rules')
})

test('貼り付けた返事からも取り込める', () => {
  const t = planFromText(forumTask(), 'こちらです {"steps":[{"title":"コメントを書く","kind":"write","estimateMin":6,"fit":"wait"}]} 以上')
  assert.equal(t.plan.provider, 'paste')
})

test('AI：Gemini・OpenAI・Claude の API に、資料の PDF を添付して送り、返事の文字を取り出す', async () => {
  const { runGeminiApi, runOpenAiApi } = await import('./providers.mjs')
  const { runAnthropicApi } = await import('./anthropic-api.mjs')
  const files = [{ name: 'a.pdf', data: 'QUJD' }]
  let seen
  const fake = (status, json) => async (url, init) => { seen = { url: String(url), headers: init.headers, body: JSON.parse(init.body) }; return { ok: status < 400, status, json: async () => json } }
  assert.equal(await runGeminiApi('分けて', { key: 'k1', files, fetchImpl: fake(200, { candidates: [{ content: { parts: [{ text: '{"steps":[]}' }] } }] }) }), '{"steps":[]}')
  assert.equal(seen.headers['x-goog-api-key'], 'k1')
  assert.equal(seen.body.contents[0].parts[0].inline_data.mime_type, 'application/pdf')
  await assert.rejects(runGeminiApi('x', { key: 'bad', fetchImpl: fake(403, {}) }), e => e.code === 'bad-key')
  await assert.rejects(runGeminiApi('x', { key: 'k', fetchImpl: fake(429, {}) }), e => e.code === 'quota')
  assert.equal(await runOpenAiApi('分けて', { key: 'k2', files, fetchImpl: fake(200, { output_text: 'OK' }) }), 'OK')
  assert.equal(seen.headers.authorization, 'Bearer k2')
  assert.equal(seen.body.input[0].content[0].type, 'input_file')
  // Claude API：SDK を差し替えて、document ブロックと断られたときの扱いを見る
  class FakeAnthropic {
    constructor(o) { this.key = o.apiKey; FakeAnthropic.last = this; this.beta = { messages: { create: async req => { FakeAnthropic.req = req; return FakeAnthropic.res } } } }
  }
  FakeAnthropic.APIError = class extends Error {}
  FakeAnthropic.AuthenticationError = class extends FakeAnthropic.APIError {}
  FakeAnthropic.RateLimitError = class extends FakeAnthropic.APIError {}
  FakeAnthropic.res = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'こたえ' }] }
  assert.equal(await runAnthropicApi('分けて', { key: 'k3', files, Anthropic: FakeAnthropic }), 'こたえ')
  assert.equal(FakeAnthropic.last.key, 'k3')
  assert.equal(FakeAnthropic.req.messages[0].content[0].type, 'document')
  assert.equal(FakeAnthropic.req.fallbacks, 'default')
  FakeAnthropic.res = { stop_reason: 'refusal', content: [] }
  await assert.rejects(runAnthropicApi('x', { key: 'k', Anthropic: FakeAnthropic }))
})

test('AI：自動のときは使えるものを順に試し、すべて失敗したら決まった手順で分ける', async () => {
  const fail = async () => { throw new Error('つながらない') }
  const r = await makePlan(forumTask(), { keys: { gemini: 'k' }, runners: { 'claude-cli': fail, 'codex-cli': fail, 'gemini-cli': fail, 'gemini-api': async () => '{"steps":[{"title":"読む","kind":"read","estimateMin":4,"fit":"wait"}]}' } })
  assert.equal(r.provider, 'gemini-api')
  const r2 = await makePlan(forumTask(), { keys: {}, runners: { 'claude-cli': fail } })
  assert.equal(r2.provider, 'rules')
  assert.match(r2.fallback, /Claude Code：つながらない/)
})

test('自動で選ぶとき、ログインしていないと分かっている AI は試さない', async () => {
  const { makePlan } = await import('./plan.mjs')
  const calls = []
  const ok = JSON.stringify({ steps: [{ id: 's1', title: '読む', estimateMin: 3, fit: 'wait', kind: 'read', after: [] }], asks: [] })
  const runners = { 'claude-cli': async () => { calls.push('claude'); throw Object.assign(new Error('ログインしていません'), { code: 'not-logged-in' }) }, 'gemini-api': async () => { calls.push('gemini'); return ok } }
  const task = () => ({ id: 't', title: '課題', due: new Date(Date.now() + 86400e3).toISOString() })
  const r1 = await makePlan(task(), { runners })
  assert.equal(r1.provider, 'gemini-api')
  assert.deepEqual(calls, ['claude', 'gemini'])
  calls.length = 0
  const r2 = await makePlan(task(), { runners, exclude: ['claude-cli'] })
  assert.equal(r2.provider, 'gemini-api')
  assert.deepEqual(calls, ['gemini'])
})

test('依頼文：過去の課題10件で見つけた分け方の決まりが入る', () => {
  const p = buildPrompt({ title: 'Homework report 1', courseName: '計画アルゴリズム', due: '2026-04-20T00:00:00+09:00' }, 'paste')
  for (const w of ['ふつうの学生を基準', '小問ごとにステップを分けます', '自分の案を出す課題', '図を描く課題', '計算する課題', 'プログラムを書く課題', 'ヒント', '回数か最小の形で区切ります', '採点基準と提出の条件'])
    assert.ok(p.includes(w), `「${w}」が入っていない`)
})

import { measure, ratio } from './compare.mjs'

test('比べる道具：見積もりの合計と待ち向きの時間を数え、基準の時間との比を出す', () => {
  const m = measure({ steps: [{ estimateMin: 5, fit: 'wait' }, { estimateMin: 25, fit: 'block' }, { estimateMin: null, fit: 'wait' }] })
  assert.equal(m.estimateMin, 30)
  assert.equal(m.waitMin, 5)
  assert.equal(m.unknown, 1)
  assert.equal(ratio(m, { actualMin: 30, typicalMin: 60 }), 0.5)
  assert.equal(ratio(m, {}), null)
  assert.equal(m.shallow, false)
  assert.equal(measure({ steps: [{ kind: 'read', estimateMin: 5, fit: 'wait' }, { kind: 'check', estimateMin: 3, fit: 'wait' }] }).shallow, true)
})

test('依頼文：資料があれば読んでから分ける決まりが入る', () => {
  assert.ok(buildPrompt({ title: 'x' }, 'cli').includes('分ける前に必ず全部を開いて読みます'))
})

test('資料があるのに読まずに終わったら、1 回だけ頼み直す', async () => {
  const shallow = '{"steps":[{"title":"PDFを開く","kind":"read","estimateMin":5,"fit":"wait"},{"title":"順番を決める","kind":"check","estimateMin":3,"fit":"wait"}]}'
  const full = '{"steps":[{"title":"(1)を解く","kind":"solve","estimateMin":8,"fit":"wait"},{"title":"(2)を解く","kind":"solve","estimateMin":8,"fit":"wait"},{"title":"見直す","kind":"check","estimateMin":4,"fit":"wait"}]}'
  const prompts = []
  const t = { id: 'a', title: 'Report', due: '2026-04-20T00:00:00+09:00', materials: [{ filename: 'r.pdf', path: '/m/r.pdf' }] }
  const r = await makePlan(t, { provider: 'claude-cli', runners: { 'claude-cli': async p => { prompts.push(p); return prompts.length === 1 ? shallow : full } } })
  assert.equal(prompts.length, 2)
  assert.ok(prompts[1].includes('頼み直し'))
  assert.equal(r.task.steps.length, 3)
  const r2 = await makePlan({ ...t, materials: [] }, { provider: 'claude-cli', runners: { 'claude-cli': async () => shallow } })
  assert.equal(r2.task.steps.length, 2, '資料がなければ頼み直さない')
})
