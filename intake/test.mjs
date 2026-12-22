// node --test intake/test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parseICS, parseDate } from './ical.mjs'
import { classify, tasksFromICS, mergeTasks } from './moodle.mjs'

const ics = fs.readFileSync(new URL('./fixtures/moodle-sample.ics', import.meta.url), 'utf8')

test('折り返し行をつなぎ、エスケープを外す', () => {
  const [e] = parseICS(ics)
  assert.equal(e.DESCRIPTION, '講義資料 6 章の演習問題 6.1〜6.3 を解き, PDF で提出すること。\n手書きをスキャンしたものでもよい。\n\n採点基準: 導出の過程を書くこと')
  assert.equal(e.CATEGORIES, 'サイバーフィジカルイノベーション(2026)')
})

test('日時：UTC、日付だけ、東京の TZID', () => {
  assert.equal(parseDate('20261124T145900Z').toISOString(), '2026-11-24T14:59:00.000Z')
  assert.equal(parseDate('20261124T235900', { TZID: 'Asia/Tokyo' }).toISOString(), '2026-11-24T14:59:00.000Z')
  assert.equal(parseDate('20261201').getDate(), 1)
  assert.equal(parseDate('こわれた値'), null)
})

test('題から決まり文句を外して種類を決める', () => {
  assert.deepEqual(classify('第6回レポート の提出期限'), { title: '第6回レポート', kind: 'assign-due' })
  assert.deepEqual(classify('「第6回レポート」の提出期限'), { title: '第6回レポート', kind: 'assign-due' })
  assert.deepEqual(classify('Homework 3 is due'), { title: 'Homework 3', kind: 'assign-due' })
  assert.deepEqual(classify('Lecture 6 Assignment が期限です。'), { title: 'Lecture 6 Assignment', kind: 'due' })
  assert.deepEqual(classify('小テスト4 終了'), { title: '小テスト4', kind: 'quiz-close' })
  assert.deepEqual(classify('Quiz 2 opens'), { title: 'Quiz 2', kind: 'quiz-open' })
  assert.deepEqual(classify('ゼミ発表の準備'), { title: 'ゼミ発表の準備', kind: 'other' })
})

test('課題の形に直し、締切順に並べる', () => {
  const now = new Date('2026-11-17T01:00:00Z')
  const tasks = tasksFromICS(ics, 'https://lms.example.ac.jp', now)
  assert.equal(tasks.length, 5)
  assert.deepEqual(tasks.map(t => t.title), ['小テスト4', 'Homework 3', '小テスト4', '第6回レポート', 'ゼミ発表の準備'])
  const report = tasks[3]
  assert.equal(report.id, 'moodle:48213@lms.example.ac.jp')
  assert.equal(report.kind, 'assign-due')
  assert.equal(report.course, 'サイバーフィジカルイノベーション(2026)')
  assert.equal(report.due, '2026-11-24T14:59:00.000Z')
  assert.equal(report.link, 'https://lms.example.ac.jp/calendar/view.php?view=day&time=1795532340')
})

test('取り込み直しても、付けた項目は残る。消えた課題は締切前だけ残す', () => {
  const now = new Date('2026-11-17T01:00:00Z')
  const first = mergeTasks([], tasksFromICS(ics, 'https://lms.example.ac.jp', now), now)
  first[3].done = true
  first[3].estimateMin = 90
  const manual = { id: 'manual:1', source: 'manual', title: '自分で足した課題', due: '2026-11-30T00:00:00.000Z' }
  const past = { id: 'moodle:old@x', source: 'moodle-ical', title: '過ぎた課題', due: '2026-11-01T00:00:00.000Z' }
  const gone = { id: 'moodle:gone@x', source: 'moodle-ical', title: '取り下げられた課題', due: '2026-11-28T00:00:00.000Z' }
  const later = new Date('2026-11-18T01:00:00Z')
  const second = mergeTasks([...first, manual, past, gone], tasksFromICS(ics, 'https://lms.example.ac.jp', later), later)
  const byId = Object.fromEntries(second.map(t => [t.id, t]))
  assert.equal(byId['moodle:48213@lms.example.ac.jp'].done, true)
  assert.equal(byId['moodle:48213@lms.example.ac.jp'].estimateMin, 90)
  assert.equal(byId['moodle:48213@lms.example.ac.jp'].firstSeenAt, now.toISOString())
  assert.ok(byId['manual:1'])
  assert.equal(byId['moodle:old@x'], undefined)
  assert.equal(byId['moodle:gone@x'].missing, true)
})

// ---------- ウェブサービス連携 ----------
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { flatten, decodeLaunch, createClient } from './moodle-ws.mjs'
import { enrich } from './enrich.mjs'

test('引数を PHP 形式に直す', () => {
  assert.deepEqual(flatten({ courseids: [12, 34], options: { a: true } }, ''), [['courseids[0]', '12'], ['courseids[1]', '34'], ['options[a]', '1']])
})

test('連携の返事：自分が出した合言葉の署名だけ受け入れる', () => {
  const base = 'https://lms.example.ac.jp/2025'
  const make = (pass, token) => 'moodlemobile://token=' + Buffer.from(`${crypto.createHash('md5').update(base + pass).digest('hex')}:::${token}:::priv`).toString('base64')
  assert.equal(decodeLaunch(make('p1', 'TOKEN'), 'p1', base), 'TOKEN')
  assert.throws(() => decodeLaunch(make('other', 'TOKEN'), 'p1', base))
  assert.throws(() => decodeLaunch('moodlemobile://nothing', 'p1', base))
})

test('LMS のエラーは例外にし、連携切れは見分けられる', async () => {
  const ws = createClient({ baseUrl: 'https://x', token: 't' }, async () => ({ ok: true, json: async () => ({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token' }) }))
  await assert.rejects(ws('core_webservice_get_site_info'), e => e.code === 'invalidtoken')
})

test('科目名・リンク・提出状況・資料を足す。動画は取らず、変わっていないファイルは取り直さない', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-enrich-'))
  const now = new Date('2026-11-17T01:00:00Z')
  const tasks = tasksFromICS(ics, 'https://lms.example.ac.jp', now)
  tasks[3].materials = [{ id: 'manual:memo.pdf', source: 'manual', filename: 'memo.pdf', path: '/x/memo.pdf' }]
  const file = (name, extra = {}) => ({ type: 'file', filename: name, filepath: '/', filesize: 1000, fileurl: `https://lms.example.ac.jp/webservice/pluginfile.php/1/${name}`, timemodified: 100, mimetype: 'application/pdf', ...extra })
  const responses = {
    core_webservice_get_site_info: { userid: 7 },
    core_enrol_get_users_courses: [{ id: 12, shortname: 'サイバーフィジカルイノベーション(2026)', fullname: 'サイバーフィジカルイノベーション' }],
    core_calendar_get_action_events_by_timesort: { events: [{ id: 48213, modulename: 'assign', instance: 555, url: 'https://lms.example.ac.jp/mod/assign/view.php?id=555' }], lastid: 48213 },
    core_course_get_contents: [
      { section: 5, name: '第5回', modules: [{ id: 500, name: '第5回スライド', modname: 'resource', instance: 1, contents: [file('lec5.pdf')] }] },
      { section: 6, name: '第6回 状態推定', modules: [
        { id: 600, name: '第6回スライド', modname: 'resource', instance: 2, url: 'https://lms.example.ac.jp/mod/resource/view.php?id=600', contents: [file('lec6.pdf')] },
        { id: 601, name: '講義録画', modname: 'resource', instance: 3, contents: [file('lec6.mp4', { mimetype: 'video/mp4' })] },
        { id: 604, name: '講義動画 Part1', modname: 'mediasite', instance: 9, url: 'https://lms.example.ac.jp/mod/mediasite/view.php?id=604' },
        { id: 602, name: '参考サイト', modname: 'url', instance: 4, contents: [{ type: 'url', filename: 'x', fileurl: 'https://example.org/ref' }] },
        { id: 603, name: '非公開', modname: 'resource', instance: 5, uservisible: false, contents: [file('hidden.pdf')] },
        { id: 555, name: '第6回レポート', modname: 'assign', instance: 900, url: 'https://lms.example.ac.jp/mod/assign/view.php?id=555' },
      ] },
    ],
    mod_assign_get_assignments: { courses: [{ assignments: [{ id: 900, intro: '<p>演習</p>', introattachments: [file('template.docx', { mimetype: 'application/msword' })] }] }] },
    mod_assign_get_submission_status: { lastattempt: { submission: { status: 'new' } } },
  }
  const calls = []
  const ws = async fn => { calls.push(fn); return responses[fn] }
  const downloads = []
  const download = async (url, dest) => { downloads.push(path.basename(dest)); fs.writeFileSync(dest, 'x') }

  const report = await enrich(tasks, { ws, download, dir, now })
  const t = tasks[3]
  assert.equal(t.courseName, 'サイバーフィジカルイノベーション')
  assert.equal(t.url, 'https://lms.example.ac.jp/mod/assign/view.php?id=555')
  assert.equal(t.section, '第6回 状態推定')
  assert.equal(t.submitted, false)
  assert.deepEqual(t.materials.map(m => [m.filename, m.source]), [['lec6.pdf', 'lms'], ['template.docx', 'lms'], ['memo.pdf', 'manual']])
  assert.deepEqual(t.links, [{ name: '参考サイト', url: 'https://example.org/ref' }])
  assert.deepEqual(t.related, [{ type: 'mediasite', name: '講義動画 Part1', url: 'https://lms.example.ac.jp/mod/mediasite/view.php?id=604' }])
  assert.equal(t.materials[0].url, 'https://lms.example.ac.jp/mod/resource/view.php?id=600') // LMS 上のページ
  assert.equal(t.materials[1].url, 'https://lms.example.ac.jp/mod/assign/view.php?id=555')
  assert.deepEqual(downloads, ['lec6.pdf', 'template.docx'])
  assert.deepEqual(report.skipped, ['lec6.mp4（動画・音声）'])
  assert.equal(tasks[1].courseName, undefined) // 履修一覧にない科目はそのまま

  await enrich(tasks, { ws, download, dir, now })
  assert.deepEqual(downloads, ['lec6.pdf', 'template.docx']) // 2回目は取り直さない
  assert.equal(tasks[3].materials.length, 3)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('自分で資料とメモを足す', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-add-'))
  process.env.AIMA_HOME = home
  const { addMaterials } = await import('./add.mjs?fresh')
  const src = path.join(home, '配布プリント.pdf')
  fs.writeFileSync(src, 'pdf')
  const tasks = [{ id: 'moodle:1@x', title: '課題', due: '2026-12-01T00:00:00.000Z', materials: [{ id: 'lms:1', source: 'lms', filename: 'a.pdf' }] }]
  const r = addMaterials(tasks, 'moodle:1@x', [src], '図は手書きでよい')
  assert.deepEqual(r.added, ['配布プリント.pdf'])
  assert.deepEqual(tasks[0].materials.map(m => m.source), ['lms', 'manual'])
  assert.ok(fs.existsSync(tasks[0].materials[1].path))
  assert.equal(tasks[0].notes[0].text, '図は手書きでよい')
  assert.throws(() => addMaterials(tasks, 'moodle:1@x', [path.join(home, 'ない.pdf')]))
  fs.rmSync(home, { recursive: true, force: true })
})

test('課題だけ別のセクションにある科目では、直前の回の資料を取る。案内ページも取る', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-back-'))
  const now = new Date('2026-11-17T01:00:00Z')
  const tasks = [{ id: 'moodle:1@x', source: 'moodle-ical', title: '林先生の宿題', course: 'LAH', due: '2026-11-20T00:00:00.000Z' }]
  const f = name => ({ type: 'file', filename: name, filepath: '/', filesize: 10, fileurl: `https://x/${name}`, timemodified: 1, mimetype: 'application/pdf' })
  const responses = {
    core_webservice_get_site_info: { userid: 7 },
    core_enrol_get_users_courses: [{ id: 1, shortname: 'LAH', fullname: '横断科目' }],
    core_calendar_get_action_events_by_timesort: { events: [] },
    core_course_get_contents: [
      { section: 0, name: '一般', modules: [{ id: 1, name: '成績のつけ方', modname: 'page', instance: 1, contents: [{ type: 'file', filename: 'index.html', fileurl: 'https://x/index.html', timemodified: 1 }] }] },
      { section: 6, name: '第4回', modules: [{ id: 2, name: '講義資料_林', modname: 'resource', instance: 2, contents: [f('hayashi.pdf')] }] },
      { section: 7, name: '新しいセクション', modules: [{ id: 3, name: '林先生の宿題', modname: 'assign', instance: 30, url: 'https://x/mod/assign/view.php?id=3' }] },
    ],
    mod_assign_get_assignments: { courses: [{ assignments: [{ id: 30 }] }] },
    mod_assign_get_submission_status: { lastattempt: { submission: { status: 'submitted' } } },
  }
  await enrich(tasks, { ws: async fn => responses[fn], download: async (_u, dest) => fs.writeFileSync(dest, 'x'), dir, now })
  assert.equal(tasks[0].submitted, true)
  assert.deepEqual(tasks[0].materials.map(m => [m.filename, m.origin]), [['hayashi.pdf', '第4回 の資料（直前の回）'], ['成績のつけ方.html', '科目の案内']])
  fs.rmSync(dir, { recursive: true, force: true })
})

// ---------- Notion ----------
import { detectMap, buildFilter, taskFromPage, fetchNotionTasks, minutesOf, projectFromPage, projectTargets, isProjectDb, notionAppUrl } from './notion.mjs'

// 実際のデータベース（タスク & メモ）と同じ種類の列
const sel = (...names) => ({ type: 'select', select: { options: names.map(name => ({ name })) } })
const PROPS = {
  名前: { type: 'title', title: {} }, 期限: { type: 'date', date: {} }, 実施予定: { type: 'date', date: {} },
  完了日時: { type: 'date', date: {} }, ページ作成日: { type: 'date', date: {} },
  ステータス: sel('未着手', '進行中', '完了'), 完了: { type: 'checkbox', checkbox: {} },
  所要時間: sel('〜10m', '〜2h', 'more', '未入力'), 重要度: sel('未着手', '高', '中', '低', '進行中', '完了'),
  種別: sel('タスク', 'メモ'), 所属プロジェクト: { type: 'relation', relation: {} }, メモ: { type: 'rich_text', rich_text: {} },
  'Google同期': sel('未同期', '同期済'), 親タスク: { type: 'relation', relation: {} }, サブタスク: { type: 'relation', relation: {} },
}
const rt = s => [{ plain_text: s }]
const page = (id, name, props = {}) => ({ id, url: `https://www.notion.so/${id}`, last_edited_time: '2026-11-17T00:00:00.000Z', properties: { 名前: { type: 'title', title: rt(name) }, ...props } })

test('Notion：列の対応を、種類と名前から見つける', () => {
  const m = detectMap(PROPS)
  assert.deepEqual(m, {
    title: '名前', due: '期限', scheduled: '実施予定', doneCheckbox: '完了',
    status: 'ステータス', statusType: 'select', doneValues: ['完了'],
    estimate: '所要時間', importance: '重要度', project: '所属プロジェクト', memo: 'メモ', parent: '親タスク',
  })
  assert.equal(minutesOf('〜10m'), 10)
  assert.equal(minutesOf('〜2h'), 120)
  assert.equal(minutesOf('1.5時間'), 90)
  assert.equal(minutesOf('more'), null)
})

test('Notion：期限か実施予定が入っていて、完了していないものだけを取る条件を作る', () => {
  assert.deepEqual(buildFilter(detectMap(PROPS)), { and: [
    { or: [{ property: '期限', date: { is_not_empty: true } }, { property: '実施予定', date: { is_not_empty: true } }] },
    { property: '完了', checkbox: { equals: false } },
    { property: 'ステータス', select: { does_not_equal: '完了' } },
  ] })
})

test('Notion：ページをタスクの形に直す。期限がなければ実施予定の終わりを締切にする', () => {
  const db = { id: 'db1', title: 'タスク & メモ', map: detectMap(PROPS) }
  const a = taskFromPage(page('p1', '発表スライド作成', {
    期限: { type: 'date', date: { start: '2026-11-20' } }, 所要時間: { type: 'select', select: { name: '〜2h' } },
    重要度: { type: 'select', select: { name: '高' } }, 所属プロジェクト: { type: 'relation', relation: [{ id: 'proj1' }] }, メモ: { type: 'rich_text', rich_text: rt('図を3枚') },
  }), db, new Map([['proj1', 'DARS 発表']]))
  assert.equal(a.id, 'notion:p1')
  assert.equal(new Date(a.due).getHours(), 23) // 日付だけの期限は、その日の終わり
  assert.equal(a.dueFrom, 'due')
  assert.equal(a.estimateHint, 120)
  assert.equal(a.weight, 1.5)
  assert.equal(a.courseName, 'DARS 発表')
  assert.equal(a.description, '図を3枚')
  const b = taskFromPage(page('p2', '買い物', { 実施予定: { type: 'date', date: { start: '2026-11-18T10:00:00.000+09:00', end: '2026-11-18T11:00:00.000+09:00' } } }), db)
  assert.equal(b.due, '2026-11-18T02:00:00.000Z') // 実施予定の終わり
  assert.equal(b.dueFrom, 'scheduled')
  assert.equal(b.courseName, 'タスク & メモ')
  assert.equal(taskFromPage(page('p3', 'メモだけ'), db), null)
})

test('Notion：所属プロジェクトが読めないときは、親タスクの名前でまとめる', () => {
  // 所属プロジェクトの先のデータベースを接続していないと、API はその列を返さない。初期設定が古く parent を覚えていない場合も試す
  const { project, parent, ...rest } = detectMap(PROPS)
  const db = { id: 'db1', title: 'タスク & メモ', map: { ...rest, project: null } }
  const t = taskFromPage(page('p4', '解析の設計書', { 期限: { type: 'date', date: { start: '2026-11-20' } }, 親タスク: { type: 'relation', relation: [{ id: 'par1' }] } }), db, new Map([['par1', '大田区オフキャンプロ']]))
  assert.equal(t.courseName, '大田区オフキャンプロ')
  assert.equal(t.parentTitle, '大田区オフキャンプロ')
})

test('Notion：取り込み、本文は書き換わったときだけ取り直す。完了にしたページは済みになる', async () => {
  const cfg = { token: 't', databases: [{ id: 'db1', title: 'タスク & メモ', map: detectMap(PROPS) }] }
  const calls = []
  let pages = [page('p1', 'レポート', { 期限: { type: 'date', date: { start: '2026-11-25' } } }), page('p2', '買い物', { 実施予定: { type: 'date', date: { start: '2026-11-19' } } })]
  const notion = async (method, path, body) => {
    calls.push(`${method} ${path}`)
    if (path === '/databases/db1/query') return { results: pages, has_more: false }
    if (path.startsWith('/blocks/')) return { results: [{ type: 'paragraph', paragraph: { rich_text: rt('本文です') } }] }
    throw new Error(path)
  }
  const now = new Date('2026-11-17T01:00:00Z')
  const first = mergeTasks([{ id: 'moodle:1@x', source: 'moodle-ical', title: 'LMS の課題', due: '2026-11-30T00:00:00.000Z' }], await fetchNotionTasks(cfg, { notion, now }), now, 'notion')
  assert.deepEqual(first.map(t => t.source).sort(), ['moodle-ical', 'notion', 'notion']) // LMS の課題は残る
  assert.equal(first.find(t => t.id === 'notion:p1').description, '本文です')
  first.find(t => t.id === 'notion:p1').steps = [{ id: 's1', title: 'x', status: 'todo' }]

  calls.length = 0
  pages = [pages[0]] // p2 を Notion で完了にした
  const second = mergeTasks(first, await fetchNotionTasks(cfg, { notion, prev: first, now }), now, 'notion')
  assert.equal(calls.filter(c => c.includes('/blocks/')).length, 0) // 書き換わっていないので、本文は取り直さない
  assert.equal(second.find(t => t.id === 'notion:p2').done, true)
  assert.equal(second.find(t => t.id === 'notion:p1').steps.length, 1) // 付けたステップは残る
  assert.equal(second.find(t => t.id === 'notion:p1').done, undefined)
})

test('Notion：プロジェクトのデータベースを接続すると、所属プロジェクトの名前・目的・優先度・親を読む', async () => {
  // 初期設定のときは所属プロジェクトの列が見えていなかった（project: null）。接続後は、取り込みのたびに探し直して見つける
  const { project, ...rest } = detectMap(PROPS)
  const cfg = { token: 't', databases: [{ id: 'db1', title: 'タスク & メモ', map: { ...rest, project: null } }] }
  const projPage = (id, name, props = {}) => ({ id, url: `https://www.notion.so/${id}`, properties: { 名前: { type: 'title', title: rt(name) }, ...props } })
  const pages = {
    pj1: projPage('pj1', '大田区オフキャンパスプログラム', {
      目的: { type: 'rich_text', rich_text: rt('地域企業の課題を解析する') }, 優先度: { type: 'select', select: { name: '高' } },
      ステータス: { type: 'multi_select', multi_select: [{ name: '目下' }] }, 締切: { type: 'date', date: { start: '2026-12-20' } },
      親プロジェクト: { type: 'relation', relation: [{ id: 'pj0' }] },
    }),
    pj0: projPage('pj0', '修士1年'),
  }
  const notion = async (method, path) => {
    if (path === '/databases/db1') return { properties: PROPS }
    if (path === '/databases/db1/query') return { results: [
      page('p1', '解析の設計書', { 期限: { type: 'date', date: { start: '2026-11-25' } }, 所属プロジェクト: { type: 'relation', relation: [{ id: 'pj1' }] } }),
      page('p2', '見積もりを送る', { 期限: { type: 'date', date: { start: '2026-11-26' } }, 重要度: { type: 'select', select: { name: '低' } }, 所属プロジェクト: { type: 'relation', relation: [{ id: 'pj1' }] } }),
    ], has_more: false }
    if (path.startsWith('/pages/')) return pages[path.slice(7)]
    if (path.startsWith('/blocks/')) return { results: [] }
    throw new Error(path)
  }
  const [a, b] = await fetchNotionTasks(cfg, { notion, now: new Date('2026-11-18T00:00:00Z') })
  assert.equal(a.courseName, '大田区オフキャンパスプログラム')
  assert.deepEqual(a.project, { name: '大田区オフキャンパスプログラム', purpose: '地域企業の課題を解析する', priority: '高', status: ['目下'], due: '2026-12-20', parent: '修士1年', url: 'https://www.notion.so/pj1' })
  assert.equal(a.weight, 1.5) // タスクに重要度がなければ、プロジェクトの優先度を使う
  assert.equal(a.weightFrom, 'project')
  assert.equal(b.weight, 0.7) // タスクの重要度があれば、そちらを先に使う
  assert.equal(projectFromPage(pages.pj0).purpose, '')
})

test('Notion：複数選択のステータスに「完了」が入っているページは取らない', () => {
  const m = detectMap({ 名前: { type: 'title', title: {} }, 締切: { type: 'date', date: {} }, ステータス: { type: 'multi_select', multi_select: { options: [{ name: '目下' }, { name: '完了' }, { name: '保留' }] } } })
  assert.equal(m.statusType, 'multi_select')
  assert.deepEqual(buildFilter(m), { and: [{ property: '締切', date: { is_not_empty: true } }, { property: 'ステータス', multi_select: { does_not_contain: '完了' } }] })
})

test('Notion：所属プロジェクトのつながり先は、タスクの取り込み元にしない', () => {
  const dbs = [
    { id: 'aaaa-1', title: 'タスク & メモ', properties: { 所属プロジェクト: { type: 'relation', relation: { database_id: 'bbbb-2' } }, 親タスク: { type: 'relation', relation: { database_id: 'aaaa-1' } } } },
    { id: 'bbbb2', title: 'プロジェクト', properties: { 親プロジェクト: { type: 'relation', relation: { database_id: 'bbbb2' } } } },
    { id: 'cccc3', title: '授業メモ', properties: {} },
  ]
  const t = projectTargets(dbs)
  assert.deepEqual(dbs.filter(d => isProjectDb(t, d.id)).map(d => d.title), ['プロジェクト']) // id のハイフンの有無は問わない
})

import { seasonOf, weatherOf, boardTheme, geocode, currentWeather } from './weather.mjs'
test('ボードの見た目：季節と天気', async () => {
  assert.equal(seasonOf(new Date(2026, 10, 18)), 'autumn')
  assert.equal(seasonOf(new Date(2027, 0, 5)), 'winter')
  assert.equal(seasonOf(new Date(2027, 3, 1)), 'spring')
  assert.equal(seasonOf(new Date(2027, 6, 1)), 'summer')
  assert.deepEqual([0, 3, 45, 61, 81, 73, 95].map(weatherOf), ['clear', 'cloudy', 'fog', 'rain', 'rain', 'snow', 'thunder'])
  const now = new Date(2026, 10, 18, 14, 0)
  assert.deepEqual(boardTheme({ now }), { season: 'autumn', weather: null, night: false, label: '秋' })
  const wx = { weather: 'rain', isDay: true, temp: 12.4, at: new Date(2026, 10, 18, 13, 30).toISOString() }
  assert.deepEqual(boardTheme({ now, wx }), { season: 'autumn', weather: 'rain', night: false, label: '秋・雨・12℃' })
  // 3時間より古い天気は使わない
  assert.equal(boardTheme({ now: new Date(2026, 10, 18, 20, 0), wx }).weather, null)
  assert.equal(boardTheme({ enabled: false, now }), null)
  // 送る緯度経度は小数1桁に丸める
  const urls = []
  const f = async u => { urls.push(String(u)); return { ok: true, json: async () => String(u).includes('geocoding') ? { results: [{ name: '大岡山', admin1: '東京都', latitude: 35.6071, longitude: 139.6853 }] } : { current: { weather_code: 3, is_day: 1, temperature_2m: 14 } } } }
  const place = await geocode('大岡山', f)
  assert.deepEqual(place, { name: '大岡山・東京都', lat: 35.6, lon: 139.7 })
  const w = await currentWeather(place, f, now)
  assert.equal(w.weather, 'cloudy')
  assert.match(urls[1], /latitude=35\.6&longitude=139\.7/)
})

test('Notion のページは、ブラウザを経由せず notion:// で新しいタブに開く', () => {
  const id = '3f8c2287790e80aaaabbbbccccddddee'
  assert.equal(notionAppUrl(`https://app.notion.com/p/${id}`), `notion://app.notion.com/p/${id}?deepLinkOpenNewTab=true`)
  assert.equal(notionAppUrl(`https://www.notion.so/My-Page-${id}`), `notion://www.notion.so/${id}?deepLinkOpenNewTab=true`)
  assert.equal(notionAppUrl('https://www.notion.so/ws/3f8c2287-790e-80aa-aabb-bbccccddddee?pvs=4'), `notion://www.notion.so/${id}?deepLinkOpenNewTab=true`)
  // 公開ページ（notion.site）や、ほかのサイト、ID のない URL はそのまま
  assert.equal(notionAppUrl(`https://example.notion.site/x-${id}`), null)
  assert.equal(notionAppUrl('https://lms.example.ac.jp/mod/assign/view.php?id=1'), null)
  assert.equal(notionAppUrl('https://www.notion.so/'), null)
  assert.equal(notionAppUrl('not a url'), null)
})

test('はじめの設定：LMS のどのページの URL からでも、カレンダーの書き出しページを作る', async () => {
  const { exportPageUrl, saveCalendarUrl } = await import('./setup-core.mjs')
  assert.equal(exportPageUrl('https://lms.example.ac.jp/my/'), 'https://lms.example.ac.jp/calendar/export.php')
  assert.equal(exportPageUrl('https://lms.example.ac.jp/course/view.php?id=3'), 'https://lms.example.ac.jp/calendar/export.php')
  assert.equal(exportPageUrl('https://school.example.jp/moodle/mod/assign/view.php?id=1'), 'https://school.example.jp/moodle/calendar/export.php')
  assert.equal(exportPageUrl('https://lms.example.ac.jp'), 'https://lms.example.ac.jp/calendar/export.php')
  assert.equal(exportPageUrl('ふつうの文字'), null)
  // カレンダー URL でないものは、取りに行く前に断る
  let called = false
  const r = await saveCalendarUrl('https://lms.example.ac.jp/my/', async () => { called = true })
  assert.equal(r.ok, false)
  assert.equal(called, false)
})

test('はじめの設定：Notion のデータベースを調べ、プロジェクトと使えないものは選べないようにする', async () => {
  const { inspectNotion } = await import('./setup-core.mjs')
  const db = (id, title, properties) => ({ object: 'database', id, title: [{ plain_text: title }], properties })
  const tasks = db('t1', 'タスク', { 名前: { type: 'title' }, 期限: { type: 'date' }, 所属プロジェクト: { type: 'relation', relation: { database_id: 'p1' } } })
  const projects = db('p1', 'プロジェクト', { 名前: { type: 'title' }, 締切: { type: 'date' } })
  const memo = db('m1', 'メモ', { 名前: { type: 'title' } })
  const notion = () => async (method, p) => p === '/search' ? { results: [tasks, projects, memo], has_more: false } : { results: [{}, {}], has_more: false }
  const r = await inspectNotion('secret', notion)
  assert.equal(r.ok, true)
  const by = Object.fromEntries(r.databases.map(d => [d.title, d]))
  assert.equal(by['タスク'].usable && !by['タスク'].project, true)
  assert.equal(by['タスク'].count, 2)
  assert.equal(by['プロジェクト'].project, true)
  assert.equal(by['メモ'].usable, false)
})

test('Notion：ステップがすべて済んだタスクを、チェックボックスかステータスで完了にする', async () => {
  const { setNotionDone } = await import('./notion.mjs')
  const calls = []
  const fake = page => async (method, path, body) => { calls.push({ method, path, body }); if (method === 'GET') return page; return {} }
  const dbs = [{ id: 'db-1', map: { doneCheckbox: '完了', status: 'ステータス', doneValues: ['完了'] } }]
  // チェックボックスがあれば、それに付ける
  let r = await setNotionDone(fake({ parent: { database_id: 'db1' }, properties: { 完了: { type: 'checkbox', checkbox: false } } }), dbs, 'notion:page-1')
  assert.equal(r.property, '完了')
  assert.deepEqual(calls.at(-1), { method: 'PATCH', path: '/pages/page-1', body: { properties: { 完了: { checkbox: true } } } })
  // チェックボックスがなければ、ステータスを完了の値にし、元の値を返す
  const dbs2 = [{ id: 'db1', map: { status: 'ステータス', doneValues: ['完了'] } }]
  r = await setNotionDone(fake({ parent: { database_id: 'db1' }, properties: { ステータス: { type: 'status', status: { name: '進行中' } } } }), dbs2, 'page-2')
  assert.deepEqual(calls.at(-1).body, { properties: { ステータス: { status: { name: '完了' } } } })
  assert.equal(r.prev, '進行中')
  // 元に戻す
  await setNotionDone(fake({ parent: { database_id: 'db1' }, properties: { ステータス: { type: 'status', status: { name: '完了' } } } }), dbs2, 'page-2', false, '進行中')
  assert.deepEqual(calls.at(-1).body, { properties: { ステータス: { status: { name: '進行中' } } } })
  // 権限がないときは、何をすればよいかを返す
  const denied = async (method) => { if (method === 'GET') return { parent: { database_id: 'db1' }, properties: { 完了: { type: 'checkbox' } } }; throw Object.assign(new Error('Insufficient permissions for this endpoint.'), { code: 'restricted_resource' }) }
  await assert.rejects(setNotionDone(denied, dbs, 'p'), e => e.code === 'no-permission' && /コンテンツを更新/.test(e.message))
})

test('保存：書きかけで壊れても、1つ前の控えから読める', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aima-store-'))
  process.env.AIMA_HOME = home
  const { read, write } = await import('./store.mjs?safe')
  write('config.json', { v: 1 })
  write('config.json', { v: 2 })
  assert.deepEqual(read('config.json', null), { v: 2 })
  assert.deepEqual(fs.readdirSync(home).filter(f => f.endsWith('.tmp')), []) // 書きかけの名前は残さない
  fs.writeFileSync(path.join(home, 'config.json'), '{ "v": 3, ')              // 書いている途中で止まった形
  assert.deepEqual(read('config.json', null), { v: 1 })                       // 控えは1つ前の版
  write('config.json', { v: 4 })                                              // 壊れたファイルは控えにしない
  assert.deepEqual(read('config.json', null), { v: 4 })
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'config.json.bak'), 'utf8')), { v: 1 })
  assert.equal(read('none.json', 'なし'), 'なし')
  fs.rmSync(home, { recursive: true, force: true })
})

test('重ねる：取り込みの間に人が付けた印・メモ・資料を消さない', async () => {
  const { mergeChanges } = await import('./store.mjs')
  const step = (id, status) => ({ id, title: id, status })
  const before = [
    { id: 'a', title: '課題A', description: '古い', steps: [step('s1', 'todo'), step('s2', 'todo')], materials: [{ id: 'lms:1' }] },
    { id: 'b', title: '課題B', steps: [step('s1', 'todo')] },
    { id: 'gone', title: '締切を過ぎた課題' },
  ]
  // 取り込みの結果：A の課題文と資料が変わり、新しい課題 C が増え、gone は落ちた
  const after = [
    { ...before[0], description: '新しい', materials: [{ id: 'lms:1' }, { id: 'lms:2' }] },
    before[1],
    { id: 'c', title: '課題C' },
  ]
  // 取り込みの間に：A のステップを済みにし、資料を足し、B にメモを足し、手で課題 D を足した
  const latest = [
    { ...before[0], steps: [step('s1', 'done'), step('s2', 'todo')], materials: [{ id: 'lms:1' }, { id: 'manual:9' }] },
    { ...before[1], notes: [{ text: 'メモ' }], chatOn: true },
    before[2],
    { id: 'd', title: '手で足した課題' },
  ]
  const keepMine = (k, mine, theirs) => (k === 'materials' ? [...theirs, ...mine.filter(m => !theirs.some(x => x.id === m.id))] : mine)
  const out = mergeChanges(before, after, latest, keepMine)
  const by = Object.fromEntries(out.map(t => [t.id, t]))
  assert.deepEqual(Object.keys(by).sort(), ['a', 'b', 'c', 'd'])                 // 落ちた課題は落ち、増えた課題は両方残る
  assert.equal(by.a.description, '新しい')                                       // 取り込みが変えた項目は入る
  assert.equal(by.a.steps[0].status, 'done')                                     // 人が付けた済みの印は残る
  assert.deepEqual(by.a.materials.map(m => m.id), ['lms:1', 'lms:2', 'manual:9']) // 資料は両方を合わせる
  assert.equal(by.b.notes[0].text, 'メモ')
  assert.equal(by.b.chatOn, true)
  // 取り込みが消した項目（Notion の完了を外した、など）は消える
  const cleared = mergeChanges([{ id: 'n', done: true }], [{ id: 'n', done: undefined }], [{ id: 'n', done: true, chatOn: true }])
  assert.deepEqual(cleared, [{ id: 'n', chatOn: true }])
})

test('通信の失敗を、人に分かる言葉にする', async () => {
  const { netMessage } = await import('./net.mjs')
  assert.match(netMessage(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })), /インターネットにつながっていない/)
  assert.match(netMessage(new TypeError('fetch failed')), /インターネットにつながっていない/)
  assert.match(netMessage(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })), /返事が来ませんでした/)
  assert.equal(netMessage(new Error('LMS が 500 を返しました')), 'LMS が 500 を返しました')
})

test('新しい版の知らせ：版を比べる。読めない版やつながらないときは知らせない', async () => {
  const { isNewer, latestVersion } = await import('./update.mjs')
  assert.equal(isNewer('v0.1.7', '0.1.6'), true)
  assert.equal(isNewer('0.2.0', '0.1.10'), true)
  assert.equal(isNewer('0.1.10', '0.1.9'), true)
  assert.equal(isNewer('0.1.6', '0.1.6'), false)
  assert.equal(isNewer('0.1.5', '0.1.6'), false)
  assert.equal(isNewer('最新', '0.1.6'), false)
  const reply = tag => async () => ({ ok: true, json: async () => ({ tag_name: tag }) })
  assert.equal(await latestVersion('0.1.6', reply('v0.1.7')), '0.1.7')
  assert.equal(await latestVersion('0.1.7', reply('v0.1.7')), '')
  assert.equal(await latestVersion('0.1.6', async () => ({ ok: false })), '')
  assert.equal(await latestVersion('0.1.6', async () => { throw new Error('fetch failed') }), '')
})

test('試行の記録を送る：https にだけ送り、受け口が ok と返したときだけ成功にする', async () => {
  const { sendTrial, sendable } = await import('./trial-send.mjs')
  const http = await import('node:http')
  assert.equal(sendable('https://script.example.com/x'), true)
  assert.equal(sendable('http://example.com/x'), false)
  assert.equal(sendable(null), false)
  let got = null
  const srv = http.createServer((req, res) => {
    let body = ''
    req.on('data', d => { body += d })
    req.on('end', () => { got = body; res.writeHead(req.url === '/ng' ? 500 : 200, { 'content-type': 'application/json' }); res.end(req.url === '/html' ? '<html>ログイン</html>' : '{"ok":true}') })
  })
  await new Promise(r => srv.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${srv.address().port}`
  try {
    assert.deepEqual(await sendTrial(`${base}/ok`, { format: 'aima-trial-1', events: [] }), { ok: true })
    assert.deepEqual(JSON.parse(got), { format: 'aima-trial-1', events: [] })
    assert.equal((await sendTrial(`${base}/ng`, {})).ok, false)
    assert.equal((await sendTrial(`${base}/html`, {})).ok, false)
    assert.equal((await sendTrial('http://example.com/x', {})).ok, false)
  } finally { srv.close() }
})
