#!/usr/bin/env node
// 課題をステップに分ける。
//   node steps/decompose/cli.mjs            まだ分けていない課題をすべて分ける
//   node steps/decompose/cli.mjs --redo     すべて作り直す
//   node steps/decompose/cli.mjs --rules    AI を使わず、決まった手順で分ける
//   node steps/decompose/cli.mjs --prompt 1 1番の課題の依頼文を出す（無料の ChatGPT などに貼る用）
//   node steps/decompose/cli.mjs --paste 1 返事.txt   貼って得た返事を1番の課題に取り込む
import fs from 'node:fs'
import { read, write } from '../../intake/store.mjs'
import { upcoming } from '../../intake/list.mjs'
import { makePlan, planFromText } from './plan.mjs'
import { summary } from '../core/task.mjs'
import { buildPrompt } from './prompt.mjs'

const args = process.argv.slice(2)
const tasks = read('tasks.json', [])
const list = upcoming(tasks)
const flag = f => args.includes(f)
const nth = f => list[Number(args[args.indexOf(f) + 1]) - 1]

if (flag('--prompt')) { const t = nth('--prompt'); if (!t) { console.error('その番号の課題はありません'); process.exit(1) } console.log(buildPrompt(t, 'paste')); process.exit(0) }
if (flag('--paste')) {
  const t = nth('--paste'); const file = args[args.indexOf('--paste') + 2]
  try { planFromText(t, fs.readFileSync(file, 'utf8')); write('tasks.json', tasks); console.log(`「${t.title}」に ${t.steps.length} ステップを取り込みました。`) } catch (e) { console.error(`取り込めませんでした：${e.message}`); process.exit(1) }
  process.exit(0)
}

for (const t of list) {
  if (t.steps?.length && !flag('--redo')) continue
  process.stdout.write(`分解中：${t.title} … `)
  const r = await makePlan(t, { provider: flag('--rules') ? 'rules' : 'auto' })
  console.log(r.provider === 'claude' ? 'Claude Code で分けました' : `決まった手順で分けました${r.fallback ? `（${r.fallback}）` : ''}`)
  write('tasks.json', tasks)
}
for (const [i, t] of list.entries()) {
  const sm = summary(t)
  console.log(`\n${i + 1}. ${t.title}（${t.courseName ?? t.course}）`)
  console.log(`   待ち時間で進められる分 ${sm.waitMin} 分・まとまった時間が要る分 ${sm.blockMin} 分${sm.unknown ? `・長さ不明 ${sm.unknown} 件` : ''}`)
  for (const s of t.steps ?? []) console.log(`   ${s.status === 'done' ? '済' : s.fit === 'wait' ? '待' : '塊'} ${s.estimateMin ?? '?'}分  ${s.title}`)
  for (const a of t.asks ?? []) if (!t.inputs?.[a.key]) console.log(`   ？ ${a.label}（${a.unit}）— ${a.why}`)
}
