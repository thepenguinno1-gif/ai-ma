// テスト：待ち時間の分布。node --test steps/wait/test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { waitSurvival, priorSurvival, PRIOR_MEDIAN_MIN } from './survival.mjs'

test('記録がないときは仮の分布（中央値 3分45秒）を使う', () => {
  const S = waitSurvival([])
  assert.equal(S.samples, 0)
  assert.ok(Math.abs(S(PRIOR_MEDIAN_MIN) - 0.5) < 1e-9)
  assert.equal(S(2), priorSurvival(2))
})

test('記録が増えるほど、記録の分布に近づく', () => {
  const ev = Array.from({ length: 200 }, () => ({ type: 'arrival', waitSec: 30 }))
  const S = waitSurvival(ev)
  assert.equal(S.samples, 200)
  assert.ok(S(1) < 0.1, '30 秒の待ちばかりなら、1 分以上続く確率は小さい')
})
