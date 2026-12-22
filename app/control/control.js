// 操作ウインドウ：付箋の壁。
//   列：期限切れ（Notion）・今日から7日間（1日1列）・それ以降・できた
//   付箋には名前と残りだけ。大きさは残りの作業の量、ピンの色は間に合うかどうか、判子はステップがすべて済んだしるし
//   押すと付箋がめくれて、裏にステップと資料が出る。ステップを済みにすると、小さくちぎれて「できた」の山へ飛ぶ
//   次に出す順と見通しは「見通し」の紙に、設定は「設定」の紙に、やったことは「できた」の山を押すと出る紙にまとめる
const $ = s => document.querySelector(s)
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const WD = ['日', '月', '火', '水', '木', '金', '土']
const md = d => `${d.getMonth() + 1}/${d.getDate()}`
const hm = d => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
const when = iso => { const d = new Date(iso); return `${md(d)}(${WD[d.getDay()]}) ${hm(d)}` }
const mins = m => (m < 60 ? `${m}分` : `${Math.floor(m / 60)}時間${m % 60 ? `${m % 60}分` : ''}`)
const pct = v => (v === null ? '–' : `${Math.round(v * 100)}%`)
const dayStart = (d, add = 0) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() + add); return x }
const weekStart = now => dayStart(now, -((now.getDay() + 6) % 7))           // 月曜 0:00
// id から決まる傾き。同じ付箋はいつも同じ角度で貼られる
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295 }
const tilt = id => Math.round((hash(id) * 5 - 2.5) * 10) / 10
const remainMin = t => t.summary.waitMin + t.summary.blockMin
const finished = t => t.summary.total > 0 && t.summary.done === t.summary.total
const VERDICT = { ok: '間に合う', tight: '余裕わずか', late: '間に合わない' }
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
// ⌘K は Mac の書き方。Windows では Ctrl+K と見せる
const MOD = aima.platform === 'darwin' ? '⌘' : 'Ctrl'
document.querySelectorAll('[data-act=palette] kbd')[0].textContent = MOD

let last = null
let openId = ''              // めくっている付箋
let drawer = ''              // 'outlook'・'done'・'settings'
const seen = new Set()       // もう貼ってある付箋（新しく来たものだけ、貼る動きをする）
const openDone = new Set()   // 済みのステップを開いている課題
let first = true
let lastNext = ''          // 次の一手が変わったときだけ、付箋を揺らす

function render(s) {
  last = s
  const now = new Date()
  applyTheme(s.theme)
  header(s)
  if (!document.activeElement?.closest?.('.top')) topArea(s, now)
  wall(s, now)
  if (openId && !document.activeElement?.closest?.('#sheet input')) {
    const t = s.tasks.find(x => x.id === openId)
    if (t) $('#sheet').querySelector('.card').outerHTML = card(t, now)
    else closeSheet()
  }
  if (drawer && !document.activeElement?.closest?.('#drawer input')) $('#drawer').innerHTML = drawerHtml(drawer, s, now)
  first = false
}

// ---------- 季節：壁の色と、ゆっくり舞うもの ----------
function applyTheme(th) {
  const b = document.body
  const want = th ? [`s-${th.season}`, th.weather ? `w-${th.weather}` : '', th.night ? 'night' : ''].filter(Boolean) : []
  b.className = [...b.className.split(' ').filter(c => c && !/^(s|w)-|^night$/.test(c)), ...want].join(' ')
  fx.set(th)
}

// ---------- 上の帯 ----------
function header(s) {
  $('#pause').textContent = s.paused ? '再開する' : '止める'
  $('#pause').classList.toggle('on', s.paused)
  $('#sync').classList.toggle('spin', !!s.lms.syncing)
  $('#sync').title = s.lms.syncing ? '取り込み中…' : '課題を取り込む'
  $('#status').innerHTML = s.paused ? '<i class="off"></i>止めています' : s.waiting ? '<i class="wait"></i>AIの回答待ち' : '<i></i>見張り中'
  const n = []
  if (s.newVersion) n.push(`<span class="notice glass">新しい版（${esc(s.newVersion)}）があります。<a data-act="open-download">ダウンロードのページを開く</a>　入れ直しても、設定と記録は残ります</span>`)
  if (!s.lms.setup && !s.notion.setup) n.push('<span class="notice glass">課題の取り込み元がまだありません。<a data-act="setup">はじめの設定</a>から登録してください</span>')
  else if (!s.lms.connected) n.push('<span class="notice glass">LMS は締切だけ取れています。<a data-act="lms-connect">連携する</a>と科目名・資料・提出状況も取れます</span>')
  if (s.notion.setup && s.notion.error) n.push(`<span class="notice glass bad">Notion：${esc(s.notion.error)}</span>`)
  if (s.lms.message) n.push(`<span class="notice glass">${esc(s.lms.message)}</span>`)
  if (s.decomp) n.unshift(`<span class="notice glass decomp"><i></i>${esc(s.ai.name || 'AI')} で課題を分けています　${Math.min(s.decomp.done + 1, s.decomp.total)} / ${s.decomp.total}${s.decomp.title ? `：${esc(s.decomp.title)}` : ''}</span>`)
  else if (s.ai.provider !== 'rules' && s.ai.message) n.push(`<span class="notice glass bad" title="${esc(s.ai.message)}">分解できなかった課題があります：${esc(s.ai.message.slice(0, 60))}　<a data-act="setup-ai">AI を設定する</a></span>`)
  if (s.ai.provider === 'rules' && s.ai.message) n.push(`<span class="notice glass" title="${esc(s.ai.message)}">AI が使えなかったので、決まった手順で分けました。<a data-act="setup-ai">AI を設定する</a></span>`)
  $('#notices').innerHTML = n.join('')
}

// ---------- 上：次の一手と、ひとことの集計 ----------
function topArea(s, now) {
  const q = s.queue[0]
  const within = d => s.tasks.filter(t => new Date(t.due) < dayStart(now, d)).length
  const late = s.tasks.filter(t => t.verdict?.status === 'late')
  const total = s.tasks.reduce((a, t) => a + remainMin(t), 0)
  const next = q
    ? `<div class="nextnote note" style="--h:${q.hue};--hb:83%" data-open="${esc(q.id)}">
        <span class="pin" style="--pc:hsl(${q.hue} 55% 48%)"></span>
        <small>次の一手・約${q.estimateMin}分　${esc(q.task)}</small><b>${esc(q.step)}</b>
        <div class="acts"><button data-act="try">ボードで出す</button><button data-open="${esc(q.id)}">めくる</button></div></div>`
    : `<div class="nextnote note none" style="--h:40"><span class="tape"></span><small>次の一手</small><b>${esc(emptyReason(s))}</b>${!s.lms.setup && !s.notion.setup ? '<div class="acts"><button data-act="setup">はじめの設定を開く</button></div>' : ''}</div>`
  const key = q ? `${q.id}|${q.step}` : ''
  $('#top').innerHTML = `${next}
    <div class="cap glass">
      <div class="hand">今日まで <b>${within(1)}</b> 件　・　7日のうちに <b>${within(7)}</b> 件　・　ぜんぶで <b>${s.tasks.length}</b> 件</div>
      <div class="hand" style="margin-top:4px">残りの作業はあわせて <b>${mins(total)}</b>${late.length ? `　・　<a data-open="${esc(late[0].id)}" style="color:var(--late);cursor:pointer">間に合わない見込み ${late.length} 件</a>` : ''}</div>
      <div class="hint" style="margin-top:6px">付箋を押すとめくれます。<kbd>${MOD}</kbd><kbd>K</kbd> で探す・操作する</div>
      ${legend(s)}
    </div>`
  if (key && key !== lastNext && !reduced) $('#top .nextnote')?.classList.add('wiggle')
  lastNext = key
}

// 次の一手が出せないとき、その理由と、次にすることを言う
function emptyReason(s) {
  if (!s.lms.setup && !s.notion.setup) return '課題の取り込み元を登録すると、ここに次の一手が出ます'
  if (s.lms.syncing && !s.tasks.length) return '課題を取り込んでいます…'
  if (s.decomp) return '課題をステップに分けています。済むと、ここに次の一手が出ます'
  if (!s.tasks.length) return '締切の近い課題は、今はありません'
  if (s.tasks.every(t => t.summary.total > 0 && t.summary.done === t.summary.total)) return 'ステップはすべて済んでいます。おつかれさまでした'
  return '今、待ち時間に出せる短いステップはありません。付箋をめくると、まとまった時間で進めるステップが見られます'
}

// 色の見本：付箋の色は科目（LMS）・プロジェクト（Notion）を表す
function legend(s) {
  const seen = new Map()
  for (const t of s.tasks) if (!seen.has(t.colorGroup)) seen.set(t.colorGroup, t.hue)
  if (!seen.size) return ''
  return `<div class="legend" title="付箋の色は、科目（LMS）とプロジェクト（Notion）を表します"><span>色：</span>${[...seen].map(([g, h]) => `<span class="lg" style="--h:${h}"><i></i>${esc(g)}</span>`).join('')}</div>`
}

// ---------- 壁：列と付箋 ----------
function wall(s, now) {
  const cols = []
  const od = s.overdue ?? []
  if (od.length) cols.push({ cls: 'over', head: '期限切れ', sub: 'Notion', items: od.map(o => ({ html: overdueNote(o) })) })
  for (let i = 0; i < 7; i++) {
    const a = dayStart(now, i), b = dayStart(now, i + 1)
    const its = s.tasks.filter(t => { const d = new Date(t.due); return d >= a && d < b })
    const wd = a.getDay()
    cols.push({
      cls: '', today: i === 0, wk: wd === 6 ? 'wkend' : wd === 0 ? 'sun' : '',
      head: i === 0 ? '今日' : i === 1 ? '明日' : WD[wd], sub: `${md(a)}${i < 2 ? `(${WD[wd]})` : ''}`,
      load: its.reduce((x, t) => x + remainMin(t), 0), items: its.map(t => ({ html: note(t, now) })),
    })
  }
  const later = s.tasks.filter(t => new Date(t.due) >= dayStart(now, 7))
  cols.push({ cls: 'later', head: 'それ以降', sub: '', load: later.reduce((x, t) => x + remainMin(t), 0), items: later.map(t => ({ html: note(t, now, true) })) })

  const html = cols.map(c => `<section class="col ${c.cls} ${c.today ? 'today' : ''}">
      <div class="colh glass ${c.wk ?? ''}"><b>${c.head}</b><span>${c.sub}</span>${c.load ? `<em>${mins(c.load)}</em>` : ''}</div>
      <div class="colbody">${c.items.map(x => x.html).join('') || '<div class="empty">なし</div>'}</div></section>`).join('')
    + doneCol(s, now)
  // 縦に流した位置は、描き直しても保つ
  const scrolls = [...document.querySelectorAll('.colbody')].map(el => el.scrollTop)
  const hscroll = $('#cols').scrollLeft
  $('#cols').style.setProperty('--n', cols.length)
  $('#cols').innerHTML = html
  document.querySelectorAll('.colbody').forEach((el, i) => { el.scrollTop = scrolls[i] ?? 0 })
  $('#cols').scrollLeft = hscroll
  stick()
}

function note(t, now, isLater = false) {
  const sm = t.summary
  const rem = remainMin(t)
  const v = t.verdict?.status
  const pin = v === 'late' || v === 'tight' ? `<span class="pin ${v}"></span>` : `<span class="tape" style="--tr:${(hash(t.id + 't') * 8 - 4).toFixed(1)}deg"></span>`
  const d = new Date(t.due)
  const time = isLater ? md(d) : d.getHours() === 23 && d.getMinutes() === 59 ? '' : `${hm(d)}まで`
  const dots = sm.total ? `<div class="dots" title="${sm.done}/${sm.total} 済み"><i style="width:${(sm.done / sm.total) * 100}%"></i></div>` : ''
  const hgt = isLater ? 56 : Math.round(64 + Math.min(86, rem * 0.75))
  const asks = t.asks.some(a => !a.value)
  const dec = last?.decomp
  const planning = dec?.current === t.id ? '分解中…' : dec?.queue.includes(t.id) ? '分解待ち' : '未分解'
  return `<div class="note ${dec?.current === t.id ? 'decomp' : ''} ${finished(t) ? 'fin' : ''} ${v === 'late' ? 'late' : ''} ${isLater ? 'later' : ''}" data-id="${esc(t.id)}" style="--h:${t.hue};--r:${tilt(t.id)}deg;--hgt:${hgt}px" title="${esc(`${t.course}\n${t.title}\n締切 ${when(t.due)}`)}">
    ${pin}${asks ? '<span class="q" title="足りない情報があります">？</span>' : ''}
    <div class="t">${esc(t.title)}</div>${isLater ? '' : dots}
    <div class="m">${[time, sm.total ? (rem ? `残り${mins(rem)}` : '') : planning].filter(Boolean).join('・')}</div>
    ${finished(t) ? '<span class="stamp">済</span>' : ''}</div>`
}
function overdueNote(o) {
  return `<div class="note overdue" data-overdue="${esc(o.id)}" style="--h:20;--hb:86%;--r:${tilt(o.id) - 2}deg;--hgt:62px" title="Notion で開く">
    <span class="tape"></span><div class="t">${esc(o.title)}</div>
    <div class="m">${md(new Date(o.due))} が期限</div></div>`
}

// できたの山：今週終えたステップの数だけ、紙が積み重なる
function doneCol(s, now) {
  const wk = (s.done ?? []).filter(d => new Date(d.at) >= weekStart(now))
  const n = Math.min(wk.length, 22)
  const slips = wk.slice(0, n).reverse().map((d, i) => `<i style="--h:${d.hue ?? 35};--r:${(hash(d.at) * 10 - 5).toFixed(1)}deg;bottom:${i * 7}px"></i>`).join('')
  const waitMin = wk.filter(d => d.wait).reduce((a, d) => a + (d.min ?? 0), 0)
  return `<section class="col doneCol"><div class="colh glass"><b>できた</b><span>今週</span></div>
    <div class="colbody" data-act="done-sheet" title="押すと振り返り">
      <div class="pile" id="pile" style="--ph:${Math.max(28, n * 7 + 22)}px">${slips}</div>
      <div class="pilecount glass"><b id="pilen">${wk.length}</b><span>${waitMin ? `待ち時間で ${waitMin}分` : 'ステップ'}</span></div>
    </div></section>`
}

// 新しく来た付箋だけ、上から貼られる動きにする。初めて開いたときは全部を順に貼る
function stick() {
  let k = 0
  document.querySelectorAll('.note[data-id],.note[data-overdue]').forEach(el => {
    const id = el.dataset.id || el.dataset.overdue
    if (seen.has(id)) return
    seen.add(id)
    if (reduced) return
    const r = parseFloat(el.style.getPropertyValue('--r')) || 0
    el.animate([
      { transform: `translateY(-26px) rotate(${r + 9}deg) scale(1.14)`, opacity: 0, boxShadow: '0 26px 30px -12px rgba(0,0,0,.35)' },
      { opacity: 1, offset: 0.55 },
      { transform: `rotate(${r}deg)` },
    ], { duration: 560, delay: first ? 60 + k * 45 : 0, easing: 'cubic-bezier(.3,1.5,.5,1)', fill: 'backwards' })
    k++
  })
}

// ---------- めくる ----------
function card(t, now) {
  const sm = t.summary
  const soon = new Date(t.due) - now < 24 * 3600e3
  const h = (new Date(t.due) - now) / 3600e3
  const left = h < 24 ? `あと ${Math.max(1, Math.round(h))} 時間` : `あと ${Math.floor(h / 24)} 日`
  const v = t.verdict && t.verdict.status !== 'done' ? t.verdict : null
  const doneCount = t.steps.filter(x => x.status === 'done').length
  const fold = doneCount >= 3 && !openDone.has(t.id)
  const check = '<svg viewBox="0 0 28 28"><path d="M5 15 L11 21 L24 5"/></svg>'
  const row = (x, n) => `<li class="step ${x.status} ${x.id === t.nextStep && x.status !== 'done' ? 'next' : ''}" data-step="${esc(x.id)}" title="${esc(x.doneWhen ? '区切り：' + x.doneWhen : '')}">
      <span class="box">${x.status === 'done' ? check : ''}</span>
      <span class="tx">${esc(x.title)}${x.status === 'done' ? (x.auto ? '<span class="tag">LMS で確認</span>' : '') : `<span class="tag ${x.fit}">${x.fit === 'wait' ? '待ち時間向き' : 'まとまった時間'}</span>`}
        ${x.status === 'done' ? '' : `<br>${x.uses.map(u => !u.found ? `<span class="ref">見るもの：${esc(u.name)}${u.pages ? `（${esc(u.pages)}）` : ''}</span>` : `<a class="use" data-act="view" data-task="${esc(t.id)}" data-material="${esc(u.name)}" data-pages="${esc(u.pages ?? '')}">資料 ${esc(u.name)}${u.pages ? ` p.${esc(u.pages)}` : ''}</a>`).join('')}`}</span>
      <span class="e">${x.estimateMin ? `${x.estimateMin}分` : ''}</span></li>`
  const rows = t.steps.map((x, k) => (fold && x.status === 'done' ? '' : row(x, k + 1))).join('')
  const foldRow = doneCount >= 3 ? `<li class="fold" data-act="fold" data-task="${esc(t.id)}">${fold ? `済みの ${doneCount} ステップを表示` : '済みのステップをたたむ'}</li>` : ''
  const asks = t.asks.filter(a => !a.value).map(a => `<div class="ask"><label>${esc(a.label)}を教えてください</label><p>${esc(a.why)}</p>
      <input type="number" min="1" data-task="${esc(t.id)}" data-key="${esc(a.key)}" placeholder="${esc(a.unit)}"> ${esc(a.unit)} <button data-act="save-input">保存</button></div>`).join('')
  const link = (name, label) => `<a class="mat" data-act="view" data-task="${esc(t.id)}" data-material="${esc(name)}">${label}</a>`
  const mats = [...t.materials.map(x => link(x.id, `${esc(x.name)}（${esc(x.origin)}）`)), ...t.related.map(r => link(r, `${esc(r)}（ブラウザで開く）`)), ...t.notes.map(n => `メモ：${esc(n)}`)]
  const gate = t.gate.length ? `<div class="alert">待ち時間で進められるステップは、「${t.gate.map(esc).join('」「')}」が済むまでありません。</div>` : ''
  return `<div class="card" style="--h:${t.hue}">
    <span class="tape"></span><button class="x" data-act="close" aria-label="閉じる">✕</button>
    <div class="course">${t.source}・${esc(t.course)}</div>
    <h2>${esc(t.title)}</h2>
    <div class="due">締切 <b class="${soon ? 'soon' : ''}">${when(t.due)}</b><span>${t.submitted ? '提出済み' : left}</span>${v ? `<span class="vstamp ${v.status}">${v.status === 'late' ? `${v.shortMin}分 足りない` : VERDICT[v.status]}</span>` : ''}</div>
    <div class="row chatrow">
      <button class="primary" data-act="work" data-task="${esc(t.id)}">取り組む</button>
      <button data-act="chat-toggle" data-task="${esc(t.id)}" class="${t.chatOn ? 'on' : ''}" title="オンにすると、取り組むときに、このタスク専用の Claude Code のチャットを右に並べて開きます">AI チャットと組む：${t.chatOn ? 'オン' : 'オフ'}</button>
    </div>
    ${t.project?.purpose || t.project?.status?.length ? `<p class="purpose">${t.project.status.map(esc).join('・')}${t.project.purpose ? `　目的：${esc(t.project.purpose)}` : ''}</p>` : ''}
    ${t.steps.length ? `<div class="prog"><span class="bar"><i style="width:${sm.total ? (sm.done / sm.total) * 100 : 0}%"></i></span><span><b>${sm.done} / ${sm.total}</b> 済み　残り：待ち時間で ${sm.waitMin}分・まとまった時間 ${sm.blockMin}分</span></div>` : `<p class="hint">${last?.decomp?.current === t.id ? 'いま AI がステップに分けています。少し待ってください。' : last?.decomp?.queue.includes(t.id) ? '順番に AI がステップに分けています。少し待ってください。' : 'まだステップに分けていません。 <button data-act="redo">いま分ける</button>'}</p>`}
    ${gate}
    <ol class="steps">${foldRow}${rows}</ol>
    ${asks}
    <details><summary>資料 ${t.materials.length} 個・活動 ${t.related.length} 件${t.notes.length ? `・メモ ${t.notes.length} 件` : ''}</summary><ul>${mats.map(x => `<li>${x}</li>`).join('') || '<li>なし</li>'}</ul></details>
    <div class="row">
      <button data-act="open-task" data-task="${esc(t.id)}">${t.source} で開く</button>
      <button data-act="add-files" data-task="${esc(t.id)}">資料を足す</button>
      <button data-act="add-note" data-task="${esc(t.id)}">メモを足す</button>
      <button data-act="no-ai" data-task="${esc(t.id)}" class="${t.noAI ? 'on' : ''}">${t.noAI ? 'AIに読ませない（設定中）' : 'AIに読ませない'}</button>
    </div></div>`
}

// 付箋が、その場で裏返りながら手前に来る：前半は付箋が90°まで回り、後半は裏（詳細）が−90°から戻る
function openSheet(id, from) {
  const t = last?.tasks.find(x => x.id === id)
  if (!t) return
  if (openId) closeSheet(true)
  openId = id
  $('#sheet').innerHTML = card(t, new Date())
  $('#veil').classList.add('on')
  const c = $('#sheet .card')
  if (!from || reduced) { c.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' }); return }
  const a = from.getBoundingClientRect(), b = c.getBoundingClientRect()
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2, bx = b.left + b.width / 2, by = b.top + b.height / 2
  const ghost = from.cloneNode(true)
  Object.assign(ghost.style, { position: 'fixed', left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, margin: 0, zIndex: 55, transition: 'none' })
  document.body.appendChild(ghost)
  from.style.visibility = 'hidden'
  const midx = (bx - ax) * 0.45, midy = (by - ay) * 0.45, mids = 1 + (b.width / a.width - 1) * 0.3
  c.style.opacity = '0'
  ghost.animate([{ transform: `rotate(${tilt(id)}deg)` }, { transform: `translate(${midx}px,${midy}px) scale(${mids}) perspective(800px) rotateY(90deg)` }], { duration: 210, easing: 'cubic-bezier(.5,0,.9,.5)', fill: 'forwards' })
    .finished.then(() => {
      ghost.remove()
      c.style.opacity = ''
      const sx = (a.width * mids) / b.width
      c.animate([
        { transform: `translate(${ax + midx - bx}px,${ay + midy - by}px) scale(${sx}) perspective(1200px) rotateY(-90deg)` },
        { transform: 'perspective(1200px) rotateY(8deg)', offset: 0.75 },
        { transform: 'none' },
      ], { duration: 420, easing: 'cubic-bezier(.2,.9,.3,1)' })
    })
}
function closeSheet(instant = false) {
  const id = openId
  openId = ''
  $('#veil').classList.remove('on')
  const c = $('#sheet .card')
  const from = document.querySelector(`.note[data-id="${CSS.escape(id)}"]`)
  const done = () => { $('#sheet').innerHTML = ''; if (from) { from.style.visibility = ''; if (!reduced && !instant) from.animate([{ transform: `rotate(${tilt(id) + 5}deg) scale(1.08)` }, { transform: `rotate(${tilt(id)}deg)` }], { duration: 380, easing: 'cubic-bezier(.3,1.6,.5,1)' }) } }
  if (!c || instant || reduced) return done()
  const b = c.getBoundingClientRect()
  const a = from?.getBoundingClientRect()
  const to = a ? `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px,${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${a.width / b.width}) perspective(1200px) rotateY(90deg)` : 'scale(.9)'
  c.animate([{ transform: 'none', opacity: 1 }, { transform: to, opacity: a ? 1 : 0 }], { duration: 300, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' }).finished.then(done)
}

// ステップを済みにする：チェックを描き、小さな紙がちぎれて「できた」の山へ飛ぶ。記録は動きのあとに送る
function finishStep(li, taskId, stepId) {
  const t = last.tasks.find(x => x.id === taskId)
  li.classList.add('done', 'just')
  li.querySelector('.box').innerHTML = '<svg viewBox="0 0 28 28"><path d="M5 15 L11 21 L24 5"/></svg>'
  if (!reduced) fly(li.querySelector('.box'), t?.hue ?? 35)
  setTimeout(() => aima.act('toggle', { task: taskId, step: stepId }), reduced ? 0 : 520)
}
function fly(fromEl, hue) {
  const pile = $('#pile')
  const a = fromEl.getBoundingClientRect()
  const p = pile?.getBoundingClientRect()
  const visible = p && p.right <= innerWidth && p.left >= 0
  const tx = visible ? p.left + p.width / 2 : innerWidth - 40, ty = visible ? p.top : 70
  const f = document.createElement('div')
  f.className = 'flyer'
  f.style.background = `hsl(${hue} 70% 80%)`
  f.style.left = `${a.left}px`; f.style.top = `${a.top}px`
  document.body.appendChild(f)
  const dx = tx - a.left, dy = ty - a.top
  // 放物線：途中で少し上に持ち上がり、回りながら落ちる
  const kf = [0, 0.25, 0.5, 0.75, 1].map(k => ({ transform: `translate(${dx * k}px,${dy * k - Math.sin(k * Math.PI) * 140}px) rotate(${k * 540}deg) scale(${1 - k * 0.25})`, offset: k }))
  f.animate(kf, { duration: 720, easing: 'cubic-bezier(.4,0,.6,1)' }).finished.then(() => {
    f.remove()
    if (!pile) return
    pile.classList.remove('bump'); void pile.offsetWidth; pile.classList.add('bump')
    const n = $('#pilen'); if (n) n.textContent = String(Number(n.textContent) + 1)
    const plus = document.createElement('div')
    plus.className = 'plus'; plus.textContent = '+1'
    plus.style.left = `${tx - 8}px`; plus.style.top = `${ty - 20}px`
    document.body.appendChild(plus)
    plus.animate([{ transform: 'translateY(0)', opacity: 1 }, { transform: 'translateY(-26px)', opacity: 0 }], { duration: 800, easing: 'ease-out' }).finished.then(() => plus.remove())
  })
}

// ---------- 横から出す紙 ----------
function openDrawer(kind) {
  drawer = kind
  $('#drawer').innerHTML = drawerHtml(kind, last, new Date())
  $('#drawer').classList.add('on')
  $('#veil').classList.add('on')
  $('#drawer').scrollTop = 0
}
function closeDrawer() { drawer = ''; $('#drawer').classList.remove('on'); if (!openId) $('#veil').classList.remove('on') }

// 振り返り：今週の数字、14日の連続記録、日ごとのやったこと
function doneSheet(s, now) {
  const all = s.done ?? []
  const wk = all.filter(d => new Date(d.at) >= weekStart(now))
  const waitMin = wk.filter(d => d.wait).reduce((a, d) => a + (d.min ?? 0), 0)
  const days = new Set(all.map(d => dayStart(new Date(d.at)).getTime()))
  let streak = 0
  for (let i = days.has(dayStart(now).getTime()) ? 0 : 1; days.has(dayStart(now, -i).getTime()); i++) streak++
  const sq = Array.from({ length: 14 }, (_, i) => { const d = dayStart(now, i - 13); return `<i class="${days.has(d.getTime()) ? 'on' : ''} ${i === 13 ? 'today' : ''}" title="${md(d)}"></i>` }).join('')
  const groups = []
  for (const d of all) { const k = dayStart(new Date(d.at)).getTime(); let g = groups.find(x => x.k === k); if (!g) groups.push(g = { k, items: [] }); g.items.push(d) }
  const list = groups.map(g => {
    const d = new Date(g.k)
    const label = g.k === dayStart(now).getTime() ? '今日' : g.k === dayStart(now, -1).getTime() ? '昨日' : `${md(d)}(${WD[d.getDay()]})`
    const m = g.items.reduce((a, x) => a + (x.min ?? 0), 0)
    return `<div class="day"><b>${label}<small>${g.items.length}枚${m ? `・${m}分` : ''}</small></b>${g.items.map(x => `<div class="dl"><i style="--h:${x.hue ?? 35}"></i><div>${esc(x.step)}<small>${esc(x.task)}</small></div><em class="${x.wait ? 'w' : ''}">${x.wait ? '待ち時間で' : x.auto ? 'LMS で確認' : ''}${x.min ? ` ${x.min}分` : ''}</em></div>`).join('')}</div>`
  }).join('')
  return `<button class="x" data-act="close-drawer" aria-label="閉じる">✕</button>
    <h2>できたこと</h2>
    <div class="big"><div><b>${wk.length}枚</b><span>今週終えたステップ</span></div><div><b>${waitMin}分</b><span>AIを待つ間に進めた分</span></div><div><b>${streak}日</b><span>続けて進めた日</span></div></div>
    <div class="streak" style="--h:25">${sq}</div>
    ${list || '<p class="hint" style="margin-top:16px">まだありません。ボードで「始める」を押して、ひとつ終えてみてください。</p>'}
    <p class="rule" style="margin-top:18px">30日分を出しています。</p>`
}

// 見通し：次に出す順・今日の量・間に合うかどうか・7日間の数字・ボードの設定
function outlookSheet(s) {
  const o = s.outlook
  const queue = s.queue.length ? s.queue.map((c, i) => `<li style="--h:${c.hue}" data-open="${esc(c.id)}"><i>${i + 1}</i><div><b>${esc(c.step)}</b><span>${esc(c.task)}・約${c.estimateMin}分${c.doing ? '・やりかけ' : ''}${c.verdict === 'late' ? '・間に合わない見込み' : c.verdict === 'tight' ? '・余裕わずか' : ''}</span></div></li>`).join('') : '<li>今、待ち時間に出せるステップはありません</li>'
  const alerts = s.tasks.filter(t => t.verdict && (t.verdict.status === 'late' || t.verdict.status === 'tight')).map(t => t.verdict.status === 'late'
    ? `<div class="alert late">「${esc(t.title)}」は、このままだと締切までに ${t.verdict.shortMin} 分足りません。</div>`
    : `<div class="alert">「${esc(t.title)}」は余裕がわずかです。終わる見込みは ${esc(t.verdict.finish)}（締切の ${t.verdict.marginH} 時間前）。</div>`).join('')
  const active = s.tasks.filter(t => t.verdict && t.verdict.status !== 'done').length
  const m = s.metrics, bd = s.board
  return `<button class="x" data-act="close-drawer" aria-label="閉じる">✕</button>
    <h2>見通し</h2>
    <h3>次に出す順</h3><ol class="queue">${queue}</ol>
    <details><summary class="rule" style="cursor:pointer">順番の決め方</summary><p class="rule">点数 ＝ 緊急度 × 進む見込み。進む見込みは「ステップの長さ × 待ち時間内に終わる確率」で、短すぎても長すぎても小さくなります。緊急度は余裕時間が小さいほど大きく、直前と違う課題は 15% 割り引きます。待ち時間の分布は${o.samples ? `記録 ${o.samples} 回分と仮の分布を混ぜて` : '仮の分布で'}求めています。</p></details>
    <h3>今日</h3>
    <div class="big"><div><b>${o.today.blockMin + o.today.spillMin}分</b><span>まとまった時間で進める分</span></div><div><b>${o.today.waitMin}分</b><span>待ち時間で進める分</span></div></div>
    ${alerts || (active ? `<div class="alert ok">今ある ${active} 件は、すべて締切に間に合う見込みです。</div>` : '')}
    <div class="capform">まとまった時間　平日 <input type="number" min="0" id="capWd" value="${o.cap.blockWeekday}"> 分　休日 <input type="number" min="0" id="capWe" value="${o.cap.blockWeekend}"> 分 <button data-act="save-capacity">保存</button></div>
    <p class="rule">待ち時間で進められるのは1日 ${o.cap.waitPerDay} 分${o.cap.assumed.wait ? '（仮の値）' : '（実績から）'}。締切の早い課題から順に1日ずつ時間を割り当てて判定しています。</p>
    <h3>この7日間</h3>
    <div class="metrics">${[[`${m.waitMinDone}分`, '待ち時間で進んだ分'], [pct(m.adoption), `始めた割合（${m.started}/${m.shown}）`], [pct(m.completion), '完了した割合'], [m.returnLagSec === null ? '–' : `${Math.round(m.returnLagSec)}秒`, '回答到着から次の送信']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('')}</div>`
}

// 設定：はじめの設定の各段へ直接入れる入口と、ボード・連携・終了をまとめる
function settingsSheet(s) {
  const bd = s.board
  const item = (step, title, now) => `<li data-act="setup-step" data-step="${step}"><div><b>${title}</b><span>${now}</span></div><i>›</i></li>`
  const src = [s.lms.setup ? `LMS${s.lms.connected ? '（連携済み）' : ''}` : '', s.notion.setup ? 'Notion' : ''].filter(Boolean).join('・') || 'まだ登録していません'
  return `<button class="x" data-act="close-drawer" aria-label="閉じる">✕</button>
    <h2>設定</h2>
    <ul class="setlist">
      ${item('sources', '課題の取り込み元', esc(src))}
      ${item('ai', '分解に使う AI', esc(s.ai.name || '自動で選ぶ'))}
      ${item('watch', '待ち時間の見つけ方', 'Claude Code・ブラウザ拡張・ショートカット')}
      ${item('life', 'あなたの時間', `まとまった時間 平日 ${s.outlook.cap.blockWeekday}分・休日 ${s.outlook.cap.blockWeekend}分${s.board?.place ? `・天気は${esc(s.board.place)}` : ''}`)}
    </ul>
    ${bd ? `<h3>ボード</h3>
    <div class="row"><button data-act="try">ボードを試す</button><button data-act="board-theme" class="${bd.theme ? 'on' : ''}">季節と天気で変える：${bd.theme ? 'オン' : 'オフ'}</button></div>
    ${bd.theme ? `<p class="rule">いま：${esc(bd.label || '季節だけ')}${bd.place ? `（${esc(bd.place)}の天気）` : ''}${bd.error ? `　${esc(bd.error)}` : ''}</p>
    <div class="row"><input id="place" style="flex:1" placeholder="天気を見る場所（例：大岡山）" value="${esc(bd.place)}"><button data-act="save-place">保存</button></div>` : ''}` : ''}
    <h3>試行の記録</h3>
    <p class="rule">${s.trial.boardFrom && !s.trial.boardOn ? `いまは記録だけの週です。ボードは ${esc(s.trial.boardFrom.slice(0, 10))} から出ます。` : ''}${!s.trial.canSend ? '記録はこのPCの中にだけあります。' : s.trial.consent === true ? '試行に参加しています。記録を 1 日 1 回、自動で送ります。' : '試行には参加していません。記録は送りません。'}質問の文章・課題名・ステップ名は記録に入りません。${s.trial.code ? `参加者の番号：${esc(s.trial.code)}` : ''}${s.trial.sentAt ? `　前に送った日：${esc(s.trial.sentAt.slice(0, 10))}` : ''}${s.trial.consent === true && s.trial.sendError ? `　前の回は送れませんでした（${esc(s.trial.sendError)}）。次の回に送り直します。` : ''}</p>
    <div class="row">${s.trial.canSend ? `<button data-act="trial-consent">${s.trial.consent === true ? '参加をやめる・確かめる' : '試行に参加する'}</button>` : ''}<button data-act="trial-export">${s.trial.canSend && s.trial.consent === true ? '中身を見る・今すぐ送る' : '記録を書き出す'}</button>${s.trial.survey ? '<button data-act="trial-survey">アンケートに答える</button>' : ''}</div>
    <h3>そのほか</h3>
    <div class="row"><button data-act="setup">はじめの設定を最初から</button><button data-act="redo">分解し直す</button><button data-act="lms-connect">${s.lms.connected ? 'LMS と連携し直す' : 'LMS と連携する'}</button><button data-act="quit">終了する</button></div>`
}

// ---------- ⌘K：探す・操作する ----------
let palSel = 0
const COMMANDS = () => [
  ['try', 'ボードを試す'], ['pause', last?.paused ? '再開する' : '止める'], ['sync', '課題を取り込む'], ['redo', '分解し直す'],
  ['settings', '設定を開く'], ['outlook', '見通しを開く'], ['done-sheet', 'できたことを振り返る'], ['setup', 'はじめの設定（取り込み元・AI・待ち時間）'], ['lms-connect', 'LMS と連携する'], ['quit', '終了する'],
]
function palItems() {
  const q = $('#palq').value.trim().toLowerCase()
  const tasks = (last?.tasks ?? []).filter(t => !q || `${t.title} ${t.course}`.toLowerCase().includes(q)).map(t => ({ kind: 'task', id: t.id, hue: t.hue, label: t.title, sub: `${md(new Date(t.due))}・${t.course}` }))
  const cmds = COMMANDS().filter(([, l]) => !q || l.includes(q)).map(([act, label]) => ({ kind: 'cmd', act, label, sub: '' }))
  return q ? [...tasks, ...cmds] : [...cmds, ...tasks]
}
function palDraw() {
  const its = palItems()
  palSel = Math.max(0, Math.min(palSel, its.length - 1))
  $('#pall').innerHTML = its.map((x, i) => `<li class="${i === palSel ? 'sel' : ''}" data-i="${i}" style="--h:${x.hue ?? 30}"><i class="${x.kind === 'cmd' ? 'cmd' : ''}"></i><span>${esc(x.label)}</span><small>${esc(x.sub)}</small></li>`).join('') || '<li><span class="hint">見つかりません</span></li>'
}
function palOpen() { $('#pal').classList.add('on'); $('#palq').value = ''; palSel = 0; palDraw(); setTimeout(() => $('#palq').focus(), 10) }
function palClose() { $('#pal').classList.remove('on'); $('#palq').blur() }
function palRun(i) {
  const x = palItems()[i]
  if (!x) return
  palClose()
  if (x.kind === 'task') openSheet(x.id, document.querySelector(`.note[data-id="${CSS.escape(x.id)}"]`))
  else act(x.act)
}
$('#palq').addEventListener('input', () => { palSel = 0; palDraw() })
$('#palq').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { palSel++; palDraw(); e.preventDefault() }
  else if (e.key === 'ArrowUp') { palSel--; palDraw(); e.preventDefault() }
  else if (e.key === 'Enter') palRun(palSel)
})
$('#pall').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); if (li) palRun(Number(li.dataset.i)) })

const drawerHtml = (kind, s, now) => kind === 'done' ? doneSheet(s, now) : kind === 'settings' ? settingsSheet(s) : outlookSheet(s)

// ---------- 操作 ----------
function act(name, arg) {
  if (name === 'setup') { closeDrawer(); openSetup() }
  else if (name === 'outlook') openDrawer('outlook')
  else if (name === 'settings') openDrawer('settings')
  else if (name === 'done-sheet') openDrawer('done')
  else aima.act(name, arg)
}
document.addEventListener('click', e => {
  if (e.target.closest('#pal')) return
  const opener = e.target.closest('[data-open]')
  if (opener && !e.target.closest('[data-act]')) { closeDrawer(); return openSheet(opener.dataset.open, document.querySelector(`.note[data-id="${CSS.escape(opener.dataset.open)}"]`) ?? opener.closest('.note')) }
  const n = e.target.closest('.note[data-id]')
  if (n && !e.target.closest('[data-act]')) return openSheet(n.dataset.id, n)
  const od = e.target.closest('.note[data-overdue]')
  if (od) return aima.act('open-task', { task: od.dataset.overdue })
  const li = e.target.closest('#sheet li.step')
  if (li && !e.target.closest('[data-act]')) {
    if (li.classList.contains('done')) aima.act('toggle', { task: openId, step: li.dataset.step })
    else finishStep(li, openId, li.dataset.step)
    return
  }
  if (e.target.id === 'veil') { if (openId) closeSheet(); if (drawer) closeDrawer(); return }
  const b = e.target.closest('[data-act]')
  if (!b) return
  const a = b.dataset.act, task = b.dataset.task
  if (a === 'close') closeSheet()
  else if (a === 'close-drawer') closeDrawer()
  else if (a === 'palette') palOpen()
  else if (a === 'outlook' || a === 'done-sheet' || a === 'setup' || a === 'settings') act(a)
  else if (a === 'setup-step') { closeDrawer(); openSetup(b.dataset.step) }
  else if (a === 'setup-ai') openSetup('ai')
  else if (a === 'save-capacity') { const wd = Number($('#capWd').value), we = Number($('#capWe').value); if (wd >= 0 && we >= 0) { document.activeElement.blur(); aima.act('capacity', { weekday: wd, weekend: we }) } }
  else if (a === 'save-input') { const input = b.parentElement.querySelector('input'); const value = Number(input.value); if (value > 0) { input.blur(); aima.act('input', { task: input.dataset.task, key: input.dataset.key, value }) } else input.focus() }
  else if (a === 'add-note') {
    const c = b.closest('.card')
    if (c.querySelector('.noteform')) return
    b.parentElement.insertAdjacentHTML('afterend', `<div class="row noteform"><input style="flex:1" placeholder="例：図は手書きでよい"><button data-act="save-note" data-task="${esc(task)}">保存</button></div>`)
    c.querySelector('.noteform input').focus()
  } else if (a === 'save-note') { const input = b.parentElement.querySelector('input'); const text = input.value.trim(); if (text) { input.blur(); aima.act('note', { task, text }) } }
  else if (a === 'view') { e.stopPropagation(); aima.act('view', { task, material: b.dataset.material, pages: b.dataset.pages || '' }) }
  else if (a === 'fold') { openDone.has(task) ? openDone.delete(task) : openDone.add(task); render(last) }
  else if (a === 'save-place') { const v = $('#place').value.trim(); if (v) { document.activeElement.blur(); aima.act('board-place', { name: v }) } }
  else aima.act(a, task ? { task } : undefined)
})
// スペース：カーソルの下の付箋をめくる。⌘K / ／：探す。Esc：いちばん上の紙を閉じる
let hoverNote = null
document.addEventListener('mouseover', e => { hoverNote = e.target.closest?.('.note[data-id]') ?? null })
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#pal').classList.contains('on') ? palClose() : palOpen(); return }
  if (e.key === 'Escape') { if ($('#pal').classList.contains('on')) palClose(); else if (openId) closeSheet(); else if (drawer) closeDrawer(); return }
  if (document.activeElement?.tagName === 'INPUT') return
  if (e.key === '/') { e.preventDefault(); palOpen() }
  else if (e.key === ' ' && hoverNote && !openId) { e.preventDefault(); openSheet(hoverNote.dataset.id, hoverNote) }
})

// ---------- 窓の外の景色（ボードと同じもの） ----------
// 夜は景色が暗くなるので、ガラスも暗くする
const scene = window.Scene($('#scene'), { fps: 12 })
// 使っている間は1秒に12回、ほかのアプリを使っている間は2回、窓が隠れている間は描かない
const pace = () => scene.setFps(document.visibilityState === 'hidden' ? 0 : document.hasFocus() ? 12 : 2)
addEventListener('focus', pace); addEventListener('blur', pace); document.addEventListener('visibilitychange', pace); pace()
const fx = { set(th) { scene.set(th); document.body.classList.toggle('dark', scene.phase() === 'night') } }

// 時刻の表示（残り何時間・今日の列）は、1分ごとに描き直す
setInterval(() => { if (last && !document.activeElement?.closest?.('input')) render(last) }, 60000)
aima.onState(render)
aima.state().then(render)
