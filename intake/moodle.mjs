// Moodle の「カレンダーのエクスポート」で得た予定を、課題（タスク）の形に直す。
// 予定の題は「<課題名> の提出期限」「<name> is due」のように言語ごとの決まり文句が付くので、外して課題名にする。
import { parseICS } from './ical.mjs'

const PATTERNS = [
  [/^「?(.+?)」?\s*の?提出期限(?:です)?$/, 'assign-due'],
  [/^(.+?) is due$/i, 'assign-due'],
  // 実際の Science Tokyo LMS で見つかった形。フォーラムなど、課題以外の活動の期限に付く
  [/^(.+?)\s*が期限です。?$/, 'due'],
  [/^(.+?) is due to be (?:graded|completed)$/i, 'due'],
  [/^「?(.+?)」?\s*(?:の受験)?(?:終了|締切)$/, 'quiz-close'],
  [/^(.+?) closes$/i, 'quiz-close'],
  [/^「?(.+?)」?\s*(?:の受験)?開始$/, 'quiz-open'],
  [/^(.+?) opens$/i, 'quiz-open'],
]

export function classify(summary) {
  const s = (summary ?? '').trim()
  for (const [re, kind] of PATTERNS) {
    const m = re.exec(s)
    if (m) return { title: m[1].trim(), kind }
  }
  return { title: s, kind: 'other' }
}

// baseUrl は LMS のサイトの URL（例 https://lms.example.ac.jp）。その日のカレンダーへのリンクを作るのに使う。
export function tasksFromICS(text, baseUrl, now = new Date()) {
  return parseICS(text)
    .filter(e => e.UID && e.DTSTART)
    .map(e => {
      const { title, kind } = classify(e.SUMMARY)
      const due = e.DTEND && e.DTEND > e.DTSTART ? e.DTEND : e.DTSTART
      return {
        id: `moodle:${e.UID}`,
        source: 'moodle-ical',
        kind,
        title,
        course: (e.CATEGORIES ?? '').trim(),
        due: due.toISOString(),
        description: (e.DESCRIPTION ?? '').trim(),
        link: baseUrl ? `${baseUrl}/calendar/view.php?view=day&time=${Math.floor(due.getTime() / 1000)}` : '',
        fetchedAt: now.toISOString(),
      }
    })
    .sort((a, b) => a.due.localeCompare(b.due))
}

// 前回までの一覧に新しい取得結果を重ねる。人やアプリが付けた項目（done、見積もり、ステップ）は残す。
// 取得結果から消えた課題は、締切前なら「LMS から消えた」と印を付けて残し、締切を過ぎていれば落とす。
export function mergeTasks(prev, fetched, now = new Date(), source = 'moodle-ical') {
  const old = new Map(prev.map(t => [t.id, t]))
  const seen = new Set()
  const out = fetched.map(t => {
    seen.add(t.id)
    const o = old.get(t.id)
    // Notion で完了を外したページがまた取れたら、済みの印も外す
    return { ...o, ...t, firstSeenAt: o?.firstSeenAt ?? t.fetchedAt, missing: undefined, ...(source === 'notion' ? { done: undefined } : {}) }
  })
  for (const o of prev) {
    if (seen.has(o.id)) continue
    if (o.source !== source) out.push(o) // ほかの取り込み元の課題はそのまま残す
    else if (new Date(o.due) <= now) continue
    // Notion では、完了にしたページは取得結果から外れる。済みとして残す
    else if (source === 'notion') out.push({ ...o, done: true })
    else out.push({ ...o, missing: true })
  }
  return out.sort((a, b) => a.due.localeCompare(b.due))
}
