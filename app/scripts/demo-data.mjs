#!/usr/bin/env node
// 試すための見本のデータを作る。LMS につながなくても、課題の付箋・ボード・記録を試せる。
//   node app/scripts/demo-data.mjs <空のフォルダ>
//   そのあと、そのフォルダを AIMA_HOME にしてアプリを起動する（docs/team.md の「手元で試す」）。
// 課題とステップは見本（英語）。締切は、作った日から 1〜9 日後になる。
import fs from 'node:fs'
import path from 'node:path'

const home = path.resolve(process.argv[2] ?? '')
if (!process.argv[2]) { console.error('使い方：node app/scripts/demo-data.mjs <空のフォルダ>'); process.exit(1) }
if (fs.existsSync(home) && fs.readdirSync(home).length) { console.error(`${home} は空ではありません。空のフォルダを指定してください`); process.exit(1) }
fs.mkdirSync(home, { recursive: true })
process.env.AIMA_HOME = home
const root = new URL('../../', import.meta.url)
const { applyPlan } = await import(new URL('steps/core/task.mjs', root))
const { normalizePlan } = await import(new URL('steps/core/schema.mjs', root))
const { write } = await import(new URL('intake/store.mjs', root))

const now = Date.now(), H = 3600e3, D = 24 * H
const st = (title, kind, estimateMin, fit, doneWhen, done = false) => ({ title, kind, estimateMin, fit, doneWhen, done })
const defs = [
  ['Report 3: Stability of a feedback loop', 'Control Engineering', 1 * D + 5 * H, [
    st('Read the assignment sheet and list what must be handed in', 'read', 4, 'wait', 'three bullet points written', true),
    st('Reread lecture 7, slides 12–20, on the Nyquist criterion', 'read', 6, 'wait', 'the criterion written in one line', true),
    st('Sketch the block diagram of the given plant', 'solve', 5, 'wait', 'diagram drawn with every signal named'),
    st('Derive the open-loop transfer function', 'solve', 8, 'wait', 'L(s) written in factored form'),
    st('Draw the Nyquist plot and judge stability', 'solve', 25, 'block', 'plot and verdict done'),
    st('Write the report and submit', 'write', 40, 'block', 'PDF submitted')]],
  ['Lecture 6 Assignment: forum post', 'Smart Production', 2 * D + 3 * H, [
    st('Watch lecture 6, part 1', 'watch', 30, 'block', 'video finished', true),
    st('Note two points you agree or disagree with', 'write', 5, 'wait', 'two lines written'),
    st("Read two classmates' posts and pick one to answer", 'read', 5, 'wait', 'one post chosen'),
    st('Write your comment and post it', 'write', 8, 'wait', 'comment posted')]],
  ['Problem set 5', 'Linear Algebra II', 3 * D + 8 * H, [
    st('Read problems 1–4 and mark the theorems each one needs', 'read', 6, 'wait', 'a theorem noted next to each problem'),
    st('Solve problem 1 (eigenvalues of a 3×3 matrix)', 'solve', 8, 'wait', 'answer checked by substitution'),
    st('Solve problems 2–4', 'solve', 45, 'block', 'all answers written'),
    st('Scan and submit', 'submit', 5, 'wait', 'file uploaded')]],
  ['Lab report: op-amp filter', 'Electronic Circuits', 5 * D + 2 * H, [
    st('Collect the measured data into one table', 'check', 8, 'wait', 'table has every measurement'),
    st('Plot gain against frequency', 'solve', 20, 'block', 'figure saved'),
    st('Write the discussion section', 'write', 35, 'block', 'discussion drafted'),
    st('Check the format against the template and submit', 'submit', 6, 'wait', 'PDF submitted')]],
  ['Quiz 4 (online)', 'Probability and Statistics', 9 * D, [
    st('Review the summary of chapters 6–7', 'read', 7, 'wait', 'key formulas copied'),
    st('Take the quiz', 'solve', 20, 'block', 'quiz submitted')]],
]
const tasks = defs.map(([title, courseName, dueIn, steps], i) => applyPlan(
  { id: `demo:${i + 1}`, source: 'moodle-ical', kind: 'due', title, courseName, due: new Date(now + dueIn).toISOString(), url: 'https://example.org/' },
  normalizePlan({ steps }), 'rules'))
write('tasks.json', tasks)
// 「はじめの設定」を済ませた扱いにする。分解は決まった手順にして、AI を呼ばない
write('config.json', { setupDone: true, ai: { provider: 'rules' } })
// 過去 4 日分の待ちの記録（見通しと待ち時間の分布が、仮の値でなく記録から計算される）
const ev = []
for (let d = 4; d >= 1; d--) for (let k = 0; k < 6; k++) {
  const t0 = now - d * D + k * 40 * 60e3, w = 60 + 50 * k
  ev.push({ at: new Date(t0).toISOString(), type: 'submit', session: 'demo', via: 'shortcut' })
  ev.push({ at: new Date(t0 + w * 1000).toISOString(), type: 'arrival', session: 'demo', waitSec: w })
}
fs.writeFileSync(path.join(home, 'events.jsonl'), ev.map(e => JSON.stringify(e)).join('\n') + '\n')
console.log(`見本のデータを ${home} に作りました（課題 ${tasks.length} 件、待ちの記録 ${ev.length / 2} 回）`)
