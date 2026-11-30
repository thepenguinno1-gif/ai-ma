// 取り込みの本体。カレンダー URL から課題を取り、LMS と連携済みなら科目名・資料・提出状況を足す。
// コマンド（sync.mjs）と常駐アプリの両方から呼ぶ。
import { tasksFromICS, mergeTasks } from './moodle.mjs'
import { createClient, downloadFile, lmsFetch } from './moodle-ws.mjs'
import { enrich } from './enrich.mjs'
import { fetchNotionTasks } from './notion.mjs'
import { read, write, mergeChanges, DIR } from './store.mjs'
import { netMessage } from './net.mjs'
import { syncProgress } from '../steps/core/task.mjs'

export async function runSync({ log = () => {} } = {}) {
  const all = read('config.json', null) ?? {}
  const cfg = all.moodle
  const ncfg = all.notion
  if (!cfg?.calendarUrl && !ncfg?.token) throw new Error('課題の取り込み元がまだありません。「はじめの設定」で LMS か Notion を登録してください')

  const now = new Date()
  const prev = read('tasks.json', [])
  const before = structuredClone(prev)   // 取り込みを始めたときの姿。終わりに、変えた項目だけを今のファイルに重ねる
  let tasks = prev
  const result = { tasks, fresh: 0, connected: !!cfg?.token, report: null, connectError: null, notion: null, notionError: null, errors: [] }

  // 大学の LMS
  if (cfg?.calendarUrl) {
    try {
      const res = await lmsFetch(cfg.calendarUrl)
      if (res.status === 403) throw new Error('LMS がアクセスを断っています（403）。LMS 側の一時的な不具合のことが多いので、時間をおいて取り込み直してください。前回までに取り込んだ LMS の課題はそのまま使います。')
      if (!res.ok) throw new Error(`LMS から取得できませんでした（${res.status}）。URL が無効になったときは、「設定」の「課題の取り込み元」で URL を取り直してください。`)
      const text = await res.text()
      if (!text.includes('BEGIN:VCALENDAR')) throw new Error('カレンダーの形式ではありませんでした。')
      tasks = mergeTasks(tasks, tasksFromICS(text, cfg.baseUrl, now), now)
      if (cfg.token) {
        try {
          result.report = await enrich(tasks, {
            ws: createClient(cfg),
            download: (fileurl, dest) => downloadFile(fileurl, cfg.token, dest),
            dir: DIR, now, log,
          })
        } catch (e) {
          // 連携が切れていても、カレンダーから取れた分は保存する
          result.connectError = e.code === 'invalidtoken' ? 'LMS との連携が切れました。もう一度連携してください。' : `LMS の資料や提出状況を取れませんでした。${netMessage(e)}`
        }
      }
    } catch (e) { result.errors.push(netMessage(e)) }
  }

  // Notion
  if (ncfg?.token) {
    try {
      const fetched = await fetchNotionTasks(ncfg, { prev: tasks, now, log })
      tasks = mergeTasks(tasks, fetched, now, 'notion')
      result.notion = { count: fetched.length, databases: (ncfg.databases ?? []).map(d => d.title) }
    } catch (e) {
      result.notionError = e.code === 'unauthorized' ? 'Notion との連携が切れました。「設定」の「課題の取り込み元」で、シークレットを入れ直してください' : `Notion から取得できませんでした。${netMessage(e)}`
    }
  }

  // 取り込みには時間がかかる。その間に人が付けた済みの印・メモ・足した資料を消さないよう、
  // 取り込みが変えた項目だけを、今のファイルに重ねる。両方が変えた項目は人のほうを残す（資料は合わせる）
  tasks = mergeChanges(before, tasks, read('tasks.json', []), (k, mine, theirs) =>
    k === 'materials' && Array.isArray(mine) && Array.isArray(theirs) ? [...theirs, ...mine.filter(m => !theirs.some(x => x.id === m.id))] : mine,
  ).sort((a, b) => String(a.due).localeCompare(String(b.due)))
  result.tasks = tasks
  result.fresh = tasks.filter(t => !prev.some(p => p.id === t.id)).length
  // LMS で提出・投稿が済んでいたら、対応するステップに自動でチェックを付ける
  result.autoDone = tasks.reduce((n, t) => n + syncProgress(t, now), 0)
  write('tasks.json', tasks)
  write('status.json', { syncedAt: now.toISOString(), total: tasks.length, connected: result.connected, connectError: result.connectError, report: result.report, notion: result.notion, notionError: result.notionError, errors: result.errors })
  return result
}
