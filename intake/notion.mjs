// Notion のデータベースから、タスクを取り込む。読み取りにしか使わない。
//
// どのページをタスクとみなすか：
//   本人が選んだデータベースの中で、「期限」か「実施予定」のどちらかに日付が入っていて、完了していないもの。
// 列（プロパティ）の対応は、列の種類と名前から自動で見つけ、初期設定のときに本人が確かめる。
import { fetchT } from './net.mjs'

const API = 'https://api.notion.com/v1'
const VERSION = '2022-06-28'

export function createNotion(token, fetchImpl = fetchT) {
  return async function notion(method, path, body) {
    const res = await fetchImpl(`${API}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'notion-version': VERSION, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      const e = new Error(data.message ?? `Notion が ${res.status} を返しました`)
      e.code = data.code ?? String(res.status)
      throw e
    }
    return data
  }
}

const plain = rich => (rich ?? []).map(r => r.plain_text ?? '').join('')

// インテグレーションに共有されているデータベースの一覧
export async function listDatabases(notion) {
  const out = []
  let cursor
  do {
    const r = await notion('POST', '/search', { filter: { property: 'object', value: 'database' }, page_size: 100, start_cursor: cursor })
    for (const d of r.results ?? []) out.push({ id: d.id, title: plain(d.title) || '（無題）', properties: d.properties ?? {} })
    cursor = r.has_more ? r.next_cursor : undefined
  } while (cursor)
  return out
}

// タスクの「所属プロジェクト」の列がつながっている先のデータベース。
// これはタスクを整理するための情報として読み、タスクの取り込み元にはしない
export function projectTargets(dbs) {
  const out = new Set()
  for (const d of dbs) for (const [name, p] of Object.entries(d.properties ?? {})) {
    if (p.type === 'relation' && NAME.project.test(name) && p.relation?.database_id && p.relation.database_id !== d.id) out.add(p.relation.database_id.replace(/-/g, ''))
  }
  return out
}
export const isProjectDb = (targets, id) => targets.has(String(id).replace(/-/g, ''))

// 列の対応を、種類と名前から見つける。見つからなかったものは null。
const NAME = {
  due: /期限|締切|締め切り|〆切|due|deadline/i,
  scheduled: /実施|予定|作業日|着手|scheduled|do date|start/i,
  notDate: /完了|作成|更新|created|edited|done|finish/i,
  done: /完了|済|done|complete|finished/i,
  status: /ステータス|状態|status|state/i,
  estimate: /所要時間|見積|工数|estimate|duration|effort/i,
  importance: /重要度|優先|priority|importance/i,
  project: /プロジェクト|project|科目|course/i,
  memo: /メモ|備考|概要|memo|note|description/i,
  parent: /^親|parent/i,
}
export function detectMap(properties) {
  const props = Object.entries(properties).map(([name, p]) => ({ name, type: p.type, options: (p[p.type]?.options ?? []).map(o => o.name) }))
  const find = (types, re, skip) => props.find(p => types.includes(p.type) && re.test(p.name) && !(skip && skip.test(p.name)))?.name ?? null
  const dates = props.filter(p => p.type === 'date' && !NAME.notDate.test(p.name))
  const due = find(['date'], NAME.due, NAME.notDate)
  const scheduled = dates.find(p => p.name !== due && NAME.scheduled.test(p.name))?.name ?? null
  const status = props.find(p => ['status', 'select', 'multi_select'].includes(p.type) && NAME.status.test(p.name) && p.options.some(o => NAME.done.test(o)))
  return {
    title: props.find(p => p.type === 'title')?.name ?? null,
    due, scheduled,
    doneCheckbox: find(['checkbox'], NAME.done),
    status: status?.name ?? null, statusType: status?.type ?? null,
    doneValues: status ? status.options.filter(o => NAME.done.test(o)) : [],
    estimate: props.find(p => ['select', 'number'].includes(p.type) && NAME.estimate.test(p.name))?.name ?? null,
    importance: props.find(p => p.type === 'select' && NAME.importance.test(p.name) && p.options.some(o => /高|high/i.test(o)))?.name ?? null,
    project: find(['relation', 'select'], NAME.project),
    memo: find(['rich_text'], NAME.memo),
    parent: find(['relation'], NAME.parent),
  }
}

// 「〜10m」「〜2h」「30分」「1.5時間」のような書き方を分に直す。読めなければ null
export function minutesOf(text) {
  const s = String(text ?? '')
  const h = /(\d+(?:\.\d+)?)\s*(?:h|時間)/i.exec(s)
  const m = /(\d+(?:\.\d+)?)\s*(?:m|分)/i.exec(s)
  if (!h && !m) return null
  return Math.round((h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0))
}

const WEIGHT = [[/高|high/i, 1.5], [/中|medium|mid/i, 1], [/低|low/i, 0.7]]

// つながり先のプロジェクトのページから、名前・目的・優先度・状態・締切・親プロジェクトを読む。
// 列の名前は決め打ちせず、種類と名前で探す（プロジェクトのデータベースは人によって形が違う）
// Notion のページの URL を、Notion アプリで直接開く notion:// に直す。ブラウザを経由しないので早い。
// ホストは元の URL のまま（app.notion.com なら /p/ID、notion.so なら /ID）。www.notion.so 形式に変えると、今のワークスペースでは「アクセス不可」になる。
// deepLinkOpenNewTab を付けないと、アプリは受け取っても新しいタブを開かない。ページ ID が読めなければ null
export function notionAppUrl(url) {
  let u
  try { u = new URL(url) } catch { return null }
  if (u.protocol !== 'https:' || !/^(www\.|app\.)?notion\.(so|com)$/.test(u.hostname)) return null
  const id = u.pathname.replace(/-/g, '').match(/[0-9a-f]{32}(?![0-9a-f])/i)?.[0]?.toLowerCase()
  if (!id) return null
  const path = u.hostname === 'app.notion.com' ? `/p/${id}` : `/${id}`
  return `notion://${u.hostname}${path}?deepLinkOpenNewTab=true`
}

export function projectFromPage(pg) {
  const P = pg.properties ?? {}
  const pick = (types, re) => Object.entries(P).find(([k, v]) => types.includes(v.type) && re.test(k))?.[1]
  const purpose = pick(['rich_text'], /目的|概要|説明|ゴール|purpose|goal|description/i)
  const prio = pick(['select'], /優先|重要|priority|importance/i)
  const status = pick(['select', 'multi_select', 'status'], /ステータス|状態|status|state/i)
  const due = pick(['date'], /締切|期限|due|deadline/i)
  const parent = pick(['relation'], /^親|parent/i)
  return {
    id: pg.id,
    name: plain(Object.values(P).find(v => v.type === 'title')?.title) || '（無題）',
    purpose: plain(purpose?.rich_text) || '',
    priority: prio?.select?.name ?? '',
    status: status?.type === 'multi_select' ? status.multi_select.map(o => o.name) : [status?.[status?.type]?.name].filter(Boolean),
    due: due?.date ? (due.date.end ?? due.date.start) : null,
    parentId: parent?.relation?.[0]?.id ?? null,
    url: pg.url ?? '',
  }
}

// 初期設定が古く、親タスクの列を覚えていないときは、ページの列から探す
const parentKey = (m, P) => m.parent ?? Object.keys(P).find(k => P[k]?.type === 'relation' && NAME.parent.test(k))

// 日付だけ（時刻なし）の値は、その日の終わり（23:59）とみなす
function endOf(dateProp) {
  const v = dateProp?.date
  if (!v) return null
  const raw = v.end ?? v.start
  if (!raw) return null
  if (/T/.test(raw)) return new Date(raw)
  const [y, mo, d] = raw.split('-').map(Number)
  return new Date(y, mo - 1, d, 23, 59, 0)
}

// 取り込む条件：期限か実施予定のどちらかが入っていて、完了していない
export function buildFilter(map) {
  const dates = [map.due, map.scheduled].filter(Boolean).map(p => ({ property: p, date: { is_not_empty: true } }))
  if (!dates.length) throw new Error('日付の列（期限か実施予定）が見つかりません')
  const and = [dates.length > 1 ? { or: dates } : dates[0]]
  if (map.doneCheckbox) and.push({ property: map.doneCheckbox, checkbox: { equals: false } })
  for (const v of map.doneValues ?? []) and.push({ property: map.status, [map.statusType]: map.statusType === 'multi_select' ? { does_not_contain: v } : { does_not_equal: v } })
  return { and }
}

export function taskFromPage(page, db, related = new Map(), now = new Date()) {
  const P = page.properties ?? {}
  const m = db.map
  const due = endOf(P[m.due]) ?? endOf(P[m.scheduled])
  if (!due) return null
  const est = P[m.estimate]
  const imp = P[m.importance]?.select?.name ?? ''
  const proj = P[m.project]
  // related には、つながり先のページ（プロジェクトと親タスク）を id で入れてある。古い形（id → 名前の文字列）も受ける
  const look = id => { const v = related.get(id); return typeof v === 'string' ? { name: v } : v ?? null }
  const project = proj?.type === 'select' ? (proj.select ? { name: proj.select.name } : null) : look(proj?.relation?.[0]?.id)
  const parentProject = project?.parentId ? look(project.parentId) : null
  // 親タスクがあれば、プロジェクトがないときのまとまりに使う
  const parent = look(P[parentKey(m, P)]?.relation?.[0]?.id)?.name || null
  const sched = P[m.scheduled]?.date
  const weightOf = text => WEIGHT.find(([re]) => re.test(text ?? ''))?.[1]
  return {
    id: `notion:${page.id}`,
    source: 'notion',
    kind: 'task',
    title: plain(P[m.title]?.title) || '（無題）',
    course: db.title,
    courseName: project?.name || parent || db.title,
    parentTitle: parent,
    project: project ? { name: project.name, purpose: project.purpose ?? '', priority: project.priority ?? '', status: project.status ?? [], due: project.due ?? null, parent: parentProject?.name ?? null, url: project.url ?? '' } : null,
    due: due.toISOString(),
    dueFrom: endOf(P[m.due]) ? 'due' : 'scheduled',
    scheduled: sched ? { start: sched.start, end: sched.end ?? null } : null,
    description: plain(P[m.memo]?.rich_text),
    estimateHint: est?.type === 'number' ? est.number : minutesOf(est?.select?.name),
    // 重みは、タスクの重要度を先に見て、なければプロジェクトの優先度を使う
    weight: weightOf(imp) ?? weightOf(project?.priority) ?? 1,
    weightFrom: weightOf(imp) ? 'task' : weightOf(project?.priority) ? 'project' : null,
    url: page.url ?? '',
    editedAt: page.last_edited_time ?? null,
    fetchedAt: now.toISOString(),
  }
}

// ページの本文を、文字だけ取り出す（最初の100ブロック）。分解のときに課題文として使う
export async function pageText(notion, pageId) {
  const r = await notion('GET', `/blocks/${pageId}/children?page_size=100`)
  return (r.results ?? []).map(b => plain(b[b.type]?.rich_text)).filter(Boolean).join('\n').slice(0, 4000)
}

// 設定したデータベースからタスクを取る。prev は前回のタスク（本文を取り直すかどうかの判断に使う）
export async function fetchNotionTasks(cfg, { notion = createNotion(cfg.token), prev = [], now = new Date(), log = () => {} } = {}) {
  const old = new Map(prev.map(t => [t.id, t]))
  const related = new Map()
  const out = []
  const getPage = async id => {
    if (related.has(id)) return related.get(id)
    let v = null
    try { v = projectFromPage(await notion('GET', `/pages/${id}`)) } catch (e) { log(`つながり先のページを読めませんでした（${e.message}）`) }
    related.set(id, v)
    return v
  }
  for (const conf of cfg.databases ?? []) {
    let db = conf
    // 所属プロジェクトの列は、つながり先のデータベースを接続したあとで見えるようになる。見えていなければ毎回探し直す。
    // 完了を表す列（複数選択のステータスなど）を初期設定のときに見つけられなかった場合も探し直す
    if (!db.map.project || !db.map.status) {
      try {
        const d = detectMap((await notion('GET', `/databases/${db.id}`)).properties ?? {})
        db = { ...db, map: { ...db.map, project: db.map.project ?? d.project } }
        if (!db.map.status && d.status) Object.assign(db.map, { status: d.status, statusType: d.statusType, doneValues: d.doneValues })
      } catch (e) { log(`データベースの列を読めませんでした（${e.message}）`) }
    }
    const pages = []
    let cursor
    do {
      const r = await notion('POST', `/databases/${db.id}/query`, { filter: buildFilter(db.map), page_size: 100, start_cursor: cursor })
      pages.push(...(r.results ?? []))
      cursor = r.has_more ? r.next_cursor : undefined
    } while (cursor && pages.length < 500)
    // つながり先（所属プロジェクト・親タスク・プロジェクトの親）を読む
    const refs = p => [p.properties?.[db.map.project], p.properties?.[parentKey(db.map, p.properties ?? {})]].map(x => x?.relation?.[0]?.id)
    for (const id of new Set(pages.flatMap(refs).filter(Boolean))) {
      const v = await getPage(id)
      if (v?.parentId) await getPage(v.parentId)
    }
    for (const page of pages) {
      const t = taskFromPage(page, db, related, now)
      if (!t) continue
      // 本文は、ページが書き換わったときだけ取り直す
      const o = old.get(t.id)
      if (o && o.editedAt === t.editedAt) t.body = o.body ?? ''
      else try { t.body = await pageText(notion, page.id) } catch (e) { t.body = ''; log(`本文を取れませんでした：${t.title}（${e.message}）`) }
      if (t.body) t.description = [t.description, t.body].filter(Boolean).join('\n')
      out.push(t)
    }
  }
  return out
}

// Notion のタスクを完了にする（done=false なら元に戻す）。アプリでステップがすべて済んだときに使う。
// 完了を表す列は、チェックボックスがあればそれ、なければステータス（status・select・multi_select）。
// 書き込むには、インテグレーションの機能で「コンテンツを更新」を許可しておく必要がある。
// 戻り値の prev は、ステータスを書き換えたときの元の値（元に戻すときに使う）
export async function setNotionDone(notion, databases, pageId, done = true, prev = null) {
  const id = String(pageId).replace(/^notion:/, '')
  const page = await notion('GET', `/pages/${id}`)
  const dbId = (page.parent?.database_id ?? '').replace(/-/g, '')
  const db = (databases ?? []).find(d => d.id.replace(/-/g, '') === dbId)
  if (!db) throw Object.assign(new Error('このタスクのデータベースが、あいまの設定にありません'), { code: 'no-db' })
  const m = db.map
  const P = page.properties ?? {}
  let props, before = null
  if (m.doneCheckbox && P[m.doneCheckbox]?.type === 'checkbox') {
    props = { [m.doneCheckbox]: { checkbox: done } }
  } else if (m.status && P[m.status] && (m.doneValues ?? []).length) {
    const p = P[m.status], name = m.doneValues[0]
    if (p.type === 'status') { before = p.status?.name ?? null; props = { [m.status]: { status: done ? { name } : prev ? { name: prev } : null } } }
    else if (p.type === 'select') { before = p.select?.name ?? null; props = { [m.status]: { select: done ? { name } : prev ? { name: prev } : null } } }
    else if (p.type === 'multi_select') {
      const cur = (p.multi_select ?? []).map(o => o.name)
      props = { [m.status]: { multi_select: (done ? [...new Set([...cur, name])] : cur.filter(n => !m.doneValues.includes(n))).map(n => ({ name: n })) } }
    }
  }
  if (!props) throw Object.assign(new Error('完了を表す列（チェックボックスかステータス）が見つかりません'), { code: 'no-column' })
  try {
    await notion('PATCH', `/pages/${id}`, { properties: props })
  } catch (e) {
    if (e.code === 'restricted_resource' || /insufficient permissions/i.test(e.message)) {
      throw Object.assign(new Error('Notion に書き込む権限がありません。インテグレーションの設定の「機能」で「コンテンツを更新」にチェックを付けてください'), { code: 'no-permission' })
    }
    throw e
  }
  return { property: Object.keys(props)[0], prev: before }
}
