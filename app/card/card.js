// 上から紐でぶら下がってくるボード。動きはすべて、ばねと振り子の式で決める（1/240 秒刻みで解く）。
//
//   落下      y'' = ω²(目標 − y) − 2ζω y'      少し弾んで止まる
//   振り子    θ'' = −ω²(θ − 目標) − 2ζω θ'      紐ごと、上の釘を中心に振れる
//   板の傾き  φ'' = −ω²(φ − 目標) − 2ζω φ'      板そのものの回転。紐に対しては少しだけ
//   紐の伸び  s'' = −ω²(s − 目標) − 2ζω s'
//   板の伸び  e'' = −ω²(e − 目標) − 2ζω e'      引いた向きに、板が縦横に少し伸びる（最大4%。斜めには歪ませない）
//
// 出るときは、いつも紐でぶら下がって出る。
// 掴んで引くと、紐が伸びて板が手より遅れてついてくる。掴んだ場所で傾き方と伸び方が変わる。
//   ・横に引く：振り子が傾く。下の方を掴むほど、同じ距離でも傾きは小さい
//   ・下に引く：紐が伸びる。中央から外れた所を掴むと、そちら側が下がる
//   ・板は、紐の付いた上辺と、引く向きと反対側の端を残して伸びる。掴んだ所が端に近いほど大きく伸びる
// もう少し引くと紐がちぎれ、板が手に追いつく。運んでいる間は、手の速さに応じて少しだけ傾く。
// 離した所にテープで留まる。次からは、その場所に紐でぶら下がって出る。
const $ = s => document.querySelector(s)
const rig = $('#rig')
const board = $('#board')
const over = $('#over')
const HIDE_Y = -520
const PIN_Y = 58            // 板の上辺（紐の留め具・テープの位置）。ウインドウの上からの距離
const PIN_IN = 49           // 板の左右の端から、紐の留め具までの距離
const TEAR_PX = 90          // 掴んだ所からこれだけ引くと、紐がちぎれる
const FOLLOW = 0.35         // 引いた距離のうち、ちぎれる前の板がついてくる割合
const DROP = { w: 11, z: 0.45 }
const SWING = { w: 4.6, z: 0.32 }    // 振り子。1回振れ戻って、3秒ほどで止まる
const TILT = { w: 9, z: 0.6 }        // 板の傾き。ほとんど振れ返さない
const TILT_FREE = { w: 10, z: 0.7 }  // 運んでいる間の傾き
const STRETCH = { w: 16, z: 0.6 }    // 紐の伸び
const ELASTIC = { w: 14, z: 0.65 }   // 板の伸び。離すと、振れ返さずに戻る
const clamp = (v, a) => Math.max(-a, Math.min(a, v))
const P = { y: HIDE_Y, vy: 0, targetY: HIDE_Y, th: 0, vth: 0, thT: 0, phi: 0, vphi: 0, phiT: 0, s: 0, vs: 0, sT: 0, ex: 0, vex: 0, exT: 0, ey: 0, vey: 0, eyT: 0 }
// mode：hang（紐でぶら下がる）、pull（掴んで引っ張っている）、free（ちぎれて運んでいる）、pinned（テープで留めてある）
let mode = 'hang'
let origin = null           // 板の回転の中心（板の左上からの座標）。null なら上辺の中央
let grab = null             // 掴んだ点（板の左上からの座標）
let state = null
let offerUntil = 0
let offerMs = 0
let hovering = false
let drag = null
let catchUp = null          // ちぎれたあと、板が手に追いつくまでに残っている距離 { x, y, fx, fy, pin }

const geo = () => ({ W: innerWidth, BX: board.offsetLeft, BW: board.offsetWidth, BH: board.offsetHeight })
const topMid = () => ({ x: geo().BW / 2, y: 0 })
const spring = (x, v, target, k, h) => v + (-k.w * k.w * (x - target) - 2 * k.z * k.w * v) * h

function step(dt) {
  const tilt = mode === 'free' ? TILT_FREE : TILT
  for (let rem = dt; rem > 1e-6; rem -= 1 / 240) {
    const h = Math.min(rem, 1 / 240)
    P.vy = spring(P.y, P.vy, P.targetY, DROP, h); P.y += P.vy * h
    P.vth = spring(P.th, P.vth, P.thT, SWING, h); P.th += P.vth * h
    P.vphi = spring(P.phi, P.vphi, P.phiT, tilt, h); P.phi += P.vphi * h
    P.vs = spring(P.s, P.vs, P.sT, STRETCH, h); P.s += P.vs * h
    P.vex = spring(P.ex, P.vex, P.exT, ELASTIC, h); P.ex += P.vex * h
    P.vey = spring(P.ey, P.vey, P.eyT, ELASTIC, h); P.ey += P.vey * h
  }
}

// ---------- 姿勢の計算 ----------
const rot = (p, a) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) })
// 板の伸び：縦は上辺（紐の付いた辺）を残して、横は引く向きと反対側の端を残して伸ばす。
// 回転の中心 o からの座標で、p → M·p + (e, f) の形にして返す（CSS の matrix と同じ）
function elastic() {
  const g = geo(), o = origin ?? topMid()
  const a = 1 + Math.abs(P.ex), d = 1 + Math.max(0, P.ey)
  const fixX = g.BW / 2 * (1 - Math.tanh(P.ex / 0.004))   // 右へ伸びるときは左端、左へ伸びるときは右端
  const rx = fixX - o.x, ry = 0 - o.y
  return { a, d, e: rx - a * rx, f: ry - d * ry }
}
// 板の上の点 p（板の左上からの座標）が、ウインドウのどこに来るか
function pose(p) {
  const g = geo(), o = origin ?? topMid(), m = elastic()
  const r = rot({ x: m.a * (p.x - o.x) + m.e, y: m.d * (p.y - o.y) + m.f }, P.phi)
  const q = { x: g.BX + o.x + r.x, y: PIN_Y + o.y + P.s + r.y }
  const ax = g.W / 2
  const q2 = rot({ x: q.x - ax, y: q.y }, P.th)
  return { x: ax + q2.x, y: P.y + q2.y }
}
// その逆：ウインドウの点が、板の上のどこか
function unpose(w) {
  const g = geo(), o = origin ?? topMid(), m = elastic()
  const ax = g.W / 2
  const q2 = rot({ x: w.x - ax, y: w.y - P.y }, -P.th)
  const r = rot({ x: ax + q2.x - g.BX - o.x, y: q2.y - PIN_Y - o.y - P.s }, -P.phi)
  return { x: o.x + (r.x - m.e) / m.a, y: o.y + (r.y - m.f) / m.d }
}
// 回転の中心を付け替える。見た目が動かないよう、振り子の角度を板の傾きに移し、ずれた分だけウインドウを動かす
function reorigin(p) {
  const before = pose(p)
  P.phi += P.th; P.vphi += P.vth; P.th = 0; P.vth = 0; P.thT = 0
  P.s = 0; P.vs = 0; P.sT = 0
  origin = p
  const after = pose(p)
  const mx = Math.round(before.x - after.x), my = Math.round(before.y - after.y)
  if (mx || my) card.moveBy(mx, my)
  return { mx, my }
}

// ---------- 描く ----------
function draw() {
  const g = geo(), o = origin ?? topMid()
  rig.style.transformOrigin = `${g.W / 2}px 0`
  rig.style.transform = `translateY(${P.y.toFixed(2)}px) rotate(${P.th.toFixed(4)}rad)`
  const m = elastic()
  const t = `translate(0px, ${P.s.toFixed(2)}px) rotate(${P.phi.toFixed(4)}rad) matrix(${m.a.toFixed(4)}, 0, 0, ${m.d.toFixed(4)}, ${m.e.toFixed(2)}, ${m.f.toFixed(2)})`
  for (const el of [board, over]) { el.style.transformOrigin = `${o.x.toFixed(1)}px ${o.y.toFixed(1)}px`; el.style.transform = t }
  over.style.height = `${g.BH}px`
  if (mode === 'hang' || mode === 'pull') {
    // 紐の先は、板の留め具。振り子の回転は rig が受け持つので、ここでは振り子を回す前の位置
    const th = P.th; P.th = 0
    const yy = P.y; P.y = 0
    for (const [id, x] of [['sl', PIN_IN], ['sr', g.BW - PIN_IN]]) {
      const q = pose({ x, y: 0 })
      const el = $(`#${id}`)
      el.setAttribute('x2', q.x.toFixed(2)); el.setAttribute('y2', q.y.toFixed(2))
    }
    P.th = th; P.y = yy
  }
  snap.draw()
}

// ---------- 掴む・引っ張る・ちぎれる・運ぶ ----------
rig.addEventListener('pointerdown', e => {
  if (e.button !== 0 || e.target.closest('button') || !e.target.closest('#board,#tape') || !state) return
  try { rig.setPointerCapture(e.pointerId) } catch {}
  const g = geo()
  grab = unpose({ x: e.clientX, y: e.clientY })
  grab.x = Math.max(0, Math.min(g.BW, grab.x)); grab.y = Math.max(0, Math.min(g.BH, grab.y))
  drag = { id: e.pointerId, x: e.screenX, y: e.screenY, cx: e.clientX, cy: e.clientY, lx: e.screenX, ly: e.screenY, t: performance.now(), vx: 0, vy: 0, moved: false }
  card.hover(true)
  if (mode === 'pinned' || mode === 'free') { mode = 'free'; catchUp = null; reorigin(grab); freeTargets() }
  else mode = 'pull'
  document.body.classList.add('grabbing')
})

// 運んでいる間：手の速さに応じて、掴んだ点を中心に少しだけ傾く（板の重心が遅れてついてくる向き）。
// 中央を掴むとほとんど傾かず、上を掴んで横に振ると下が、角を掴んで縦に振ると反対の角が遅れる
function freeTargets() {
  const g = geo()
  const below = (g.BH / 2 - grab.y) / (g.BH / 2)       // 重心が掴んだ点より下にあるほど 1
  const side = (grab.x - g.BW / 2) / (g.BW / 2)        // 掴んだ点が右にあるほど 1
  const vx = drag?.vx ?? 0, vy = drag?.vy ?? 0
  P.phiT = clamp((vx * below + vy * side) * 0.00008, 0.06)
  P.exT = 0; P.eyT = 0
}

rig.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return       // 掴んだポインタの動きだけを見る
  const dx = e.screenX - drag.x, dy = e.screenY - drag.y
  if (Math.hypot(dx, dy) > 4) drag.moved = true
  const now = performance.now(), dt = Math.max(1, now - drag.t) / 1000
  const mx = e.screenX - drag.lx, my = e.screenY - drag.ly
  drag.vx = drag.vx * 0.6 + (mx / dt) * 0.4; drag.vy = drag.vy * 0.6 + (my / dt) * 0.4
  drag.lx = e.screenX; drag.ly = e.screenY; drag.t = now
  if (mode === 'pull') {
    const g = geo()
    const gx = (grab.x - g.BW / 2) / (g.BW / 2)        // −1（左端）〜 1（右端）
    const gy = grab.y / g.BH                             //  0（上辺）〜 1（下辺）
    // 横に引く：振り子が傾き、掴んだ点が手の FOLLOW 倍だけついてくる。右へ引くと板の下が右へ（CSS の回転では負の向き）
    P.thT = clamp(-Math.atan(dx * FOLLOW / (PIN_Y + grab.y)), 0.22)
    // 下に引く：紐が伸びる。だんだん固くなる。上へ押しても紐がたるむだけ
    P.sT = 36 * (1 - Math.exp(-Math.max(0, dy) / 90))
    // 中央から外れた所を下に引くと、そちら側が下がる。上か下の方を横に引くと、板が少しねじれる
    P.phiT = clamp(gx * P.sT * 0.0045 - dx * (gy - 0.5) * 0.0008, 0.12)
    // 板の伸び：掴んだ所が、残る端から遠いほど大きく伸びる
    const far = dx > 0 ? grab.x / g.BW : 1 - grab.x / g.BW
    P.exT = 0.04 * Math.tanh(dx / 100) * far
    P.eyT = 0.04 * Math.tanh(Math.max(0, dy) / 100) * gy
    if (Math.hypot(dx, dy) > TEAR_PX) tear(dx, dy)
  } else if (mode === 'free') {
    if (mx || my) card.moveBy(mx, my)
    freeTargets()
  }
})

const release = e => {
  if (!drag || (e && e.pointerId !== drag.id)) return
  const moved = drag.moved
  drag = null
  document.body.classList.remove('grabbing')
  P.exT = 0; P.eyT = 0
  if (mode === 'pull') { mode = 'hang'; P.thT = 0; P.sT = 0; P.phiT = 0 }   // ちぎれる前に離したら、紐が縮んで戻る
  else if (mode === 'free') {
    // 留める：回転の中心をテープ（上辺の中央）に戻し、まっすぐに戻っていく
    mode = 'pinned'
    reorigin(topMid())
    P.phiT = 0
    if (catchUp) catchUp.pin = moved          // 手に追いつき終わってから場所を覚える
    else if (moved) card.pinned()
  }
  grab = null
  if (!hovering) card.hover(false)
}
rig.addEventListener('pointerup', release)
rig.addEventListener('pointercancel', release)

function tear(dx, dy) {
  const g = geo()
  // 切れたときの、紐の途中の位置（ウインドウの座標）を覚えておく。上の半分は釘へ縮んで消える
  const mid = [PIN_IN, g.BW - PIN_IN].map(x => { const q = pose({ x, y: 0 }); return { x: g.W / 2 + (q.x - g.W / 2) * 0.55, y: P.y + (q.y - P.y) * 0.55 } })
  // 板は手より遅れていたので、ちぎれたら手に追いつく。手の位置は、掴んだときの位置に引いた分を足したもの
  const at = pose(grab)
  mode = 'free'
  const { mx, my } = reorigin(grab)
  snap.start(mid.map(p => ({ x: p.x - mx, y: p.y - my })), { x: g.W / 2 - mx, y: P.y - my })
  catchUp = { x: drag.cx + dx - at.x, y: drag.cy + dy - at.y, fx: 0, fy: 0, pin: false }
  P.vphi += -Math.sign(P.phi || 1) * 0.15     // ちぎれた反動
  freeTargets()
  document.body.classList.add('torn')
  over.classList.remove('stubs'); void over.offsetWidth; over.classList.add('stubs')
}

// ちぎれたあと、板が手に追いつく。残りの距離が、毎秒ほぼ 1/e^18 に縮む
function follow(dt) {
  if (!catchUp) return
  const k = 1 - Math.exp(-18 * dt)
  catchUp.fx += catchUp.x * k; catchUp.fy += catchUp.y * k
  catchUp.x -= catchUp.x * k; catchUp.y -= catchUp.y * k
  const mx = Math.round(catchUp.fx), my = Math.round(catchUp.fy)
  if (mx || my) { card.moveBy(mx, my); catchUp.fx -= mx; catchUp.fy -= my }
  if (Math.hypot(catchUp.x, catchUp.y) < 0.5) {
    const mx2 = Math.round(catchUp.x + catchUp.fx), my2 = Math.round(catchUp.y + catchUp.fy)
    if (mx2 || my2) card.moveBy(mx2, my2)
    const pin = catchUp.pin
    catchUp = null
    if (pin) card.pinned()
  }
}

// ちぎれた紐の上の半分（ウインドウに対して固定。ウインドウを動かした分は差し引いてある）
const snap = {
  at: -1, mids: [], anchor: null,
  start(mids, anchor) { this.at = performance.now(); this.mids = mids; this.anchor = anchor },
  draw() {
    const svg = $('#snapped')
    if (this.at < 0) { svg.style.display = 'none'; return }
    const t = Math.min(1, (performance.now() - this.at) / 260)
    svg.style.display = ''
    const ease = 1 - Math.pow(1 - t, 3)
    const a = this.anchor
    ;['ul', 'ur'].forEach((id, i) => {
      const m = this.mids[i], el = $(`#${id}`)
      el.setAttribute('x1', a.x.toFixed(1)); el.setAttribute('y1', a.y.toFixed(1))
      el.setAttribute('x2', (m.x + (a.x - m.x) * ease).toFixed(1))
      el.setAttribute('y2', (m.y + (a.y - m.y) * ease - 6 * Math.sin(ease * Math.PI)).toFixed(1))
      el.style.opacity = String(1 - t)
    })
    if (t >= 1) this.at = -1
  },
}

$('#tape').addEventListener('dblclick', () => card.reattach())

// ---------- 毎コマ ----------
// ウインドウを出した直後は描画が間引かれることがある。描画が安定してから（遅くとも0.5秒後に）動かし始める。
// 動き出したあとは、コマが落ちても実時間どおりに進める（積分は 1/240 秒刻みなので、間隔が空いても崩れない）。
let pendingDrop = null
let smooth = 0
let prev = performance.now()
function frame(now) {
  const dt = Math.min(1, (now - prev) / 1000)
  prev = now
  if (pendingDrop) {
    smooth = dt < 0.04 ? smooth + 1 : 0
    if (smooth >= 3 || now - pendingDrop.at > 500) {
      P.y = pendingDrop.from; P.vy = 0
      P.th = pendingDrop.th; P.vth = pendingDrop.kick
      P.targetY = 0
      pendingDrop = null
    }
  } else step(dt)
  follow(dt)
  // 手を止めると、運んでいる間の傾きは消えていく
  if (mode === 'free' && drag && performance.now() - drag.t > 60) { drag.vx *= Math.pow(0.001, dt); drag.vy *= Math.pow(0.001, dt); freeTargets() }
  draw()
  if (state?.mode === 'doing') $('#timer').textContent = clock((Date.now() - state.startedAt) / 1000)
  // 提案中は、残り時間を下の細い線で示す。カーソルが乗っている間は止める
  if ((state?.mode === 'offer' || state?.mode === 'ask') && offerMs) {
    if (hovering || drag) offerUntil += dt * 1000
    const left = Math.max(0, offerUntil - Date.now())
    $('#bar').style.transform = `scaleX(${left / offerMs})`
    if (!left) { state = null; card.act('timeout') }
  } else $('#bar').style.transform = 'scaleX(0)'
  fx.tick(dt)
  requestAnimationFrame(frame)
}

// ---------- 表示 ----------
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

function render(s) {
  state = s
  document.body.classList.toggle('arrived', !!s.arrived)
  $('#course').textContent = s.course
  $('#why').textContent = s.reason
  document.documentElement.style.setProperty('--h', s.hue ?? 25)   // 板・テープ・曇りガラスの色合いに使う
  $('#task').textContent = s.task ?? ''
  $('#stepno').textContent = s.stepTotal ? `ステップ ${s.stepNo} / ${s.stepTotal}` : ''
  document.querySelector('#prog i').style.width = s.stepTotal ? `${(s.stepDone / s.stepTotal) * 100}%` : '0'
  $('#title').textContent = s.title
  const est = s.estimateMin ? `約 <b>${s.estimateMin} 分</b>` : ''
  $('#btns').classList.toggle('pick', s.mode === 'ask')
  document.body.classList.toggle('asking', s.mode === 'ask')
  if (s.mode === 'ask') {
    // 待ち時間の過ごし方の質問。押さなければ、線が尽きたところで消える
    $('#meta').innerHTML = '評価のための質問です。押すだけで終わります'
    $('#btns').innerHTML = s.choices.map(([k, l]) => `<button data-act="ans:${esc(k)}">${esc(l)}</button>`).join('') + '<button class="x" data-act="dismiss" aria-label="答えない">✕</button>'
    offerMs = s.offerMs
    offerUntil = Date.now() + s.offerMs
  } else if (s.mode === 'offer') {
    $('#meta').innerHTML = [est, s.doneWhen ? `区切り：${esc(s.doneWhen)}` : ''].filter(Boolean).join('　')
    $('#btns').innerHTML = `<button class="go" data-act="start">${s.chat ? '始める＋AI' : '始める'}</button>${s.hasOther ? '<button data-act="other">別の</button>' : ''}<button class="x" data-act="dismiss" aria-label="閉じる">✕</button>`
    offerMs = s.offerMs
    offerUntil = Date.now() + s.offerMs
  } else {
    $('#meta').innerHTML = `進行中 <b id="timer">0:00</b>${s.estimateMin ? ` / 約 ${s.estimateMin} 分` : ''}${s.doneWhen ? `<br>区切り：${esc(s.doneWhen)}` : ''}`
    $('#btns').innerHTML = `<button class="go" data-act="done">完了</button><button data-act="open">資料を開く</button><button class="x" data-act="pause" aria-label="中断">中断</button>`
  }
  applyTheme(s.theme)
}

// 季節と天気：板のうしろの景色と、板の明るさ（夜は暗いガラス）
function applyTheme(th) {
  const b = document.body
  b.className = b.className.split(' ').filter(c => !/^(s|w)-|^night$/.test(c)).join(' ')
  if (th) {
    b.classList.add(`s-${th.season}`)
    if (th.weather) b.classList.add(`w-${th.weather}`)
    if (th.night) b.classList.add('night')
  }
  $('#wx').textContent = th?.label ?? ''
  fx.set(th)
}

const settle = () => Object.assign(P, { vy: 0, th: 0, vth: 0, thT: 0, phi: 0, vphi: 0, phiT: 0, s: 0, vs: 0, sT: 0, ex: 0, vex: 0, exT: 0, ey: 0, vey: 0, eyT: 0 })
// 出す：いつも紐でぶら下がって、上から降りてくる。置いた場所があれば、そこ（ウインドウの位置は main が決める）
card.onShow(s => {
  clearTimeout(sceneOff); scene.setFps(20)
  render(s)
  if (drag) return                     // 運んでいる最中は、中身だけ替える
  const fresh = P.targetY !== 0 || s.redrop
  if (fresh && !pendingDrop) {
    mode = 'hang'; origin = null; grab = null; catchUp = null
    document.body.classList.remove('torn', 'leaving'); over.classList.remove('stubs')
    settle()
    P.y = HIDE_Y
    pendingDrop = { at: performance.now(), from: HIDE_Y, th: 0.02, kick: 0.22 }
    smooth = 0
  } else if (!pendingDrop) { if (mode === 'hang') P.vth += 0.18; else P.vphi += 0.15 } // 出ているときに内容が変わったら、軽く揺らす
})
// 回答到着：もう一度揺らして知らせる
card.onNudge(s => { render(s); if (mode === 'hang') P.vth += 0.3; else P.vphi += 0.2 })
// しまう：紐なら上へ引き上げる。留めてあれば、下へ落ちて消える
card.onHide(() => {
  clearTimeout(sceneOff); sceneOff = setTimeout(() => scene.setFps(0), 1500)   // しまう動きが終わったら止める
  state = null; pendingDrop = null; drag = null; grab = null
  P.exT = 0; P.eyT = 0; P.sT = 0
  if (mode === 'pinned' || mode === 'free') { mode = 'pinned'; P.targetY = 120; P.vphi += 0.3; document.body.classList.add('leaving') }
  else { mode = 'hang'; P.targetY = HIDE_Y; P.vth += 0.15 }
})

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]')
  if (b) card.act(b.dataset.act)
})
for (const el of [board, $('#tape')]) {
  el.addEventListener('pointerenter', () => { hovering = true; card.hover(true) })
  el.addEventListener('pointerleave', () => { hovering = false; if (!drag) card.hover(false) })
}

// ---------- 板の中の景色 ----------
// 操作ウインドウの背景と同じ、窓の外の景色（shared/scene.js）。板は曇りガラスなので、うしろにぼんやり見える。
// 夜は景色が暗くなるので、板も暗いガラスにして文字を明るくする
// ボードが出ている間だけ描く（ボードの窓は隠れても止まらない設定なので、自分で止める）
let sceneOff = null
const scene = window.Scene($('#fx'), { small: true, fps: 0 })
const fx = {
  set(th) { scene.set(th); document.body.classList.toggle('dark', scene.phase() === 'night') },
  tick() {},
}

// 自己テスト用に、今の状態だけ読めるようにする
window.__board = () => ({ mode, torn: document.body.classList.contains('torn'), cls: document.body.className, wx: $('#wx').textContent, phi: P.phi, th: P.th, s: P.s, ex: P.ex, ey: P.ey, grab })
requestAnimationFrame(frame)
