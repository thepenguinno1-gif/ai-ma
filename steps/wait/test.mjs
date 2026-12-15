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

import { waitSamples, predictClass, classOf, classAccuracy } from './survival.mjs'

// 見本：ChatGPT は 30 秒、Claude は 5 分で返ってくる
const pairs = (site, sec, k, chars) => Array.from({ length: k }, (_, i) => [
  { type: 'submit', session: `${site}:${i}`, via: 'extension', ...(chars ? { chars } : {}) },
  { type: 'arrival', session: `${site}:${i}`, waitSec: sec },
]).flat()

test('送信と到着を、同じセッションどうしで組にする', () => {
  const s = waitSamples(pairs('claude', 300, 2, 1500))
  assert.equal(s.length, 2)
  assert.deepEqual(s[0], { min: 5, site: 'claude', chars: 1500 })
})

test('AI ごとに分けて推定する。条件がなければ今までどおり全体を使う', () => {
  const ev = [...pairs('chatgpt', 30, 30), ...pairs('claude', 300, 30)]
  assert.equal(predictClass(waitSurvival(ev, { site: 'chatgpt' })), '1分未満')
  assert.equal(predictClass(waitSurvival(ev, { site: 'claude' })), '数分')
  assert.equal(waitSurvival(ev).samples, 60)
})

test('同じ条件の記録が少ないうちは、全体の記録を使う', () => {
  const ev = [...pairs('chatgpt', 30, 30), ...pairs('gemini', 600, 2)]
  assert.equal(waitSurvival(ev, { site: 'gemini' }).samples, 32)
})

test('質問の長さで分けて推定する', () => {
  const ev = [...pairs('claude', 20, 20, 50), ...pairs('claude', 600, 20, 3000)]
  assert.equal(predictClass(waitSurvival(ev, { chars: 80 })), '1分未満')
  assert.equal(predictClass(waitSurvival(ev, { chars: 2500 })), 'それ以上')
})

test('区分の当たる割合を出す。AI で分けると当たりが増える', () => {
  assert.equal(classOf(0.5), '1分未満')
  assert.equal(classOf(3), '数分')
  assert.equal(classOf(8), 'それ以上')
  const ev = [...pairs('chatgpt', 30, 30), ...pairs('claude', 300, 30)]
  const withSite = classAccuracy(ev)
  const without = classAccuracy(ev, { useSite: false, useChars: false })
  assert.equal(withSite.n, 60)
  assert.ok(withSite.rate > without.rate)
  assert.equal(classAccuracy([]).rate, null)
})
