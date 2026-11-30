// 課題の一覧を、番号付きの表示用の行にする。番号は add.mjs で資料を足す相手を選ぶのに使う。
const KIND = { 'assign-due': '課題', due: '課題', task: 'タスク', 'quiz-close': '小テスト', 'quiz-open': '小テスト開始', other: '予定' }
const fmt = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' })

export const upcoming = (tasks, now = new Date()) => tasks.filter(t => new Date(t.due) > now && !t.done && t.kind !== 'quiz-open')

export function listLines(tasks, now = new Date()) {
  return upcoming(tasks, now).flatMap((t, i) => {
    const days = (new Date(t.due) - now) / 86400000
    const left = days < 1 ? `あと ${Math.max(1, Math.round(days * 24))} 時間` : `あと ${Math.floor(days)} 日`
    const course = t.courseName ? `${t.courseName}` : t.course
    const marks = [t.submitted ? '提出済み' : '', t.posted === true ? '投稿済み' : t.posted === false ? '未投稿' : '', t.missing ? 'LMS の一覧から消えました' : ''].filter(Boolean).join('・')
    const lines = [`${String(i + 1).padStart(2)}. ${fmt.format(new Date(t.due))}  ${left}  [${KIND[t.kind] ?? '予定'}] ${t.title}${course ? `（${course}）` : ''}${marks ? `  ※${marks}` : ''}`]
    for (const m of t.materials ?? []) lines.push(`      資料：${m.filename ?? m.name}（${m.source === 'manual' ? '自分で追加' : m.origin}）`)
    for (const l of t.links ?? []) lines.push(`      リンク：${l.name}`)
    for (const r of t.related ?? []) lines.push(`      関連する活動：${r.name}（${r.type}）`)
    for (const n of t.notes ?? []) lines.push(`      メモ：${n.text.slice(0, 60)}`)
    return lines
  })
}
