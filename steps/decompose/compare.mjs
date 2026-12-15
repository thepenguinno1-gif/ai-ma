#!/usr/bin/env node
// 分解の質を比べる。過去の課題をまとめて分解し、見積もりと実際の時間を並べる。
//   node steps/decompose/compare.mjs ~/aima-cases          決まった手順と、今の依頼文の AI で比べる
//   node steps/decompose/compare.mjs ~/aima-cases --old    直す前の依頼文の AI も足す
//   node steps/decompose/compare.mjs ~/aima-cases --rules  AI を使わず決まった手順だけ
// フォルダには cases.json と資料の PDF を置く。課題の中身が入るので、フォルダはリポジトリの外に置く。
// 結果は同じフォルダの results.json と results.csv に書く。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { normalizePlan, extractJSON, WAIT_MAX_MIN } from '../core/schema.mjs'
import { rulePlan } from './rules.mjs'
import { buildPrompt } from './prompt.mjs'
import { askProvider, skippedMaterials, RETRY_NOTE } from './plan.mjs'

const OLD_COMMIT = '9ba5ac2' // 直す前の依頼文がある版

// 1 つのプランを数字にまとめる
export function measure(plan) {
  const steps = plan.steps ?? []
  const est = steps.reduce((a, s) => a + (Number(s.estimateMin) || 0), 0)
  const wait = steps.filter(s => s.fit === 'wait')
  return {
    steps: steps.length,
    estimateMin: est,
    waitSteps: wait.length,
    waitMin: wait.reduce((a, s) => a + (Number(s.estimateMin) || 0), 0),
    unknown: steps.filter(s => s.estimateMin == null).length,
    longest: Math.max(0, ...steps.map(s => Number(s.estimateMin) || 0)),
    tooLongWait: wait.filter(s => (Number(s.estimateMin) || 0) > WAIT_MAX_MIN).length,
    // 資料を読まずに「開いて確かめる」だけで終わったプラン
    shallow: steps.length <= 3 && steps.every(s => s.kind === 'read' || s.kind === 'check'),
  }
}

// 見積もりの合計と、基準の時間（ふつうの人の時間があればそれ、なければ本人の時間）の比
export const ratio = (m, c) => { const base = c.typicalMin ?? c.actualMin; return base ? m.estimateMin / base : null }

async function oldBuildPrompt(root) {
  const src = execFileSync('git', ['show', `${OLD_COMMIT}:steps/decompose/prompt.mjs`], { cwd: root, encoding: 'utf8' })
  const file = path.join(os.tmpdir(), `aima-old-prompt-${Date.now()}.mjs`)
  fs.writeFileSync(file, src)
  return (await import(pathToFileURL(file).href)).buildPrompt
}

// アプリと同じく、資料を読まずに終わったら 1 回だけ頼み直す（--noretry で頼み直さない）
async function aiPlan(task, build, retry = true) {
  const dirs = [...new Set((task.materials ?? []).map(m => path.dirname(m.path)))]
  const ask = async (extra = '') => normalizePlan(extractJSON(await askProvider('claude-cli', { cliPrompt: build(task, 'cli') + extra, dirs })))
  const plan = await ask()
  return retry && skippedMaterials(plan, task) ? ask(RETRY_NOTE) : plan
}

async function main() {
  const args = process.argv.slice(2)
  const dir = path.resolve((args.find(a => !a.startsWith('--')) ?? '').replace(/^~(?=$|\/)/, os.homedir()))
  if (!fs.existsSync(path.join(dir, 'cases.json'))) { console.error('cases.json のあるフォルダを指定してください'); process.exit(1) }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
  const cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'))
  for (const c of cases) for (const m of c.materials ?? []) m.path = path.resolve(dir, m.path)

  const ways = [['rules', t => normalizePlan(rulePlan(t))]]
  if (!args.includes('--rules')) {
    if (args.includes('--old')) { const b = await oldBuildPrompt(root); ways.push(['ai-old', t => aiPlan(t, b, !args.includes('--noretry'))]) }
    ways.push(['ai-new', t => aiPlan(t, buildPrompt, !args.includes('--noretry'))])
  }

  const results = []
  for (const c of cases) {
    console.log(`\n${c.id} ${c.title}（本人 ${c.actualMin ?? '?'}分${c.typicalMin ? `・ふつう ${c.typicalMin}分` : ''}）`)
    for (const [name, make] of ways) {
      let plan, error = ''
      try { plan = await make(c) } catch (e) { error = e.message }
      if (!plan) { console.log(`  ${name}：失敗（${error}）`); results.push({ id: c.id, way: name, error }); continue }
      const m = measure(plan)
      const r = ratio(m, c)
      console.log(`  ${name}：${m.shallow ? '【資料を読まずに終わった】' : ''}${m.steps}個・合計 ${m.estimateMin}分${r ? `（基準の ${r.toFixed(2)} 倍）` : ''}・待ち向き ${m.waitSteps}個 ${m.waitMin}分`)
      for (const s of plan.steps) console.log(`    ${s.fit === 'wait' ? '待' : '塊'} ${s.estimateMin ?? '?'}分 [${s.kind}] ${s.title}`)
      results.push({ id: c.id, title: c.title, way: name, actualMin: c.actualMin, typicalMin: c.typicalMin ?? null, ...m, ratio: r, steps: plan.steps })
    }
  }
  fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(results, null, 1))
  const cols = ['id', 'way', 'actualMin', 'typicalMin', 'steps', 'estimateMin', 'ratio', 'waitSteps', 'waitMin', 'longest', 'unknown', 'shallow', 'error']
  fs.writeFileSync(path.join(dir, 'results.csv'), [cols.join(','), ...results.map(r => cols.map(k => r[k] ?? '').join(','))].join('\n') + '\n')

  console.log('\nまとめ（基準の時間に対する見積もりの合計の倍率。1 に近いほどよい。資料を読まずに終わったものは除く）')
  for (const [name] of ways) {
    const all = results.filter(r => r.way === name && !r.error)
    const rs = all.filter(r => r.ratio != null && !r.shallow)
    if (!rs.length) { console.log(`  ${name}：比べられる結果がありません`); continue }
    const mean = rs.reduce((a, r) => a + Math.abs(Math.log(r.ratio)), 0) / rs.length
    const waitShare = rs.reduce((a, r) => a + r.waitMin, 0) / Math.max(1, rs.reduce((a, r) => a + r.estimateMin, 0))
    console.log(`  ${name}：ずれの平均 ${Math.exp(mean).toFixed(2)} 倍・待ち向きの時間の割合 ${(waitShare * 100).toFixed(0)}%・${rs.length}件・資料を読まずに終わった ${all.filter(r => r.shallow).length}件`)
  }
  console.log(`\n結果を ${path.join(dir, 'results.csv')} に書きました。`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main()
