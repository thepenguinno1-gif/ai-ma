// ステップ分解の結果（プラン）の形を確かめ、足りない項目を補う。AI の出力も手で作った出力も、ここを通す。
export const KINDS = ['read', 'watch', 'write', 'solve', 'submit', 'check']
export const WAIT_MAX_MIN = 8 // これより長いステップは、待ち時間向きにしない

// AI の返事から JSON を取り出す（前後に説明文や ``` が付いていてもよい）
export function extractJSON(text) {
  const s = String(text)
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(s)
  const body = fenced ? fenced[1] : s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)
  return JSON.parse(body)
}

export function normalizePlan(raw) {
  if (!raw || !Array.isArray(raw.steps) || !raw.steps.length) throw new Error('steps がありません')
  const ids = new Set()
  const steps = raw.steps.map((s, i) => {
    const title = String(s.title ?? '').trim()
    if (!title) throw new Error(`steps[${i}] に title がありません`)
    let id = String(s.id ?? `s${i + 1}`)
    while (ids.has(id)) id += '_'
    ids.add(id)
    const est = Number(s.estimateMin)
    const estimateMin = Number.isFinite(est) && est > 0 ? Math.round(est * 2) / 2 : null
    const kind = KINDS.includes(s.kind) ? s.kind : 'check'
    // 長さが分からないものと長いものは、待ち時間には出さない
    const fit = s.fit === 'wait' && estimateMin !== null && estimateMin <= WAIT_MAX_MIN ? 'wait' : 'block'
    return {
      id, title, kind, estimateMin, fit,
      doneWhen: String(s.doneWhen ?? '').trim(),
      uses: (Array.isArray(s.uses) ? s.uses : []).map(u => ({ name: String(u.name ?? ''), pages: u.pages ? String(u.pages) : undefined })).filter(u => u.name),
      after: (Array.isArray(s.after) ? s.after : []).map(String),
      needs: s.needs ? String(s.needs) : undefined, // この見積もりに必要な、足りない情報の key
      // LMS がこの状態になったら自動で済みにできるステップ。posted＝最初の投稿が済んだ、submitted＝提出が済んだ
      doneBy: s.doneBy === 'posted' || s.doneBy === 'submitted' ? s.doneBy : undefined,
      done: s.done === true,
    }
  })
  for (const s of steps) s.after = s.after.filter(a => ids.has(a) && a !== s.id)
  const asks = (Array.isArray(raw.asks) ? raw.asks : []).map(a => ({
    key: String(a.key ?? '').trim(), label: String(a.label ?? '').trim(), unit: String(a.unit ?? '').trim(), why: String(a.why ?? '').trim(),
  })).filter(a => a.key && a.label)
  return { steps, asks, note: raw.note ? String(raw.note) : '' }
}
