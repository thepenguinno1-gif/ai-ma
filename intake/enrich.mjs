// 取り込んだ課題に、ウェブサービスで分かる情報を足す：科目名、課題ページへのリンク、提出済みかどうか、関連する資料。
// 「関連する資料」は、課題と同じ授業回（セクション）に置かれたファイルと、課題そのものに添付されたファイル。
// 同じ回にファイルがなければ、直前の回までさかのぼる（課題だけ別のセクションに置く科目があるため）。
// 動画などファイルとして取れない活動は、名前とリンクだけを「関連する活動」として残す。
import fs from 'node:fs'
import path from 'node:path'

const MAX_BYTES = 100 * 1024 * 1024
const LOOK_BACK = 2 // 同じ回に資料がないとき、何回前までさかのぼるか
const GUIDE = /ガイド|guide|案内|はじめに|introduction/i
const SKIP_MIME = /^(video|audio)\//
const safe = s => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120)
const strip = html => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

// ws(fn, params) と download(fileurl, dest) は外から渡す（テストでは偽物を渡す）
export async function enrich(tasks, { ws, download, dir, now = new Date(), log = () => {} }) {
  const site = await ws('core_webservice_get_site_info')
  const courses = await ws('core_enrol_get_users_courses', { userid: site.userid })
  const byShort = new Map(courses.map(c => [c.shortname, c]))

  // これからの予定（提出が残っているもの）。予定の番号が、カレンダーから取り込んだ課題の番号と同じ
  const events = new Map()
  let after
  for (let page = 0; page < 5; page++) {
    const r = await ws('core_calendar_get_action_events_by_timesort', {
      timesortfrom: Math.floor(now / 1000) - 14 * 86400, timesortto: Math.floor(now / 1000) + 120 * 86400, limitnum: 50, aftereventid: after,
    })
    for (const e of r.events ?? []) events.set(String(e.id), e)
    if ((r.events ?? []).length < 50) break
    after = r.lastid
  }

  const contentsCache = new Map()
  const contents = async id => contentsCache.get(id) ?? contentsCache.set(id, await ws('core_course_get_contents', { courseid: id })).get(id)
  const assignCache = new Map()
  const assigns = async id => assignCache.get(id) ?? assignCache.set(id, (await ws('mod_assign_get_assignments', { courseids: [id] })).courses?.[0]?.assignments ?? []).get(id)

  const report = { courses: courses.length, named: 0, linked: 0, files: 0, skipped: [], failed: [] }
  for (const t of tasks) {
    if (t.source !== 'moodle-ical' || new Date(t.due) < now - 2 * 86400e3) continue
    const course = byShort.get(t.course)
    if (!course) continue
    t.courseName = course.fullname
    t.courseId = course.id
    report.named++

    const ev = events.get(t.id.replace(/^moodle:/, '').split('@')[0])
    const sections = await contents(course.id)
    let section, mod
    for (const s of sections) {
      // 予定の instance は「コース上の活動の番号」で、モジュールの id にあたる（モジュールの instance とは別物）
      const m = (s.modules ?? []).find(m => (ev ? m.modname === ev.modulename && m.id === ev.instance : false)) ?? (s.modules ?? []).find(m => m.name === t.title)
      if (m) { section = s; mod = m; break }
    }
    if (ev?.url) t.url = ev.url
    else if (mod?.url) t.url = mod.url
    if (t.url) report.linked++
    if (!section) continue
    t.section = section.name
    t.sectionSummary = strip(section.summary)

    const found = []  // { key, name, filename, fileurl, size, mimetype, modified, origin, sec }
    const links = []
    const related = [] // ファイルとして取れない活動（講義動画、ページ、別の課題など）
    const filesOf = (sec, origin) => {
      const out = []
      for (const m of sec.modules ?? []) {
        if (m.uservisible === false || m.modname === 'page') continue
        for (const c of m.contents ?? []) {
          if (c.type === 'file' && c.fileurl) out.push({ key: `lms:${m.id}:${c.filepath ?? '/'}${c.filename}`, name: m.name, filename: c.filename, fileurl: c.fileurl, size: c.filesize, mimetype: c.mimetype ?? '', modified: c.timemodified, origin, sec, url: m.url })
        }
      }
      return out
    }
    found.push(...filesOf(section, '同じ授業回の資料'))
    for (const m of section.modules ?? []) {
      if (m.uservisible === false || m === mod) continue
      for (const c of m.contents ?? []) if (c.type === 'url' && c.fileurl) links.push({ name: m.name, url: c.fileurl })
      if (!(m.contents ?? []).some(c => c.type === 'file') && m.modname !== 'url' && m.url) related.push({ type: m.modname, name: m.name, url: m.url })
    }
    if (!found.length) {
      const at = sections.indexOf(section)
      for (let k = 1; k <= LOOK_BACK && at - k >= 1 && !found.length; k++) found.push(...filesOf(sections[at - k], `${sections[at - k].name} の資料（直前の回）`))
    }
    // 科目の案内ページ（採点の決まりや進め方）。HTML のまま保存する
    for (const s of sections) {
      if (!(s.section === 0 || GUIDE.test(s.name))) continue
      for (const m of s.modules ?? []) {
        const c = (m.contents ?? []).find(c => c.type === 'file' && c.fileurl)
        if (m.modname === 'page' && m.uservisible !== false && c) found.push({ key: `lms:page${m.id}`, name: m.name, filename: `${safe(m.name)}.html`, fileurl: c.fileurl, size: c.filesize ?? 0, mimetype: 'text/html', modified: c.timemodified, origin: '科目の案内', sec: s, url: m.url })
      }
    }
    if (mod?.modname === 'assign') {
      const a = (await assigns(course.id)).find(a => a.id === mod.instance)
      for (const f of [...(a?.introattachments ?? []), ...(a?.introfiles ?? [])]) {
        found.push({ key: `lms:assign${a.id}:${f.filename}`, name: `${t.title} の添付`, filename: f.filename, fileurl: f.fileurl, size: f.filesize, mimetype: f.mimetype ?? '', modified: f.timemodified, origin: '課題の添付', url: mod.url })
      }
      if (a?.intro && !t.description) t.description = strip(a.intro)
      try {
        const st = await ws('mod_assign_get_submission_status', { assignid: mod.instance })
        t.submitted = st.lastattempt?.submission?.status === 'submitted'
      } catch (e) { log(`提出状況を取れませんでした：${t.title}（${e.message}）`) }
    }
    if (mod?.modname === 'forum') {
      // フォーラム形式の課題は、自分が投稿を始めたかどうかだけ分かる（ほかの人への返信の有無は見ていない）
      try {
        const d = await ws('mod_forum_get_forum_discussions', { forumid: mod.instance, perpage: 100 })
        t.posted = (d.discussions ?? []).some(x => x.userstartedid === site.userid || x.userid === site.userid)
      } catch (e) { log(`投稿の状況を取れませんでした：${t.title}（${e.message}）`) }
    }

    const kept = (t.materials ?? []).filter(m => m.source !== 'lms')
    const prev = new Map((t.materials ?? []).filter(m => m.source === 'lms').map(m => [m.id, m]))
    const out = []
    for (const f of found) {
      if (out.some(o => o.id === f.key)) continue
      if (SKIP_MIME.test(f.mimetype) || f.size > MAX_BYTES) { report.skipped.push(`${f.filename}（${SKIP_MIME.test(f.mimetype) ? '動画・音声' : '100MB 超'}）`); continue }
      const sec = f.sec ?? section
      const dest = path.join(dir, 'materials', String(course.id), safe(sec.name || `section${sec.section}`), safe(f.filename))
      const old = prev.get(f.key)
      if (!(old && old.modified === f.modified && old.size === f.size && fs.existsSync(old.path))) {
        fs.mkdirSync(path.dirname(dest), { recursive: true })
        try { await download(f.fileurl, dest) } catch (e) { report.failed.push(`${f.filename}（${e.message}）`); continue }
      }
      out.push({ id: f.key, source: 'lms', origin: f.origin, name: f.name, filename: f.filename, path: old?.path && fs.existsSync(old.path) && old.modified === f.modified ? old.path : dest, size: f.size, mimetype: f.mimetype, modified: f.modified, url: f.url ?? '' })
      report.files++
    }
    t.materials = [...out, ...kept]
    t.links = links
    t.related = related
  }
  return report
}
