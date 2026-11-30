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
