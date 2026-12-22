// テスト：記録。node --test steps/test-log.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { metrics } from './log.mjs'

test('指標：採用率、完了率、待ち時間で進んだ分数、見積もりの誤差、戻りの遅れ', () => {
  const at = s => new Date(Date.UTC(2026, 10, 17, 1, 0, s)).toISOString()
  const m = metrics([
    { at: at(0), type: 'submit' }, { at: at(1), type: 'shown' }, { at: at(3), type: 'start' },
    { at: at(200), type: 'arrival' }, { at: at(243), type: 'done', estimateMin: 5, actualSec: 240, duringWait: false },
    { at: at(260), type: 'submit' }, { at: at(261), type: 'shown' }, { at: at(270), type: 'timeout' },
    { at: at(280), type: 'done', estimateMin: 5, manual: true }, { at: at(281), type: 'done', estimateMin: 6, manual: true },
  ])
  assert.equal(m.manualDone, 2) // 一覧で済みにした分は、割合に入れない
  assert.equal(m.adoption, 0.5)
  assert.equal(m.completion, 1)
  assert.equal(m.waitMinDone, 0)
  assert.equal(m.estimateRatio, 0.8)
  assert.equal(m.returnLagSec, 60)
})

test('記録：壊れた行があっても、ほかの行は読む', async () => {
  const fsm = await import('node:fs'), osm = await import('node:os'), pathm = await import('node:path')
  const { readEvents } = await import('./log.mjs')
  const dir = fsm.mkdtempSync(pathm.join(osm.tmpdir(), 'aima-log-'))
  const file = pathm.join(dir, 'events.jsonl')
  // 2行目は、書いている途中で止まった形
  fsm.writeFileSync(file, ['{"at":"2026-11-20T00:00:00.000Z","type":"submit"}', '{"at":"2026-11-20T00:01:00.000Z","ty', '', '{"at":"2026-11-20T00:02:00.000Z","type":"arrival"}', ''].join('\n'))
  assert.deepEqual(readEvents(file).map(e => e.type), ['submit', 'arrival'])
  assert.deepEqual(readEvents(pathm.join(dir, 'ない.jsonl')), [])
  fsm.rmSync(dir, { recursive: true, force: true })
})

test('書き出し：課題名・ステップ名・もとの番号は出ない。表にない項目も出ない', async () => {
  const { exportEvents, roundChars } = await import('./log.mjs')
  const at = s => new Date(Date.UTC(2027, 0, 12, 1, 0, s)).toISOString()
  const ev = [
    { at: at(0), type: 'submit', session: 'chatgpt:1234567', via: 'extension', chars: 1234, attach: true, board: false, text: '質問の文章' },
    { at: at(1), type: 'shown', task: 'moodle:99@lms.example.ac.jp', step: 's2', estimateMin: 5 },
    { at: at(40), type: 'arrival', session: 'chatgpt:1234567', waitSec: 40 },
    { at: at(50), type: 'submit', session: '0b0c-uuid', via: 'sessions' },
    { at: at(60), type: 'done', task: 'moodle:99@lms.example.ac.jp', step: 's2', estimateMin: 5, actualSec: 240, kind: 'solve', duringWait: true, taskTitle: '線形代数 レポート3', stepTitle: '問2を解く', backTo: 'Google Chrome' },
    { at: at(61), type: 'done', task: 'notion:abc', step: '問2', manual: true, via: 'chat', kind: 'でたらめ' },
    { at: at(62), type: 'notion-done', task: 'notion:abc' },
    { at: at(63), type: 'なぞ', memo: 'x' },
    { at: 'こわれた日付', type: 'submit' },
  ]
  const out = exportEvents(ev)
  assert.deepEqual(out, [
    { at: '2027-01-12T01:00:00Z', type: 'submit', session: 'chatgpt:1', via: 'extension', chars: 1200, attach: true, board: false },
    { at: '2027-01-12T01:00:01Z', type: 'shown', task: 't1', step: 's2', estimateMin: 5 },
    { at: '2027-01-12T01:00:40Z', type: 'arrival', session: 'chatgpt:1', waitSec: 40 },
    { at: '2027-01-12T01:00:50Z', type: 'submit', session: 'claude-code:2', via: 'sessions' },
    { at: '2027-01-12T01:01:00Z', type: 'done', task: 't1', step: 's2', estimateMin: 5, actualSec: 240, kind: 'solve', duringWait: true },
    { at: '2027-01-12T01:01:01Z', type: 'done', task: 't2', step: 's0', manual: true, via: 'chat' },
  ])
  const text = JSON.stringify(out)
  for (const w of ['線形代数', '問2', 'moodle', 'notion', '1234567', 'uuid', 'Chrome', '質問']) assert.ok(!text.includes(w), `「${w}」が出ている`)
  assert.equal(roundChars(87), 90)
  assert.equal(roundChars(15678), 16000)
  assert.equal(roundChars('100'), undefined)
  assert.equal(exportEvents(ev, { since: new Date(at(55)) }).length, 2)
})

test('書き出した記録でも、待ち時間を AI ごとに組にできる', async () => {
  const { exportEvents } = await import('./log.mjs')
  const { waitSamples } = await import('./wait/survival.mjs')
  if (!waitSamples) return // 待ち時間を AI ごとに分ける変更が入る前は確かめない
  const at = s => new Date(Date.UTC(2027, 0, 12, 1, 0, s)).toISOString()
  const s = waitSamples(exportEvents([
    { at: at(0), type: 'submit', session: 'claude:77', via: 'extension', chars: 2550 },
    { at: at(30), type: 'arrival', session: 'claude:77', waitSec: 30 },
  ]))
  assert.deepEqual(s, [{ min: 0.5, site: 'claude', chars: 2600 }])
})

test('書き出し：待ち時間の過ごし方の答えは、決めた記号だけが出る', async () => {
  const { exportEvents, ASK_CHOICES } = await import('./log.mjs')
  const at = s => new Date(Date.UTC(2027, 0, 12, 1, 0, s)).toISOString()
  const out = exportEvents([
    { at: at(0), type: 'arrival', session: 'claude:1', waitSec: 90, idleSec: 75 },
    { at: at(1), type: 'ask', waitSec: 90, idleSec: 75, memo: '余計なもの' },
    { at: at(5), type: 'answer', choice: 'rest' },
    { at: at(6), type: 'answer', choice: '自由に書いた文' },
    { at: at(7), type: 'done', task: 'a', step: 's1', dueInH: -3.4, taskDone: true },
  ])
  assert.deepEqual(out.map(e => ({ ...e, at: undefined })), [
    { at: undefined, type: 'arrival', session: 'claude:1', waitSec: 90, idleSec: 75 },
    { at: undefined, type: 'ask', waitSec: 90, idleSec: 75 },
    { at: undefined, type: 'answer', choice: 'rest' },
    { at: undefined, type: 'answer' },
    { at: undefined, type: 'done', task: 't1', step: 's1', dueInH: -3, taskDone: true },
  ])
  assert.equal(ASK_CHOICES.length, 5)
})
