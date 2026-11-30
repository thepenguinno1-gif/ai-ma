// 初期設定の中身。アプリの「はじめの設定」と、ターミナル用の setup.mjs / notion-setup.mjs の両方から使う。
// 合言葉（カレンダー URL・シークレット）は ~/.aima/config.json に、本人だけが読める権限で保存する。画面にもログにも出さない。
import { tasksFromICS } from './moodle.mjs'
import { lmsFetch } from './moodle-ws.mjs'
import { createNotion, listDatabases, detectMap, buildFilter, projectTargets, isProjectDb } from './notion.mjs'
import { read, write } from './store.mjs'
import { netMessage } from './net.mjs'

// LMS のどこかのページの URL から、カレンダーを書き出すページの URL を作る（Moodle の場所はサイトごとに違う）
export function exportPageUrl(anyUrl) {
  let u
  try { u = new URL(String(anyUrl).trim()) } catch { return null }
  if (!/^https?:$/.test(u.protocol)) return null
  const cut = u.pathname.search(/\/(my|course|calendar|mod|user|login|admin|grade|message)(\/|$)|\/index\.php$/)
  const base = (cut >= 0 ? u.pathname.slice(0, cut) : u.pathname).replace(/\/$/, '')
  return `${u.origin}${base}/calendar/export.php`
}

// カレンダー URL を確かめて保存する。{ ok, count } か { ok: false, error }
export async function saveCalendarUrl(url, fetchImpl = lmsFetch) {
  let u
  try { u = new URL(String(url).trim()) } catch { return { ok: false, error: 'URL として読めません。コピーし直して貼ってください' } }
  if (u.protocol !== 'https:' || !u.pathname.endsWith('/calendar/export_execute.php') || !u.searchParams.get('authtoken')) {
    return { ok: false, error: 'カレンダーの URL ではないようです。「カレンダー URL を取得する」を押したあとに出る、export_execute.php を含む長い URL を貼ってください' }
  }
  let res
  try { res = await fetchImpl(u.href) } catch (e) { return { ok: false, error: `LMS につながりませんでした。${netMessage(e)}` } }
  if (!res.ok) return { ok: false, error: res.status === 403 ? 'LMS がアクセスを断っています（403）。少し時間をおいて試してください' : `取得できませんでした（${res.status}）` }
  const text = await res.text()
  if (!text.includes('BEGIN:VCALENDAR')) return { ok: false, error: 'カレンダーの形式ではありませんでした。URL を取り直してください' }
  const base = u.origin + u.pathname.replace(/\/calendar\/export_execute\.php$/, '')
  const count = tasksFromICS(text, base).length
  const cfg = read('config.json', {})
  cfg.moodle = { ...cfg.moodle, calendarUrl: u.href, baseUrl: base }
  write('config.json', cfg)
  return { ok: true, count, base }
}

// Notion のシークレットで、共有されているデータベースを調べる。
// 各データベースについて、列の対応と、取り込める件数を返す。プロジェクトのデータベースは取り込み元にしない
export async function inspectNotion(token, notionImpl = createNotion) {
  const notion = notionImpl(String(token).trim())
  let dbs
  try { dbs = await listDatabases(notion) } catch (e) { return { ok: false, error: e.code === 'unauthorized' ? 'Notion がこのシークレットを受け付けませんでした。コピーし直して貼ってください' : `Notion に接続できませんでした。${netMessage(e)}` } }
  if (!dbs.length) return { ok: false, error: '共有されているデータベースがありません。データベースの「…」→「接続」で、作ったインテグレーションを追加してください' }
  const projects = projectTargets(dbs)
  const out = []
  for (const d of dbs) {
    const map = detectMap(d.properties)
    const item = { id: d.id, title: d.title, project: isProjectDb(projects, d.id), map, usable: !!(map.title && (map.due || map.scheduled)), count: null }
    if (item.usable && !item.project) {
      try { const r = await notion('POST', `/databases/${d.id}/query`, { filter: buildFilter(map), page_size: 100 }); item.count = r.has_more ? `${r.results.length} 以上` : r.results.length } catch { item.usable = false }
    }
    out.push(item)
  }
  return { ok: true, databases: out }
}

// 選んだデータベースを保存する
export function saveNotion(token, picked) {
  const databases = picked.filter(d => d.usable && !d.project).map(d => ({ id: d.id, title: d.title, map: d.map }))
  if (!databases.length) return { ok: false, error: 'タスクを取り込めるデータベースが選ばれていません' }
  const cfg = read('config.json', {})
  cfg.notion = { token: String(token).trim(), databases }
  write('config.json', cfg)
  return { ok: true, count: databases.length }
}

// 列の対応を、人に見せる言葉にする
export const MAP_LABEL = { title: '名前', due: '期限', scheduled: '実施予定', doneCheckbox: '完了のチェック', status: 'ステータス', estimate: '所要時間', importance: '重要度', project: 'プロジェクト', memo: 'メモ' }
