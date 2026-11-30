// 窓の外の景色。操作ウインドウの背景と、ボードの板の中で同じものを描く。
//   空：時刻（明け方・昼・夕方・夜）と天気で色が変わる。太陽・月・星
//   雲：天気で数が変わり、ゆっくり流れる
//   遠くの山と木：季節で色が変わる（春は桜、夏は緑、秋は紅葉、冬は雪）
//   降るもの：雨・雪・花びら・葉。雨の日は、ガラスに水滴が付いて流れる
// 動きはゆっくりにして、手前のタスクの邪魔にならないようにする。描く回数は使う側が決める（setFps。0 で止める）。
// 曇りガラスを重ねた画面では、描くたびに GPU がガラスをぼかし直すので、回数を抑えるほど軽くなる。
;(function () {
  const lerp = (a, b, t) => a + (b - a) * t
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  const mix = (a, b, t) => { const x = hex(a), y = hex(b); return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i], t))).join(',')})` }
  const mixRgb = (a, b, t) => { const x = hex(a), y = hex(b); return x.map((v, i) => Math.round(lerp(v, y[i], t))) }
  const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`
  // 種から決まる乱数（同じ大きさなら同じ山並み）
  const rng = seed => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }

  // 時刻ごとの空の色（上・下）
  const SKY = {
    dawn: ['#6f80c8', '#f7cba8'], day: ['#4f9fe6', '#cfe8f8'], dusk: ['#4a5aa6', '#f4a679'], night: ['#0b1532', '#2a3966'],
  }
  // 天気で空をくすませる先の色
  const WX = { cloudy: [['#8e9cad', '#d6dde5'], 0.55], rain: [['#56657a', '#9aa7b6'], 0.7], thunder: [['#3d4658', '#7d889a'], 0.75], snow: [['#a9b7c9', '#eef2f7'], 0.6], fog: [['#bcc4ce', '#e3e7ec'], 0.75] }
  // 季節ごとの山と木の色（遠く・近く・葉の色たち）
  const LAND = {
    spring: { far: '#a9c3a0', near: '#7fa274', leaves: ['#f6bfd0', '#f0a3bd', '#fbd7e2', '#e889a9'] },
    summer: { far: '#7fae8a', near: '#4f8a5c', leaves: ['#3f8f55', '#2f7a46', '#58a663', '#357f4c'] },
    autumn: { far: '#c4a27a', near: '#a5794a', leaves: ['#e4793a', '#d4552f', '#eba53c', '#c9472b', '#f0c050'] },
    winter: { far: '#c9d3df', near: '#a7b4c4', leaves: ['#eef3f8', '#dfe7f0', '#ffffff'] },
  }

  function phaseOf(now, night) {
    const h = now.getHours() + now.getMinutes() / 60
    if (night === true && (h >= 17 || h < 6)) return 'night'
    if (h < 5 || h >= 19) return 'night'
    if (h < 7) return 'dawn'
    if (h >= 16) return 'dusk'
    return 'day'
  }

  function Scene(canvas, opts = {}) {
    const ctx = canvas.getContext('2d')
    const small = !!opts.small
    let th = { season: 'autumn', weather: null, night: false }
    let W = 0, H = 0, dpr = 1, land = null, landKey = ''
    let clouds = [], parts = [], drops = [], stars = []
    let flash = 0, nextFlash = 0, prev = performance.now(), acc = 0, running = true, fps = opts.fps ?? 12

    function resize() {
      // 回転や変形の影響を受けない、もとの大きさで測る（ボードは揺れて傾くので）
      const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight)
      dpr = Math.min(2, window.devicePixelRatio || 1)
      if (w === W && h === H && canvas.width === Math.round(w * dpr)) return false
      W = w; H = h
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
      landKey = ''
      return true
    }
    const R = rng(7)
    const rnd = (a, b) => a + Math.random() * (b - a)
    function populate() {
      const w = th.weather
      const nC = w === 'clear' || !w ? 3 : w === 'fog' ? 2 : 7
      const unit = small ? 0.45 : 1
      clouds = Array.from({ length: Math.max(1, Math.round(nC * (small ? 0.6 : 1))) }, () => ({ x: rnd(-0.2, 1.1), y: rnd(0.06, 0.42), s: rnd(50, 110) * unit, v: rnd(0.004, 0.012), a: rnd(0.55, 0.9) }))
      const k = kind()
      parts = k ? Array.from({ length: Math.round(({ rain: 70, thunder: 80, snow: 46, petal: 16, leaf: 12 })[k] * (small ? 0.4 : 1)) }, () => spawn(k, true)) : []
      drops = w === 'rain' || w === 'thunder' ? Array.from({ length: small ? 8 : 26 }, () => drop(true)) : []
      stars = Array.from({ length: small ? 18 : 70 }, () => ({ x: Math.random(), y: Math.random() * 0.55, r: rnd(0.4, 1.3), p: rnd(0, 6.28) }))
    }
    const kind = () => { const w = th.weather; return w === 'rain' || w === 'thunder' ? 'rain' : w === 'snow' ? 'snow' : th.season === 'spring' ? 'petal' : th.season === 'autumn' ? 'leaf' : th.season === 'winter' && w !== 'clear' ? 'snow' : null }
    function spawn(k, any) {
      const p = { x: rnd(-0.05, 1.05), y: any ? rnd(0, 1) : rnd(-0.1, -0.02), r: rnd(0, 6.28), vr: rnd(-1.2, 1.2), ph: rnd(0, 6.28), z: rnd(0.5, 1) }
      if (k === 'rain') Object.assign(p, { vx: -0.05, vy: rnd(0.9, 1.3) })
      else if (k === 'snow') Object.assign(p, { vx: rnd(-0.01, 0.01), vy: rnd(0.04, 0.08), s: rnd(1, 2.6) })
      else Object.assign(p, { vx: rnd(0.01, 0.04), vy: rnd(0.04, 0.07), s: rnd(3, 5.5), hue: rnd(10, 42) })
      return p
    }
    const drop = any => ({ x: Math.random(), y: any ? Math.random() : -0.05, r: rnd(1.5, 4) * (small ? 0.7 : 1), v: Math.random() < 0.35 ? rnd(0.01, 0.05) : 0 })

    // 山並みと木は、大きさ・季節・時刻が変わったときだけ描き直して取っておく
    function drawLand(phase) {
      const key = `${W}x${H}|${th.season}|${phase}|${th.weather}`
      if (key === landKey) return
      landKey = key
      land = document.createElement('canvas')
      land.width = canvas.width; land.height = canvas.height
      const g = land.getContext('2d')
      g.scale(dpr, dpr)
      const L = LAND[th.season] ?? LAND.autumn
      const r = rng(11)
      const ridge = (base, amp, seed) => { const ph = [r() * 6, r() * 6, r() * 6]; return x => H * base - amp * H * (0.5 * Math.sin(x / W * 3.1 + ph[0] + seed) + 0.3 * Math.sin(x / W * 7.3 + ph[1]) + 0.2 * Math.sin(x / W * 13 + ph[2])) }
      const hill = (fn, color) => { g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 6) g.lineTo(x, fn(x)); g.lineTo(W, H); g.closePath(); g.fillStyle = color; g.fill() }
      const far = ridge(small ? 0.74 : 0.8, small ? 0.08 : 0.07, 1), near = ridge(small ? 0.86 : 0.9, small ? 0.06 : 0.05, 2)
      hill(far, L.far)
      if (th.season === 'winter') { g.save(); g.globalAlpha = 0.85; hill(x => far(x) + 0, '#ffffff'); g.restore(); hill(x => far(x) + H * 0.025, L.far) }
      hill(near, L.near)
      // 木：近い山の稜線に沿って、丸い葉の塊を並べる
      const step = small ? 16 : 22
      for (let x = -10; x < W + 10; x += step * (0.6 + r() * 0.8)) {
        const y = near(x), s = (small ? 7 : 11) * (0.7 + r() * 0.7)
        g.fillStyle = 'rgba(70,50,35,.55)'; g.fillRect(x - 1, y - s * 0.4, 2, s * 0.9)
        if (th.season === 'winter' && r() < 0.6) { g.strokeStyle = 'rgba(90,80,75,.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y - s * 0.3); g.lineTo(x - s * 0.5, y - s * 1.2); g.moveTo(x, y - s * 0.5); g.lineTo(x + s * 0.5, y - s * 1.3); g.stroke(); continue }
        for (let k = 0; k < 4; k++) { g.fillStyle = L.leaves[Math.floor(r() * L.leaves.length)]; g.beginPath(); g.arc(x + (r() - 0.5) * s, y - s * 0.8 - r() * s * 0.6, s * (0.45 + r() * 0.3), 0, 6.29); g.fill() }
      }
      // 時刻の色をかぶせる：夜は暗く、夕方は橙に、明け方は青紫に
      const tint = { night: 'rgba(10,16,42,.62)', dusk: 'rgba(120,60,60,.22)', dawn: 'rgba(90,90,160,.18)', day: 'rgba(0,0,0,0)' }[phase]
      // 描いた山と木の上にだけ色を重ねる（空には重ねない）
      g.globalCompositeOperation = 'source-atop'
      g.fillStyle = tint; g.fillRect(0, 0, W, H)
      if (th.weather === 'fog' || th.weather === 'rain' || th.weather === 'snow') { g.fillStyle = th.weather === 'rain' ? 'rgba(120,135,155,.35)' : 'rgba(235,240,245,.4)'; g.fillRect(0, 0, W, H) }
      g.globalCompositeOperation = 'source-over'
    }

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    function frame(now) {
      if (!running) return
      if (!still) requestAnimationFrame(frame)
      const dt = Math.min(0.1, (now - prev) / 1000); prev = now
      acc += dt
      if (!still && (fps <= 0 || acc < 1 / fps)) { if (fps <= 0) acc = 0; return }
      const step = acc; acc = 0
      resize()
      if (!W || !H) return
      const date = new Date()
      const phase = th.phase || phaseOf(date, th.night)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      // 空
      const [top, bot] = SKY[phase]
      const wx = WX[th.weather]
      const g = ctx.createLinearGradient(0, 0, 0, H)
      g.addColorStop(0, wx ? mix(top, wx[0][0], phase === 'night' ? wx[1] * 0.4 : wx[1]) : top)
      g.addColorStop(1, wx ? mix(bot, wx[0][1], phase === 'night' ? wx[1] * 0.4 : wx[1]) : bot)
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
      // 星（夜で、雲が少ないとき）
      if (phase === 'night' && (!th.weather || th.weather === 'clear' || th.weather === 'cloudy')) {
        const t = now / 1000
        for (const s of stars) { ctx.fillStyle = `rgba(255,255,255,${(0.35 + 0.45 * Math.max(0, Math.sin(t * 0.8 + s.p))).toFixed(2)})`; ctx.beginPath(); ctx.arc(s.x * W, s.y * H, s.r, 0, 6.29); ctx.fill() }
      }
      // 太陽・月：時刻に合わせて弧を描いて動く
      const overcast = th.weather && th.weather !== 'clear'
      const h = date.getHours() + date.getMinutes() / 60
      if (phase !== 'night' && !(th.weather === 'rain' || th.weather === 'thunder' || th.weather === 'fog')) {
        const k = Math.min(1, Math.max(0, (h - 5) / 14)), x = W * (0.1 + 0.8 * k), y = H * (0.55 - 0.42 * Math.sin(k * Math.PI)), r = small ? 10 : 22
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 5)
        glow.addColorStop(0, phase === 'day' ? 'rgba(255,250,225,.75)' : 'rgba(255,200,150,.7)'); glow.addColorStop(1, 'rgba(255,240,200,0)')
        ctx.globalAlpha = overcast ? 0.45 : 1
        ctx.fillStyle = glow; ctx.fillRect(x - r * 5, y - r * 5, r * 10, r * 10)
        ctx.fillStyle = phase === 'day' ? '#fffaf0' : '#ffe0b8'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill()
        ctx.globalAlpha = 1
      } else if (phase === 'night' && th.weather !== 'rain' && th.weather !== 'thunder') {
        const x = W * 0.78, y = H * 0.18, r = small ? 8 : 16
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4); glow.addColorStop(0, 'rgba(220,230,255,.35)'); glow.addColorStop(1, 'rgba(220,230,255,0)')
        ctx.fillStyle = glow; ctx.fillRect(x - r * 4, y - r * 4, r * 8, r * 8)
        ctx.fillStyle = '#f2f4ff'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.29); ctx.fill()
        ctx.fillStyle = mix(SKY.night[0], SKY.night[1], 0.3); ctx.beginPath(); ctx.arc(x + r * 0.45, y - r * 0.2, r * 0.9, 0, 6.29); ctx.fill()
      }
      // 雲
      const cc = phase === 'night' ? [120, 132, 170] : th.weather === 'rain' || th.weather === 'thunder' ? [150, 160, 175] : phase === 'dusk' ? [255, 214, 196] : [255, 255, 255]
      for (const c of clouds) {
        c.x += c.v * step * (small ? 0.7 : 1)
        if (c.x > 1.25) c.x = -0.25
        const x = c.x * W, y = c.y * H
        ctx.fillStyle = rgb(cc, c.a * (phase === 'night' ? 0.35 : 0.8))
        ctx.beginPath()
        for (const [dx, dy, rr] of [[0, 0, 0.5], [0.45, -0.18, 0.42], [0.9, 0.02, 0.38], [-0.4, 0.05, 0.34], [0.3, 0.12, 0.45]]) { ctx.moveTo(x + dx * c.s + rr * c.s, y + dy * c.s); ctx.arc(x + dx * c.s, y + dy * c.s, rr * c.s, 0, 6.29) }
        ctx.fill()
      }
      // 山と木
      drawLand(phase)
      if (land) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(land, 0, 0); ctx.setTransform(dpr, 0, 0, dpr, 0, 0) }
      // 降るもの
      const k = kind()
      const t = now / 1000
      for (const p of parts) {
        p.x += (p.vx + (k === 'petal' || k === 'leaf' || k === 'snow' ? Math.sin(t * 0.9 + p.ph) * 0.012 : 0)) * step * p.z
        p.y += p.vy * step * p.z * (small ? 1.6 : 1)
        p.r += p.vr * step
        if (p.y > 1.05 || p.x < -0.1 || p.x > 1.1) Object.assign(p, spawn(k, false))
        const x = p.x * W, y = p.y * H
        if (k === 'rain') { ctx.strokeStyle = `rgba(210,225,245,${(0.25 + 0.3 * p.z).toFixed(2)})`; ctx.lineWidth = p.z; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 2, y + (small ? 8 : 16) * p.z); ctx.stroke() }
        else if (k === 'snow') { ctx.fillStyle = `rgba(255,255,255,${(0.5 + 0.4 * p.z).toFixed(2)})`; ctx.beginPath(); ctx.arc(x, y, p.s * p.z, 0, 6.29); ctx.fill() }
        else {
          ctx.save(); ctx.translate(x, y); ctx.rotate(p.r)
          ctx.fillStyle = k === 'petal' ? 'rgba(248,190,210,.85)' : `hsla(${p.hue},80%,52%,.8)`
          ctx.beginPath()
          if (k === 'petal') ctx.ellipse(0, 0, p.s * p.z, p.s * 0.6 * p.z, 0, 0, 6.29)
          else { const s = p.s * p.z; ctx.moveTo(0, -s); ctx.quadraticCurveTo(s, 0, 0, s); ctx.quadraticCurveTo(-s, 0, 0, -s) }
          ctx.fill(); ctx.restore()
        }
      }
      // 雷：ときどき空が白く光る
      if (th.weather === 'thunder' && now > nextFlash) { flash = 1; nextFlash = now + rnd(7000, 14000) }
      if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${(flash * 0.45).toFixed(2)})`; ctx.fillRect(0, 0, W, H); flash = Math.max(0, flash - step * 3) }
      // ガラスの水滴（雨の日）。いくつかはゆっくり流れ落ちる
      for (const d of drops) {
        d.y += d.v * step
        if (d.y > 1.05) Object.assign(d, drop(false))
        const x = d.x * W, y = d.y * H
        ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.beginPath(); ctx.ellipse(x, y, d.r * 0.85, d.r, 0, 0, 6.29); ctx.fill()
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(x - d.r * 0.3, y - d.r * 0.35, d.r * 0.28, 0, 6.29); ctx.fill()
        if (d.v) { ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = d.r * 0.6; ctx.beginPath(); ctx.moveTo(x, y - d.r); ctx.lineTo(x, y - d.r - 30 * d.v * 10); ctx.stroke() }
      }
    }

    const api = {
      set(next) {
        // phase は確認用（'dawn' / 'day' / 'dusk' / 'night' を決め打ちする）。ふだんは時刻から決める
        const n = { season: next?.season ?? 'autumn', weather: next?.weather ?? null, night: !!next?.night, phase: next?.phase ?? null }
        const changed = n.season !== th.season || n.weather !== th.weather || n.night !== th.night || n.phase !== th.phase || !clouds.length
        th = n
        if (changed) { populate(); landKey = ''; api.redraw?.() }
      },
      phase: () => th.phase || phaseOf(new Date(), th.night),
      setFps(n) { fps = n },
      stop() { running = false },
    }
    api.set(th)
    // 動きを減らす設定のときは、止まった景色を1枚だけ描く（天気が変わったら描き直す）
    if (still) { const once = () => frame(performance.now()); setTimeout(once, 50); setInterval(once, 60000); api.redraw = once }
    else requestAnimationFrame(frame)
    return api
  }
  window.Scene = Scene
})()
