// iCalendar（.ics）の最小限の読み取り。VEVENT だけを取り出す。
// 折り返し行の連結、エスケープの解除、日時（UTC・日付だけ・TZID 付き）に対応する。

const unescapeText = s => s.replace(/\\([nN,;\\])/g, (_m, c) => (c === 'n' || c === 'N' ? '\n' : c))

// 20261120T145900Z / 20261120T235900 / 20261120 を Date にする。TZID がなければ端末の現地時刻とみなす。
export function parseDate(value, params = {}) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim())
  if (!m) return null
  const [, y, mo, d, h = '0', mi = '0', s = '0', z] = m
  const n = [y, mo, d, h, mi, s].map(Number)
  if (z) return new Date(Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4], n[5]))
  if (params.TZID === 'Asia/Tokyo') return new Date(Date.UTC(n[0], n[1] - 1, n[2], n[3] - 9, n[4], n[5]))
  return new Date(n[0], n[1] - 1, n[2], n[3], n[4], n[5])
}

export function parseICS(text) {
  // RFC 5545：行頭が空白かタブの行は、前の行の続き
  const lines = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const events = []
  let cur = null
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue }
    if (line === 'END:VEVENT') { if (cur) events.push(cur); cur = null; continue }
    if (!cur) continue
    const i = line.indexOf(':')
    if (i < 0) continue
    const [name, ...rawParams] = line.slice(0, i).split(';')
    const params = Object.fromEntries(rawParams.map(p => { const k = p.indexOf('='); return [p.slice(0, k).toUpperCase(), p.slice(k + 1)] }))
    const value = line.slice(i + 1)
    const key = name.toUpperCase()
    if (key === 'DTSTART' || key === 'DTEND' || key === 'LAST-MODIFIED') cur[key] = parseDate(value, params)
    else cur[key] = unescapeText(value)
  }
  return events
}
