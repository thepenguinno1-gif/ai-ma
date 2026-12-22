// あいま：AIの回答待ちの合間に、大学の課題をキリのいいステップで進めるアプリ（Electron の本体）。
// Claude に送信した瞬間、画面の右上にボードを1枚ぶら下げる。押さなければ消える。常に出しておく表示は持たない。
const { app, BrowserWindow, screen, ipcMain, Menu, Tray, nativeImage, shell, dialog, globalShortcut, powerMonitor } = require('electron')
const http = require('node:http')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { watchSessions } = require('./sessions')

// 開発中は app/ の1つ上に intake/・steps/・extension/ がある。配る形（.app）では app の中に入れてある
const ROOT = app.isPackaged ? __dirname : path.resolve(__dirname, '..')
const EXT_SRC = app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(ROOT, 'extension')
// Claude API の SDK。入っていなければ、Claude API だけ使えない
const Anthropic = (() => { try { const m = require('@anthropic-ai/sdk'); return m.default ?? m } catch { return null } })()
const WAIT_PORT = 47815          // ブラウザ拡張から合図を受け取る場所（このPCの中だけ）
const SHORTCUT = 'Control+Alt+A' // アプリ版の AI を使うときの、合図のショートカット
const SELFTEST = process.argv.find(a => a.startsWith('--selftest'))
if (SELFTEST) process.env.AIMA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'aima-test-'))
// 開発用：AIMA_SHOT=<保存先> を付けると、操作ウインドウの画像を保存して終了する（AIMA_HOME で見本データを指す）
const SHOT = process.env.AIMA_SHOT
// テストと撮影は、ふだん使っているアプリと同時に動かせるよう、別の置き場所で起動する
if (SELFTEST || SHOT) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'aima-userdata-')))
const SESSIONS_DIR = SELFTEST ? fs.mkdtempSync(path.join(os.tmpdir(), 'aima-sessions-')) : path.join(os.homedir(), '.claude', 'sessions')
const OFFER_MS = 12_000          // 提案を出しておく時間。押さなければしまう
const SYNC_EVERY_MS = 30 * 60 * 1000
const CARD = { width: 520, height: 480 }   // 板の幅は340。まわりの余白は、揺れたり傾いたりしても板が切れないためのもの

// 付箋の色は「まとまり」を表す。LMS の課題は科目、Notion のタスクはプロジェクトごとに同じ色にする。
// 離れた色相の中からまとまりの名前で選び、同時に並ぶまとまりどうしが同じ色にならないようにずらす。
// 一覧・ボード・できたの山で同じ色を使う。急ぎかどうかは、色ではなく列（締切の日）とピンで表す。
// 色相は約30度ずつ離した10色。明るさと鮮やかさは CSS でそろえるので、どの色でも同じ調子に見える
const PALETTE = [22, 205, 280, 150, 340, 48, 240, 100, 180, 310]
const groupOf = t => (t.source === 'notion'
  ? t.project?.parent || t.project?.name || t.parentTitle || 'プロジェクトなし'
  : (t.courseName ?? t.course ?? '').split(' / ')[0] || 'LMS（科目なし）')
function huesFor(tasks) {
  const groups = [...new Set(tasks.map(groupOf))].sort()
  const used = new Set()
  const byGroup = new Map()
  for (const g of groups) {
    let h = 2166136261
    for (const c of g) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
    let k = h % PALETTE.length
    for (let n = 0; n < PALETTE.length && used.has(k); n++) k = (k + 1) % PALETTE.length
    used.add(k)
    byGroup.set(g, PALETTE[k])
  }
  return new Map(tasks.map(t => [t.id, byGroup.get(groupOf(t))]))
}
const activeTasks = (tasks, now = new Date()) => tasks.filter(t => new Date(t.due) > now && t.kind !== 'quiz-open')

const mod = file => import(pathToFileURL(path.join(ROOT, file)).href)
const log = (...a) => console.log('[aima]', ...a)
process.on('uncaughtException', e => log('本体のエラー', e?.stack || String(e)))
process.on('unhandledRejection', e => log('本体のエラー（非同期）', e?.stack || String(e)))

let cardWin = null
let controlWin = null
let viewerWin = null
let viewing = null  // 専用ウインドウで見ている資料 { path, url }
let tray = null
let quitting = false
let paused = false
let waiting = null   // AIの回答を待っている間 { sessionId, at }
let shown = null     // 出しているボード { taskId, stepId, mode: 'offer' | 'doing', arrived }
let skip = []        // この待ちの間に「別の」で飛ばしたもの
let lastTaskId = null
let hideTimer = null
const lms = { setup: false, connected: false, syncing: false, message: '' }
const notionState = { setup: false, count: 0, databases: [], error: '' }
const ai = { provider: '', message: '' }
const timers = []

// ---------- データ ----------
let lib = null
async function load() {
  if (!lib) {
    const [store, plan, logm, run, ws, add, cli, look, wx, nt, setup, net, upd, ts] = await Promise.all(['intake/store.mjs', 'steps/plan.mjs', 'steps/log.mjs', 'intake/run.mjs', 'intake/moodle-ws.mjs', 'intake/add.mjs', 'steps/claude-cli.mjs', 'steps/outlook.mjs', 'intake/weather.mjs', 'intake/notion.mjs', 'intake/setup-core.mjs', 'intake/net.mjs', 'intake/update.mjs', 'intake/trial-send.mjs'].map(mod))
    lib = { ...store, ...plan, ...logm, ...run, ...ws, ...add, ...cli, ...look, weather: wx, notionAppUrl: nt.notionAppUrl, setNotionDone: nt.setNotionDone, createNotion: nt.createNotion, setup, netMessage: net.netMessage, update: upd, sendTrial: ts.sendTrial, sendable: ts.sendable }
  }
  return lib
}
const tasksNow = () => lib.read('tasks.json', [])
const save = tasks => lib.write('tasks.json', tasks)

// 計算：使える時間、見通し（間に合うか）、待ち時間の分布。課題が変わるたびに解き直す。かかった時間も返す。
function calc(tasks, now = new Date()) {
  const events = lib.readEvents()
  const t0 = performance.now()
  const cap = lib.capacity(events, lib.read('config.json', {}).capacity ?? {}, now)
  const out = lib.outlook(tasks, cap, now)
  // 待っている最中なら、その AI と質問の長さに合う記録で推定する（条件がなければ全体の記録）
  const survival = lib.waitSurvival(events, waiting ? { site: waiting.label.split(':')[0], chars: waiting.chars } : {})
  const rank = lib.rankSteps(tasks, { lastTaskId, skip, now, survival, outlook: out })
  return { cap, out, survival, rank, ms: performance.now() - t0, events }
}

// ---------- ボード ----------
function createCard() {
  cardWin = new BrowserWindow({
    ...CARD, show: false, transparent: true, backgroundColor: '#00000000', frame: false, hasShadow: false,
    type: process.platform === 'darwin' ? 'panel' : undefined,
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    enableLargerThanScreen: true,   // Mac で、窓の上の余白がメニューバーより上に出られるようにする（板を画面の上端まで運べる）
    skipTaskbar: true, focusable: false, alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, 'card-preload.js'), contextIsolation: true, backgroundThrottling: false },
  })
  cardWin.setAlwaysOnTop(true, 'screen-saver')
  if (process.platform === 'darwin') cardWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  // 板の外の透明な部分は、クリックを下のアプリへ通す。板にカーソルが乗ったときだけ受け取る
  cardWin.setIgnoreMouseEvents(true, { forward: true })
  cardWin.webContents.on('console-message', e => { if (e.level === 'error') log('ボード', e.message) })
  cardWin.loadFile(path.join(__dirname, 'card', 'index.html'))
}

// ---------- ボードの置き場所と見た目 ----------
// board.json：{ theme: false で季節・天気を使わない, place: {name, lat, lon} }
// ボードはいつも右上に出る。運んだ場所は、その回だけ（覚えない）
const boardCfg = () => lib.read('board.json', {})
const saveBoardCfg = patch => lib.write('board.json', { ...boardCfg(), ...patch })
const defaultBounds = () => {
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  return { x: wa.x + wa.width - CARD.width + 28, y: wa.y, ...CARD }   // 板の右端が画面の右から12pxになる位置
}
const CARD_PIN_Y = 58   // 窓の上から板の上辺まで（card.js の PIN_Y）
// 運ぶとき、板の上辺は画面のいちばん上（メニューバーの上）まで上げられる
const cardMinY = () => Math.min(...screen.getAllDisplays().map(d => d.bounds.y)) - CARD_PIN_Y
const weatherState = { wx: null, error: '', at: 0 }
async function refreshWeather() {
  const c = boardCfg()
  if (c.theme === false || !c.place) return
  try { weatherState.wx = await lib.weather.currentWeather(c.place); weatherState.error = '' } catch (e) { weatherState.error = `天気を取れませんでした。${lib.netMessage(e)}` }
  weatherState.at = Date.now()
  refreshUi()
}
const boardTheme = () => lib.weather.boardTheme({ enabled: boardCfg().theme !== false, wx: weatherState.wx })

function cardPayload(tasks) {
  // 待ち時間の過ごし方の質問。課題は載せず、選択肢だけを出す
  if (shown?.mode === 'ask') return { mode: 'ask', arrived: false, reason: '', course: 'あいま', task: '', hue: 205, stepNo: 0, stepTotal: 0, stepDone: 0, title: '待ち時間は何をしていましたか', estimateMin: null, doneWhen: '', startedAt: Date.now(), hasOther: false, offerMs: ASK_MS, theme: boardTheme(), pinned: false, chat: false, choices: lib.ASK_CHOICES }
  const task = tasks.find(t => t.id === shown.taskId)
  const step = task?.steps?.find(s => s.id === shown.stepId)
  if (!step) return null
  return {
    mode: shown.mode, arrived: !!shown.arrived, reason: shown.reason ?? '',
    course: (task.courseName ?? task.course ?? '').split(' / ')[0], task: task.title, hue: huesFor(activeTasks(tasks)).get(task.id) ?? 22,
    stepNo: task.steps.indexOf(step) + 1, stepTotal: task.steps.length, stepDone: task.steps.filter(s => s.status === 'done').length,
    title: step.title, estimateMin: step.estimateMin, doneWhen: step.doneWhen,
    startedAt: step.startedAt ? new Date(step.startedAt).getTime() : Date.now(),
    hasOther: calc(tasks).rank.some(c => !(c.task.id === task.id && c.step.id === step.id)), offerMs: OFFER_MS,
    theme: boardTheme(), pinned: false, chat: !!task.chatOn,
  }
}

function showCard(channel = 'card:show') {
  const payload = cardPayload(tasksNow())
  if (!payload || !cardWin || cardWin.isDestroyed()) return
  clearTimeout(hideTimer)
  if (!cardWin.isVisible()) {
    // カーソルのある画面の右上（メニューバーのすぐ下）に出す
    cardWin.setBounds(defaultBounds())
    cardWin.setIgnoreMouseEvents(true, { forward: true })
    cardWin.showInactive()
  }
  cardWin.webContents.send(channel, payload)
}

// 紐で右上にぶら下げ直す
function reattachBoard() {
  if (cardWin && !cardWin.isDestroyed() && cardWin.isVisible() && shown) {
    cardWin.setBounds(defaultBounds())
    const payload = cardPayload(tasksNow())
    if (payload) cardWin.webContents.send('card:show', { ...payload, pinned: false, redrop: true })
  }
  refreshUi()
}

function hideCard() {
  shown = null
  if (!cardWin || cardWin.isDestroyed()) return
  cardWin.webContents.send('card:hide')
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => { if (!shown && !cardWin.isDestroyed()) { cardWin.setIgnoreMouseEvents(true, { forward: true }); cardWin.hide() } }, 700)
  refreshUi()
}

// 待ち時間に出すステップを選んで出す。やりかけがあればそれを出す。
function offer() {
  if (paused) return false
  const pick = calc(tasksNow()).rank[0]
  if (!pick) return false
  shown = { taskId: pick.task.id, stepId: pick.step.id, mode: pick.step.status === 'doing' ? 'doing' : 'offer', reason: pick.reason }
  if (shown.mode === 'offer') lib.logEvent('shown', { task: pick.task.id, step: pick.step.id, estimateMin: pick.step.estimateMin, dueInH: dueInH(pick.task) })
  showCard()
  refreshUi()
  return true
}

// ---------- 資料を見る専用ウインドウ ----------
const KIND_BY_EXT = { pdf: 'pdf', html: 'html', htm: 'html', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', svg: 'image', txt: 'text', md: 'text', csv: 'text' }
const findMaterial = (task, name) => (task.materials ?? []).find(m => m.id === name || m.filename === name || m.name === name)

function openViewer(task, mat, pages) {
  if (!mat?.path || !fs.existsSync(mat.path)) return false
  const ext = path.extname(mat.path).slice(1).toLowerCase()
  const kind = KIND_BY_EXT[ext] ?? 'other'
  const first = /\d+/.exec(pages ?? '')?.[0]
  viewing = { path: mat.path, url: mat.url || taskUrl(task) }
  const payload = {
    name: mat.filename ?? mat.name, origin: mat.source === 'manual' ? '自分で追加' : mat.origin, task: task.title, pages: pages ?? '',
    hue: huesFor(activeTasks(tasksNow())).get(task.id) ?? 22, kind, ext, hasWeb: !!viewing.url,
    // PDF は、ステップで使う最初のページを開く
    fileUrl: pathToFileURL(mat.path).href + (kind === 'pdf' && first ? `#page=${first}` : ''),
  }
  if (viewerWin && !viewerWin.isDestroyed()) {
    viewerWin.webContents.send('viewer:show', payload)
    viewerWin.show()
    viewerWin.focus()
    return true
  }
  viewerWin = new BrowserWindow({
    width: 880, height: 760, minWidth: 520, minHeight: 400, title: '資料', show: false,
    webPreferences: { preload: path.join(__dirname, 'viewer-preload.js'), contextIsolation: true, plugins: true },
  })
  viewerWin.setMenuBarVisibility(false)
  viewerWin.pending = payload
  // 資料の中のリンクは、このウインドウでは開かず、ふだんのブラウザに渡す
  viewerWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) openLink(url); return { action: 'deny' } })
  viewerWin.loadFile(path.join(__dirname, 'viewer', 'index.html'))
  viewerWin.once('ready-to-show', () => viewerWin.show())
  viewerWin.on('closed', () => { viewerWin = null; viewing = null })
  return true
}

// リンクを開く。Notion のページは、ブラウザを経由せず Notion アプリで直接開く（アプリが notion:// を受け付けるときだけ）。
// ブラウザ経由だと、ブラウザの起動とページの読み込みを待ってからアプリへ切り替わるので遅い
// 課題を開く先。LMS のカレンダーから取り込んだ課題は url がなく、その日のカレンダーを link に持つ
const taskUrl = t => t?.url || t?.link || ''
function openLink(url) {
  if (!url) return
  const inApp = lib.notionAppUrl(url)
  const fail = e => { log('リンクを開けませんでした', e?.message); lms.message = 'ブラウザでページを開けませんでした'; refreshUi() }
  if (inApp && app.getApplicationNameForProtocol('notion://')) return shell.openExternal(inApp).catch(() => shell.openExternal(url)).catch(fail)
  return shell.openExternal(url).catch(fail)
}

// ステップで使う資料を開く。ファイルは専用ウインドウで、動画などの活動や資料のない課題は LMS のページをブラウザで開く
function openFor(task, step) {
  const use = step.uses?.[0]
  const mat = use && findMaterial(task, use.name)
  const rel = use && (task.related ?? []).find(r => r.name === use.name)
  if (mat && openViewer(task, mat, use.pages)) return
  if (rel?.url) openLink(rel.url)
  else if (taskUrl(task)) openLink(taskUrl(task))
}

// 「始める」を押したときに手前にあったアプリ（AI とチャットしていたアプリ）を覚え、「完了」でそこへ戻す。
// ボードは手前に出ない窓なので、押した瞬間の手前のアプリは、チャットしていたアプリのまま。今は Mac だけ
const { execFile } = require('node:child_process')
let returnTo = null   // { key: 'タスク#ステップ', bundle }
const OWN_BUNDLES = ['dev.aima.app', 'com.github.Electron']   // あいま自身（壁の「ボードで出す」から始めたとき）には戻さない
function frontApp() {
  return new Promise(resolve => {
    if (process.platform !== 'darwin') return resolve(null)
    execFile('/usr/bin/lsappinfo', ['front'], (e, asn) => {
      if (e || !asn.trim()) return resolve(null)
      execFile('/usr/bin/lsappinfo', ['info', '-only', 'bundleid', asn.trim()], (e2, out) => {
        const bundle = !e2 && /"CFBundleIdentifier"="([^"]+)"/.exec(out)?.[1]
        resolve(bundle && !OWN_BUNDLES.includes(bundle) ? bundle : null)
      })
    })
  })
}
// 送信した瞬間に手前にあったアプリ。ボードを押すとあいまが手前になることがあるので、そのときはこちらを使う
let chatApp = null
function rememberChatApp() { frontApp().then(b => { if (b) chatApp = b }, () => {}) }
// 課題やチャットの窓を開く前に覚える（開いたあとだと、手前のアプリが替わっている）
function rememberReturn(key) {
  returnTo = null
  return frontApp().then(b => { const bundle = b ?? chatApp; if (bundle) returnTo = { key, bundle } }, () => {})
}
// 戻す先を返す（記録に残すため）。戻せないときは null
function goBack(key) {
  const r = returnTo
  returnTo = null
  if (!r || r.key !== key) return null
  if (!SELFTEST) execFile('/usr/bin/open', ['-b', r.bundle], e => { if (e) log('チャットのアプリに戻れませんでした', r.bundle, e.message) })
  return r.bundle
}

// ボードの操作。途中で失敗しても、ボードが出たまま固まらないようにしまう
function cardAct(name) {
  try { cardActInner(name) } catch (e) { log('ボードの操作で失敗', e?.stack || String(e)); hideCard() }
}
function cardActInner(name) {
  if (!shown) return
  if (shown.mode === 'ask') return askAnswer(name)
  const tasks = tasksNow()
  const task = tasks.find(t => t.id === shown.taskId)
  const step = task?.steps?.find(s => s.id === shown.stepId)
  if (!step) return hideCard()
  const ref = { task: task.id, step: step.id }
  if (name === 'start') {
    const remembered = rememberReturn(`${task.id}#${step.id}`)
    lib.startStep(task, step.id)
    save(tasks)
    lib.logEvent('start', { ...ref, estimateMin: step.estimateMin, dueInH: dueInH(task) })
    if (waiting) waiting.started = true
    lastTaskId = task.id
    shown.mode = 'doing'
    if (task.chatOn && !SELFTEST) hideCard()
    else showCard()
    if (!SELFTEST) remembered.then(() => {
      try { openFor(task, step); if (task.chatOn) openChat(task.id) } catch (e) { log('課題を開けませんでした', e?.stack || String(e)) }
    })
  } else if (name === 'done') {
    const s = lib.finishStep(task, step.id)
    save(tasks)
    reflectNotionDone(task.id)
    const backTo = goBack(`${task.id}#${step.id}`)
    lib.logEvent('done', { ...ref, backTo, taskTitle: task.title, stepTitle: s.title, estimateMin: s.estimateMin, actualSec: s.actualSec ?? null, kind: s.kind, duringWait: !!waiting, ...doneExtra(task) })
    hideCard()
    // 提出や投稿のステップを終えたら、少し置いて LMS を見に行き、ほかのステップにも印を付ける
    if (s.kind === 'submit' || /提出|投稿/.test(s.title)) setTimeout(sync, 20_000)
    // まだ待っている間なら、少し置いて次のステップを出す
    if (waiting) setTimeout(() => { if (waiting && !shown) offer() }, 1500)
  } else if (name === 'open') openFor(task, step)
  else if (name === 'pause') { step.status = 'todo'; save(tasks); lib.logEvent('pause', ref); hideCard() }
  else if (name === 'other') { lib.logEvent('other', ref); skip.push(`${task.id}#${step.id}`); if (!offer()) hideCard() }
  else if (name === 'dismiss') { lib.logEvent('dismiss', ref); hideCard() }
  else if (name === 'timeout') { lib.logEvent('timeout', ref); hideCard() }
  refreshUi()
}

// ---------- 分解に使う AI の設定 ----------
// config.json の ai：{ provider: 'auto' か各 AI の名前か 'rules', keys: { gemini, openai, anthropic } }
// キーは画面に返さない（入っているかどうかだけを返す）
const aiCfg = () => { const a = lib.read('config.json', {}).ai ?? {}; return { provider: a.provider ?? 'auto', keys: a.keys ?? {} } }
// Claude Code のログインは、保存場所が OS で違う（Mac はキーチェーン）ので、claude auth status で聞いて覚えておく
const claudeAuth = { loggedIn: null, at: 0, checking: false, login: null, error: '' }
async function checkClaudeAuth(force = false) {
  if (claudeAuth.checking || (!force && Date.now() - claudeAuth.at < 10_000)) return
  claudeAuth.checking = true
  const v = await lib.claudeLoggedIn()
  claudeAuth.checking = false
  claudeAuth.at = Date.now()
  if (v !== claudeAuth.loggedIn) {
    const was = claudeAuth.loggedIn
    claudeAuth.loggedIn = v
    refreshUi()
    // ログインできたら、AI が使えずに決まった手順で分けてあった課題を、AI で分け直す
    if (v === true && was === false) decomposeAll('upgrade')
  }
}
// ブラウザでログインしてもらい、済むまで2秒ごとに確かめる（5分で諦める）
function startClaudeLogin() {
  if (claudeAuth.login) return
  claudeAuth.error = ''
  const child = lib.claudeLogin()
  const until = Date.now() + 5 * 60e3
  const cant = 'ログインの画面を開けませんでした。Claude のデスクトップアプリを新しくしてから、もう一度試してください'
  const done = why => { clearInterval(timer); claudeAuth.login = null; if (why && !claudeAuth.loggedIn) claudeAuth.error = why; refreshUi() }
  const timer = setInterval(async () => {
    await checkClaudeAuth(true)
    if (!claudeAuth.login) return
    if (claudeAuth.loggedIn) { if (child.exitCode === null) child.kill(); done() }
    else if (Date.now() > until) { if (child.exitCode === null) child.kill(); done('5分たってもログインが済まなかったので、いったん止めました。もう一度押してください') }
  }, 2000)
  child.on('error', () => done(cant))
  // ブラウザを開けずにすぐ終わったとき（古い Claude Code など）は、待ち続けずに知らせる
  child.on('exit', async code => { if (!code) return; await checkClaudeAuth(true); if (claudeAuth.login && !claudeAuth.loggedIn) done(cant) })
  claudeAuth.login = { child, startedAt: Date.now() }
}
function aiStatus() {
  const a = aiCfg()
  const found = lib.detectProviders(a.keys)
  checkClaudeAuth()
  const login = id => id === 'claude-cli' && found[id].found ? { loggedIn: claudeAuth.loggedIn, loggingIn: !!claudeAuth.login, loginError: claudeAuth.error } : { loggedIn: found[id].loggedIn }
  return {
    provider: a.provider, keys: Object.fromEntries(Object.entries(a.keys).map(([k, v]) => [k, !!v])),
    list: lib.AUTO_ORDER.map(id => ({ id, ...lib.PROVIDERS[id], found: !!found[id].found, ...login(id) })),
  }
}

// ---------- 待ち時間の見張り：ブラウザ拡張とショートカット ----------
// 拡張機能は、ChatGPT・Claude・Gemini のページで AI が書き始めたら submit、書き終えたら complete を送ってくる。
// 受け取るのはこのPCの中（127.0.0.1）からだけ。ウェブページからは送れない（x-aima ヘッダーが要るので、ブラウザが止める）
const watch = { extension: { lastSeen: 0, sites: {} }, server: '', shortcutOk: true }
function startWaitServer() {
  const srv = http.createServer((req, res) => {
    const origin = req.headers.origin ?? ''
    const fromExt = !origin || /^(chrome|moz|safari-web)-extension:\/\//.test(origin)
    if (req.method === 'GET' && req.url === '/ping') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ app: 'aima' })) }
    if (req.method !== 'POST' || req.url !== '/event' || req.headers['x-aima'] !== '1' || !fromExt) { res.writeHead(403); return res.end() }
    let body = ''
    req.on('data', d => { body += d; if (body.length > 2000) req.destroy() })
    req.on('end', () => {
      res.writeHead(204); res.end()
      let ev
      try { ev = JSON.parse(body) } catch { return }
      const site = String(ev.site ?? '').slice(0, 20)
      watch.extension.lastSeen = Date.now()
      if (site && site !== 'extension') watch.extension.sites[site] = Date.now()
      // 質問の文字数と添付の有無は、拡張機能が数だけを送ってくる。文章そのものは送られてこない
      const chars = Number.isInteger(ev.chars) && ev.chars >= 0 && ev.chars <= 1e6 ? ev.chars : null
      const attach = typeof ev.attach === 'boolean' ? ev.attach : null
      if (ev.type === 'submit' || ev.type === 'complete') onEvent({ type: ev.type, sessionId: `${site}:${Number(ev.tab) || 0}`, via: 'extension', chars, attach })
      else refreshUi()
    })
  })
  srv.on('error', e => { watch.server = e.code === 'EADDRINUSE' ? 'ほかのアプリが同じ場所を使っているため、ブラウザからの合図を受け取れません' : e.message; refreshUi() })
  srv.listen(WAIT_PORT, '127.0.0.1')
  return srv
}
// アプリ版の ChatGPT・Claude を使うときは、送信したあとにショートカットで知らせてもらう。もう一度押すと「返事が来た」
function registerShortcut() {
  // ほかのアプリが同じキーを使っていると登録できない。そのときは設定の画面で知らせる
  try {
    watch.shortcutOk = globalShortcut.register(SHORTCUT, () => {
      if (waiting?.sessionId === 'shortcut') onEvent({ type: 'complete', sessionId: 'shortcut', via: 'shortcut' })
      else if (!waiting) onEvent({ type: 'submit', sessionId: 'shortcut', via: 'shortcut' })
    })
  } catch { watch.shortcutOk = false }
}
// ページを閉じたなどで「書き終えた」が届かないときは、10分で待ち時間を終わりにする
setInterval(() => { if (waiting && waiting.via !== 'sessions' && Date.now() - waiting.at > 10 * 60 * 1000) onEvent({ type: 'complete', sessionId: waiting.sessionId }) }, 30_000)
// 拡張機能のフォルダ。配る形では、ブラウザに読み込ませやすいよう ~/.aima/extension にコピーして使う
function extensionDir() {
  if (!app.isPackaged) return EXT_SRC
  const dest = path.join(lib.DIR, 'extension')
  try { fs.cpSync(EXT_SRC, dest, { recursive: true, force: true }) } catch {}
  return dest
}

// ---------- はじめの設定（アプリの画面から。ターミナルは使わない） ----------
// 開いてよい外のページ。画面から URL をそのまま受け取らず、名前で選ぶ
const LINKS = {
  'notion-integrations': 'https://www.notion.so/profile/integrations',
  'gemini-key': 'https://aistudio.google.com/apikey',
  'openai-key': 'https://platform.openai.com/api-keys',
  'anthropic-key': 'https://platform.claude.com/settings/keys',
  'claude-download': 'https://claude.ai/download',
  'chatgpt-download': 'https://openai.com/chatgpt/download/',
}
// 拡張機能を入れられるブラウザ。Mac はアプリの名前、Windows は実行ファイルの場所で探す
const IS_WIN = process.platform === 'win32'
const BROWSERS = IS_WIN
  ? [['chrome', 'Chrome', 'Google\\Chrome\\Application\\chrome.exe'], ['edge', 'Edge', 'Microsoft\\Edge\\Application\\msedge.exe'], ['brave', 'Brave', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe']]
  : [['Google Chrome', 'Chrome'], ['Microsoft Edge', 'Edge'], ['Brave Browser', 'Brave'], ['Arc', 'Arc']]
function browserPath([app, , rel]) {
  const cands = IS_WIN
    ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).map(b => path.join(b, rel))
    : [path.join('/Applications', `${app}.app`), path.join(os.homedir(), 'Applications', `${app}.app`)]
  return cands.find(p => fs.existsSync(p)) ?? null
}
const installedBrowsers = () => BROWSERS.filter(b => browserPath(b)).map(([app, label]) => ({ app, label }))
function setupState() {
  const cfg = lib.read('config.json', {})
  return {
    done: !!cfg.setupDone,
    lms: { setup: !!cfg.moodle?.calendarUrl, connected: !!cfg.moodle?.token, base: cfg.moodle?.baseUrl ?? '' },
    notion: { setup: !!cfg.notion?.token, databases: (cfg.notion?.databases ?? []).map(d => d.title) },
    ai: aiStatus(),
    watch: { claudeCode: fs.existsSync(path.join(os.homedir(), '.claude')), extension: { lastSeen: watch.extension.lastSeen, sites: Object.keys(watch.extension.sites) }, server: watch.server, shortcut: IS_WIN ? 'Ctrl + Alt + A' : '⌃ control + ⌥ option + A', shortcutOk: watch.shortcutOk, browsers: installedBrowsers() },
    platform: process.platform,
    capacity: { weekday: cfg.capacity?.blockWeekday ?? 60, weekend: cfg.capacity?.blockWeekend ?? 120 },
    place: boardCfg().place?.name ?? '',
  }
}
let pendingNotion = null   // 接続を試したときのシークレットと結果。保存を押すまで画面には返さない
const withTimeout = (p, ms, msg) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), ms))])
async function uiAsk(name, arg = {}) {
  const cfg = lib.read('config.json', {})
  if (name === 'setup-state') return setupState()
  if (name === 'lms-export-page') {
    const u = lib.setup.exportPageUrl(arg.url)
    if (!u) return { ok: false, error: 'LMS のアドレスとして読めません。https:// から始まるアドレスを入れてください' }
    shell.openExternal(u)
    return { ok: true }
  }
  if (name === 'lms-url') { const r = await lib.setup.saveCalendarUrl(arg.url); if (r.ok) await refreshLms(); return r }
  if (name === 'notion-inspect') {
    const r = await lib.setup.inspectNotion(arg.token)
    if (!r.ok) return r
    pendingNotion = { token: arg.token, databases: r.databases }
    return { ok: true, databases: r.databases.map(d => ({ id: d.id, title: d.title, project: d.project, usable: d.usable, count: d.count, map: Object.entries(lib.setup.MAP_LABEL).filter(([k]) => d.map[k]).map(([k, l]) => [l, d.map[k]]) })) }
  }
  if (name === 'notion-save') {
    if (!pendingNotion) return { ok: false, error: '先に「接続する」を押してください' }
    const r = lib.setup.saveNotion(pendingNotion.token, pendingNotion.databases.filter(d => (arg.ids ?? []).includes(d.id)))
    if (r.ok) { pendingNotion = null; await refreshLms() }
    return r
  }
  if (name === 'ai-save') {
    const keys = { ...(cfg.ai?.keys ?? {}) }
    for (const k of ['gemini', 'openai', 'anthropic']) if (typeof arg.keys?.[k] === 'string') { const v = arg.keys[k].trim(); if (v) keys[k] = v; else delete keys[k] }
    cfg.ai = { provider: arg.provider ?? cfg.ai?.provider ?? 'auto', keys }
    lib.write('config.json', cfg)
    if (cfg.ai.provider !== 'rules' && cfg.setupDone) setTimeout(() => decomposeAll('upgrade'), 300)
    return { ok: true, ai: aiStatus() }
  }
  if (name === 'ai-test') {
    // 短い文章を送って、返事が返るかを見る。自動のときは使える順に試す
    const a = aiCfg()
    const st = aiStatus()
    const order = a.provider === 'auto' ? st.list.filter(p => p.found && p.loggedIn !== false).map(p => p.id) : a.provider === 'rules' ? [] : [a.provider]
    if (!order.length) return { ok: false, error: a.provider === 'rules' ? 'AI を使わない設定です' : 'このPCで使える AI が見つかりませんでした。下のどれかを用意してください' }
    const errors = []
    for (const id of order) {
      const t0 = Date.now()
      try {
        const out = await withTimeout(lib.askProvider(id, { cliPrompt: '次の JSON だけを1行で返してください。ほかの文字は書かないでください：{"ok":true}', keys: a.keys, Anthropic }), 120_000, '2分たっても返事がありませんでした')
        if (!/"ok"\s*:\s*true/.test(out)) throw new Error('返事の形が違いました')
        return { ok: true, name: lib.PROVIDERS[id].name, sec: Math.round((Date.now() - t0) / 1000) }
      } catch (e) { errors.push(`${lib.PROVIDERS[id].name}：${e.message}`) }
    }
    return { ok: false, error: errors.join(' / ') }
  }
  if (name === 'claude-login') { startClaudeLogin(); return { ok: true } }
  if (name === 'open-link' && LINKS[arg.key]) { shell.openExternal(LINKS[arg.key]); return { ok: true } }
  if (name === 'ext-folder') { const d = extensionDir(); shell.showItemInFolder(path.join(d, 'manifest.json')); return { ok: true, path: d } }
  if (name === 'ext-browser') {
    // ブラウザの拡張機能のページは、ふつうのリンクでは開けないので、ブラウザを指定して開く
    const b = BROWSERS.find(x => x[0] === arg.app && browserPath(x)) ?? BROWSERS.find(x => browserPath(x))
    if (!b) return { ok: false, error: IS_WIN ? 'Chrome・Edge・Brave のどれも見つかりませんでした' : 'Chrome・Edge・Brave・Arc のどれも見つかりませんでした' }
    const { spawn } = require('node:child_process')
    if (IS_WIN) spawn(browserPath(b), ['chrome://extensions'], { detached: true, stdio: 'ignore' }).unref()
    else spawn('open', ['-a', b[0], 'chrome://extensions'], { detached: true, stdio: 'ignore' }).unref()
    return { ok: true, label: b[1] }
  }
  if (name === 'setup-done') { cfg.setupDone = true; lib.write('config.json', cfg); refreshUi(); sync(); return { ok: true } }
  return { ok: false, error: '知らない操作です' }
}

// ---------- 新しい版の知らせ ----------
// 起動のときと 1 日に 1 回、配布のリリースの最新の版を見る。新しければ壁に知らせを出す。入れ替えは自分でしてもらう
let newVersion = ''
async function checkUpdate() { const v = await lib.update.latestVersion(app.getVersion()); if (v !== newVersion) { newVersion = v; refreshUi() } }

// ---------- 試行 ----------
// app/trial.json の boardFrom（日時）より前は「記録だけの週」で、送信してもボードを出さない。null ならいつも出す。
// ~/.aima/trial.json に同じ項目を書くと、そちらを使う。参加者の番号（code）もそこに置く。
const trialCfg = () => ({ ...require('./trial.json'), ...lib.read('trial.json', {}) })
// 試行に参加しているか。送り先が決まっている版では、同意した人だけを参加者として扱う
const joined = () => { const t = trialCfg(); return !lib.sendable(t.uploadUrl) || t.consent === true }
const boardOn = (now = new Date()) => { const d = new Date(trialCfg().boardFrom ?? 0); return !joined() || isNaN(d) || now >= d }
// 参加者の番号。名前やメールアドレスとは関係のない、でたらめな 6 文字。アンケートと記録を結ぶためだけに使う
function trialCode() {
  const t = lib.read('trial.json', {})
  if (!/^[A-Z2-9]{6}$/.test(t.code ?? '')) { t.code = Array.from(require('node:crypto').randomBytes(6), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join(''); lib.write('trial.json', t) }
  return t.code
}
// 出すファイルの中身。記録のうち、決めた項目だけを写す（steps/log.mjs の exportEvents）
function trialExport() {
  const events = lib.exportEvents(lib.readEvents())
  return { format: 'aima-trial-1', code: trialCode(), app: app.getVersion(), platform: process.platform, boardFrom: trialCfg().boardFrom ?? null, exportedAt: new Date().toISOString().slice(0, 19) + 'Z', events }
}
const TRIAL_IN = '送るもの：時刻、AI の種類、待った秒数、質問の文字数（丸めた数）と添付の有無、ステップの見積もりとかかった時間、締切までの時間、ボードで押したボタン、待ち時間の過ごし方の答え、キーボードやマウスに触れていなかった秒数、アプリの起動と終了。'
const TRIAL_OUT = '送らないもの：質問や返事の文章、課題名、ステップ名、科目名、資料、LMS や Notion のアドレスとトークン、名前やメールアドレス。'
// 試行への参加を聞く。同意した人のアプリだけが、1 日 1 回、記録を自動で送る。答えは設定でいつでも替えられる
async function trialConsent() {
  // 参加している人には、やめるかどうかだけを聞く。閉じただけでは何も変えない
  if (trialCfg().consent === true) {
    const q = await dialog.showMessageBox(controlWin, {
      type: 'question', buttons: ['このまま続ける', '参加をやめる'], defaultId: 0, cancelId: 0,
      message: '試行への参加をやめますか',
      detail: 'やめると、このあとの記録は送りません。すでに送った記録は残ります。消してほしいときは、参加者の番号を添えて試行の担当者に伝えてください。\nあとでもう一度参加することもできます。',
    })
    if (q.response !== 1) return true
    lib.write('trial.json', { ...lib.read('trial.json', {}), consent: false, consentAt: new Date().toISOString() })
    lib.logEvent('trial-leave')
    refreshUi()
    return false
  }
  const r = await dialog.showMessageBox(controlWin, {
    type: 'question', buttons: ['同意して参加する', '参加しない', 'あとで決める'], defaultId: 0, cancelId: 2,
    message: 'あいまの試行に参加しますか',
    detail: [
      '参加すると、このアプリの使用の記録を 1 日 1 回、試行の担当者（開発メンバー 7 人）だけが見られる場所へ自動で送ります。',
      '',
      TRIAL_IN,
      TRIAL_OUT,
      '',
      '同意した日より前にこのアプリが PC の中にためていた記録も、同じ項目に限って送ります。',
      '記録には、名前の代わりにでたらめな 6 文字の番号が付きます。返事が届いたときに、待ち時間の過ごし方を 1 日に数回聞きます（答えなくてもかまいません）。',
      '参加は、設定の「試行の記録」でいつでもやめられます。送る中身は、同じ場所からファイルに保存して確かめられます。',
    ].join('\n'),
  })
  // 「あとで決める」や Esc で閉じたときは、何も変えない（まだ答えていない人には、次に開いたときにもう一度聞く）
  if (r.response === 2) return trialCfg().consent === true
  const consent = r.response === 0
  lib.write('trial.json', { ...lib.read('trial.json', {}), consent, consentAt: new Date().toISOString() })
  lib.logEvent(consent ? 'trial-join' : 'trial-leave')
  refreshUi()
  if (consent) trialAutoSend(true)
  return consent
}
// 自動で送る。同意していて、前に送ってから 20 時間たっていれば、今ある記録をまとめて送る。
// 毎回、決めた項目だけを写した全部を送る（受け口では、番号ごとにいちばん新しいファイルを使う）。失敗したら次の回に送り直す
const SEND_EVERY_MS = 20 * 3600e3
async function trialAutoSend(force = false) {
  const t = trialCfg()
  if (!lib.sendable(t.uploadUrl) || t.consent !== true) return { ok: false, skipped: true }
  if (!force && t.lastSentAt && Date.now() - new Date(t.lastSentAt) < SEND_EVERY_MS) return { ok: false, skipped: true }
  const data = trialExport()
  if (!data.events.length) return { ok: false, skipped: true }
  const res = await lib.sendTrial(t.uploadUrl, data)
  lib.write('trial.json', { ...lib.read('trial.json', {}), ...(res.ok ? { lastSentAt: new Date().toISOString(), sendError: '' } : { sendError: res.error }) })
  refreshUi()
  return res
}

// 出す前に、何が入って何が入らないかを見せる。ここから送るのは「送る」を押したときだけ
async function trialSave() {
  const data = trialExport()
  const url = trialCfg().uploadUrl
  const canSend = lib.sendable(url) && trialCfg().consent === true
  const n = t => data.events.filter(e => e.type === t).length
  const day = iso => iso?.slice(0, 10) ?? '–'
  const r = await dialog.showMessageBox(controlWin, {
    type: 'info', buttons: canSend ? ['送る', 'ファイルに保存する', 'やめる'] : ['ファイルに保存する', 'やめる'], defaultId: 0, cancelId: canSend ? 2 : 1,
    message: `試行の記録を${canSend ? '送ります' : '書き出します'}（${data.events.length} 件）`,
    detail: [
      `参加者の番号：${data.code}`,
      `期間：${day(data.events[0]?.at)} 〜 ${day(data.events.at(-1)?.at)}`,
      `AI に送信 ${n('submit')} 回・ボードを出した ${n('shown')} 回・始めた ${n('start')} 回・済ませた ${n('done')} 回`,
      '',
      TRIAL_IN,
      TRIAL_OUT,
      '',
      canSend ? '「送る」を押すと、この内容を今すぐ試行の担当者の受け口に送ります。「ファイルに保存する」で中身を確かめることもできます。' : 'ファイルは保存するだけで、アプリからはどこにも送りません。保存したファイルはメモ帳などで開いて中身を確かめられます。',
    ].join('\n'),
  })
  if (canSend && r.response === 0) {
    const res = await lib.sendTrial(url, data)
    if (res.ok) lib.write('trial.json', { ...lib.read('trial.json', {}), lastSentAt: new Date().toISOString(), sendError: '' })
    await dialog.showMessageBox(controlWin, res.ok ? { type: 'info', message: '記録を送りました', detail: `参加者の番号：${data.code}\nアンケートでこの番号を聞かれたら、これを入れてください。` } : { type: 'warning', message: '送れませんでした', detail: `${res.error}\n時間をおいてもう一度試すか、「ファイルに保存する」で作ったファイルを担当者に渡してください。` })
    refreshUi()
    return res
  }
  if (r.response !== (canSend ? 1 : 0)) return { ok: false }
  const f = await dialog.showSaveDialog(controlWin, { title: '試行の記録を保存する', defaultPath: path.join(app.getPath('downloads'), `aima-trial-${data.code}.json`), filters: [{ name: 'JSON', extensions: ['json'] }] })
  if (f.canceled || !f.filePath) return { ok: false }
  fs.writeFileSync(f.filePath, JSON.stringify(data, null, 1))
  shell.showItemInFolder(f.filePath)
  return { ok: true, file: f.filePath }
}

// ---------- 待ち時間の過ごし方の質問（試行） ----------
// 返事が届いたときに、ときどき「いまの待ち時間は何をしていましたか」と聞く。1 週目も 2 週目も同じ条件で聞く。
// 聞くのは 30 秒以上の待ちだけ。1 日 ASK_PER_DAY 回まで、前の質問から ASK_GAP_MIN 分あける。押さなければ消える。
const ASK_MS = 15_000, ASK_MIN_WAIT_SEC = 30, ASK_PER_DAY = 4, ASK_GAP_MIN = 20
const idleNow = () => { try { return Math.max(0, Math.round(powerMonitor.getSystemIdleTime())) } catch { return null } }
function askMaybe(waitSec, idleSec, now = new Date()) {
  if (!trialCfg().ask || !joined() || paused || waitSec < (trialCfg().askMinWaitSec ?? ASK_MIN_WAIT_SEC) || chatWorking()) return false
  const asks = lib.readEvents().filter(e => e.type === 'ask').map(e => new Date(e.at))
  const day = d => d.toLocaleDateString('sv')
  if (asks.filter(d => day(d) === day(now)).length >= ASK_PER_DAY) return false
  if (asks.length && now - asks.at(-1) < ASK_GAP_MIN * 60e3) return false
  shown = { mode: 'ask' }
  lib.logEvent('ask', { waitSec, ...(idleSec != null && { idleSec }) })
  showCard()
  return true
}
// 答え：選択肢のどれか、skip（✕ を押した）、none（押さずに消えた）
function askAnswer(name) {
  const choice = name.startsWith('ans:') && lib.ASK_CHOICES.some(c => c[0] === name.slice(4)) ? name.slice(4) : name === 'dismiss' ? 'skip' : 'none'
  lib.logEvent('answer', { choice })
  hideCard()
}
// 締切までの時間（時間の単位）と、課題のステップが全部済んだか。課題を早く終えられたかを見るために残す
const dueInH = task => { const d = new Date(task?.due); return isNaN(d) ? undefined : Math.round((d - Date.now()) / 3600e3) }
const doneExtra = task => ({ dueInH: dueInH(task), taskDone: (task.steps ?? []).every(s => s.status === 'done') })

// ---------- AIの状態 ----------
function onEvent(ev) {
  if (ev.type === 'submit') {
    if (waiting) return
    const via = ev.via ?? 'sessions'
    // 記録に書く名前は「AI の名前:番号」の形にそろえる。Claude Code は claude-code を頭に付ける
    waiting = { sessionId: ev.sessionId, label: via === 'sessions' ? `claude-code:${ev.sessionId}` : String(ev.sessionId), at: Date.now(), via, chars: ev.chars ?? null }
    skip = []
    const board = boardOn()
    lib.logEvent('submit', { session: waiting.label, via, ...(ev.chars != null && { chars: ev.chars }), ...(ev.attach != null && { attach: ev.attach }), ...(trialCfg().boardFrom && { board }) })
    rememberChatApp()
    // 試行の「記録だけの週」は、記録だけ取ってボードは出さない
    if (shown?.mode === 'ask') askAnswer('none')   // 答える前に次の送信が来たら、質問はしまう
    if (board && !shown && !chatWorking()) offer()
  } else if (ev.type === 'complete') {
    if (!waiting || (ev.sessionId && waiting.sessionId && ev.sessionId !== waiting.sessionId)) return
    const waitSec = Math.round((Date.now() - waiting.at) / 1000)
    // idleSec：キーボードとマウスに最後に触れてからの秒数。何を操作したかは見ない
    const idleSec = idleNow()
    lib.logEvent('arrival', { session: waiting.label, waitSec, ...(idleSec != null && { idleSec }) })
    const started = !!waiting.started
    waiting = null
    if (shown?.mode === 'offer') cardAct('timeout')          // 始めていない提案は、回答が届いたらしまう
    else if (shown && shown.mode !== 'ask') { shown.arrived = true; showCard('card:nudge') } // 進行中なら、揺らして知らせる
    // この待ちの間にステップを始めていなければ、何をしていたかを聞く（試行のときだけ）
    if (!started && !shown) askMaybe(waitSec, idleSec)
  }
  refreshUi()
}

// ---------- LMS ----------
async function refreshLms() {
  const all = lib.read('config.json', null) ?? {}
  const cfg = all.moodle
  const st = lib.read('status.json', null)
  Object.assign(lms, { setup: !!cfg?.calendarUrl, connected: !!cfg?.token })
  Object.assign(notionState, { setup: !!all.notion?.token, count: st?.notion?.count ?? 0, databases: (all.notion?.databases ?? []).map(d => d.title), error: st?.notionError ?? '' })
  refreshUi()
}
let pendingConnect = null
function lmsConnect() {
  const cfg = lib.read('config.json', null)?.moodle
  if (!cfg?.baseUrl) { lms.message = '先に「はじめの設定」で、LMS のカレンダー URL を登録してください'; return refreshUi() }
  const passport = crypto.randomBytes(16).toString('hex')
  pendingConnect = { passport, baseUrl: cfg.baseUrl, at: Date.now() }
  if (process.defaultApp) app.setAsDefaultProtocolClient('moodlemobile', process.execPath, [path.resolve(process.argv[1])])
  else app.setAsDefaultProtocolClient('moodlemobile')
  lms.message = 'ブラウザで LMS にログインしてください。終わると自動でここに戻ります'
  refreshUi()
  shell.openExternal(lib.launchUrl(cfg.baseUrl, passport)).catch(() => { lms.message = 'ブラウザを開けませんでした'; refreshUi() })
  // 返事が来ないまま、案内を出し続けない
  setTimeout(() => { if (pendingConnect?.passport === passport) { pendingConnect = null; lms.message = 'LMS との連携が済みませんでした。ブラウザで LMS にログインしてから、もう一度「連携する」を押してください'; refreshUi() } }, 10 * 60 * 1000)
}
async function onLaunchUrl(url) {
  if (!pendingConnect || Date.now() - pendingConnect.at > 10 * 60 * 1000) return
  try {
    const token = lib.decodeLaunch(url, pendingConnect.passport, pendingConnect.baseUrl)
    const cfg = lib.read('config.json', {})
    cfg.moodle = { ...cfg.moodle, token, connectedAt: new Date().toISOString() }
    lib.write('config.json', cfg)
    pendingConnect = null
    lms.message = '連携しました'
    await refreshLms()
    showControl()
    await sync()
  } catch (e) { lms.message = e.message; refreshUi() }
}
async function sync() {
  if (lms.syncing || !(lms.setup || notionState.setup)) return
  lms.syncing = true
  refreshUi()
  try {
    const before = calc(tasksNow()).out.byTask
    const r = await lib.runSync({ log })
    lms.message = r.connectError ?? r.errors[0] ?? (r.autoDone ? `LMS や Notion の状況から、${r.autoDone} 件のステップに済みの印を付けました` : '')
    await refreshLms()
    await decomposeAll(false)
    // 取り込みで見通しが悪くなった課題があれば知らせる
    const after = calc(tasksNow()).out.byTask
    const bad = { ok: 0, done: 0, tight: 1, late: 2 }
    const worse = tasksNow().filter(t => after.has(t.id) && bad[after.get(t.id).status] > (bad[before.get(t.id)?.status] ?? 0))
    if (worse.length && !r.connectError) lms.message = `見通しが変わりました：${worse.map(t => `「${t.title}」が${after.get(t.id).status === 'late' ? '間に合わない見込み' : '余裕わずか'}`).join('、')}`
    // 出しているステップが済みになっていたら、しまう
    if (shown && tasksNow().find(t => t.id === shown.taskId)?.steps?.find(s => s.id === shown.stepId)?.status === 'done') hideCard()
  } catch (e) { log('取り込みで失敗', e?.stack || String(e)); lms.message = `取り込めませんでした：${lib.netMessage(e)}` }
  lms.syncing = false
  refreshUi()
}

// ---------- タスクごとの AI チャット（Claude Code） ----------
// タスク1つに Claude Code の会話を1つ持つ。最初の送信で会話の番号を決め（--session-id）、次からは続き（--resume）にする。
// 会話は ~/.aima/chat を作業場所にした Claude Code の会話として残る。画面に出す記録は ~/.aima/chats.json に置く。
// 資料は読むだけ許し（Read）、書き込みや実行はさせない。「AI に読ませない」タスクには資料を渡さない。
let chatWin = null, chatTaskId = null, chatProc = null, chatTimer = null
const CHAT_W = 440
const chatStore = () => lib.read('chats.json', {})
const chatOf = id => chatStore()[id] ?? { sessionId: null, started: false, messages: [] }
function saveChat(id, c) { const all = chatStore(); all[id] = c; lib.write('chats.json', all) }
const chatStep = t => (t.steps ?? []).find(s => s.status === 'doing') ?? (t.steps ?? []).find(s => s.status !== 'done') ?? null
function chatPayload() {
  const t = tasksNow().find(x => x.id === chatTaskId)
  if (!t) return null
  const s = chatStep(t)
  return {
    taskId: t.id, title: t.title, course: (t.courseName ?? t.course ?? '').split(' / ')[0], hue: huesFor(activeTasks(tasksNow())).get(t.id) ?? 22,
    step: s ? { title: s.title, doneWhen: s.doneWhen ?? '', doing: s.status === 'doing', startedAt: s.startedAt ? new Date(s.startedAt).getTime() : null } : null,
    messages: chatOf(t.id).messages, busy: !!chatProc, claude: !!lib.findClaude(), noAI: !!t.noAI, pinned: !!chatWin?.isAlwaysOnTop(),
  }
}
// 書いている途中の返事は、0.1秒ごとにまとめて画面へ送る
const sendChat = () => { if (chatWin && !chatWin.isDestroyed()) chatWin.webContents.send('chat:state', chatPayload()) }
const sendChatSoon = () => { if (!chatTimer) chatTimer = setTimeout(() => { chatTimer = null; sendChat() }, 100) }
function openChat(taskId) {
  chatTaskId = taskId
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const b = { x: wa.x + wa.width - CHAT_W, y: wa.y, width: CHAT_W, height: wa.height }
  if (!chatWin || chatWin.isDestroyed()) {
    chatWin = new BrowserWindow({ ...b, minWidth: 340, minHeight: 420, title: 'あいま(AI-ma)：AI チャット', show: false, backgroundColor: '#eef3f9',
      webPreferences: { preload: path.join(__dirname, 'chat-preload.js'), contextIsolation: true } })
    chatWin.setMenuBarVisibility(false)
    chatWin.loadFile(path.join(__dirname, 'chat', 'index.html'))
    chatWin.once('ready-to-show', () => chatWin.show())
    chatWin.on('closed', () => { chatWin = null; chatProc?.kill(); chatProc = null })
  } else { chatWin.setBounds(b); chatWin.show(); chatWin.focus(); sendChat() }
  // 資料を専用のウインドウで開いていれば、チャットと重ならないよう左に寄せる
  // まだ出ていないウインドウは、出たときに macOS が真ん中へ戻すので、出てからもう一度寄せる
  if (viewerWin && !viewerWin.isDestroyed()) {
    const left = { x: wa.x, y: wa.y, width: wa.width - CHAT_W - 8, height: wa.height }
    viewerWin.setBounds(left)
    if (!viewerWin.isVisible()) viewerWin.once('show', () => { if (viewerWin && !viewerWin.isDestroyed()) viewerWin.setBounds(left) })
  }
}
// チャットで取り組んでいる間は、別の課題のボードを出さない
const chatWorking = () => !!(chatWin && !chatWin.isDestroyed() && chatWin.isVisible() && tasksNow().find(t => t.id === chatTaskId)?.steps?.some(s => s.status === 'doing'))
function chatSystem(t) {
  const s = chatStep(t)
  const steps = (t.steps ?? []).map((x, i) => `${x.status === 'done' ? '✓' : x === s ? '→' : ' '} ${i + 1}. ${x.title}${x.doneWhen ? `（区切り：${x.doneWhen}）` : ''}`).join('\n')
  const mats = t.noAI ? [] : (t.materials ?? []).map(m => `- ${m.path}（${m.filename ?? m.name ?? ''}）`)
  return `あなたは、大学生が課題やタスクを進めるのを手伝う相手です。相手は「あいま」というアプリから、次のタスクに取り組んでいます。日本語で、短く具体的に答えてください。今のステップ（→）を区切りまで進めるのを手伝ってください。

# タスク
題：${t.title}
取り込み元：${t.source === 'notion' ? 'Notion' : `大学の LMS（科目：${(t.courseName ?? t.course ?? '').split(' / ')[0]}）`}
締切：${new Date(t.due).toLocaleString('ja-JP')}
課題文：${String(t.description ?? '').slice(0, 3000) || '（なし）'}
${t.notes?.length ? `本人のメモ：${t.notes.map(n => n.text).join(' / ')}\n` : ''}
# ステップ（✓ は済み、→ は今のステップ）
${steps || '（まだ分けていません）'}

# 資料（Read で読めます。書き込みや実行はしないでください）
${mats.join('\n') || (t.noAI ? '（本人の設定で、資料は渡していません）' : '（なし）')}`
}
function chatSend(text) {
  const t = tasksNow().find(x => x.id === chatTaskId)
  if (chatProc || !t || !text) return
  const bin = lib.findClaude()
  const c = chatOf(t.id)
  const now = () => new Date().toISOString()
  c.messages.push({ role: 'user', text, at: now() })
  const asst = { role: 'assistant', text: '', tools: [], at: now() }
  c.messages.push(asst)
  if (!bin) { asst.error = 'このパソコンに Claude Code が見つかりません'; saveChat(t.id, c); return sendChat() }
  if (!c.sessionId) c.sessionId = crypto.randomUUID()
  saveChat(t.id, c)
  const cwd = path.join(lib.DIR, 'chat')
  fs.mkdirSync(cwd, { recursive: true })
  const dirs = t.noAI ? [] : [...new Set((t.materials ?? []).map(m => path.dirname(m.path)))]
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--allowedTools', 'Read', '--disallowedTools', 'Bash', 'Edit', 'Write', 'NotebookEdit', ...dirs.flatMap(d => ['--add-dir', d]),
    '--append-system-prompt', chatSystem(t), ...(c.started ? ['--resume', c.sessionId] : ['--session-id', c.sessionId])]
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/.test(k)))
  chatProc = lib.spawnBin(bin, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] })
  let buf = '', err = '', streamed = false
  const persist = () => { const cur = chatOf(t.id); cur.messages[cur.messages.length - 1] = asst; cur.sessionId = c.sessionId; cur.started = c.started; saveChat(t.id, cur) }
  const handle = line => {
    let j
    try { j = JSON.parse(line) } catch { return }
    if (j.type === 'system' && j.subtype === 'init') c.started = true
    else if (j.type === 'stream_event' && j.event?.type === 'content_block_delta' && j.event.delta?.type === 'text_delta') { asst.text += j.event.delta.text; streamed = true }
    else if (j.type === 'assistant') {
      // 見せるのは資料を読んだことだけ（同じ資料は1回）。ほかの道具は許していないので、使えずに終わる
      for (const b of j.message?.content ?? []) if (b.type === 'tool_use' && b.name === 'Read') { const n = `資料を読みました：${path.basename(b.input?.file_path ?? '')}`; if (!asst.tools.includes(n)) asst.tools.push(n) }
      if (!streamed) asst.text += (j.message?.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('')
      if (streamed && asst.text && !/\n$/.test(asst.text)) asst.text += '\n'
    } else if (j.type === 'result') { if (!asst.text.trim() && j.result) asst.text = j.result; if (j.is_error) asst.error = String(j.result || 'Claude Code が失敗しました').slice(0, 300) }
    sendChatSoon()
  }
  chatProc.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 1) } })
  chatProc.stderr.on('data', d => { err += d })
  chatProc.on('error', e => { asst.error = e.message })
  chatProc.on('close', code => {
    if (buf.trim()) handle(buf)
    if (/Not logged in|Please run \/login/i.test(err + asst.text)) { asst.error = 'Claude Code にログインしていません。下の「ログインの設定を開く」から、ログインしてください'; asst.needLogin = true; checkClaudeAuth(true) }
    else if (/already in use/i.test(err)) { c.started = true; asst.error = '会話の準備ができました。もう一度送ってください' }
    else if (code && !asst.text.trim() && !asst.error) asst.error = (err.trim().split('\n').pop() || '途中で止まりました').slice(0, 300)
    asst.text = asst.text.replace(/\n+$/, '')
    chatProc = null
    persist()
    sendChat()
  })
  chatProc.stdin.end(text)
  sendChat()
}
function chatAct(name) {
  const tasks = tasksNow()
  const t = tasks.find(x => x.id === chatTaskId)
  if (!t) return
  const s = chatStep(t)
  if (name === 'done' && s) {
    lib.finishStep(t, s.id)
    save(tasks)
    lib.logEvent('done', { task: t.id, step: s.id, taskTitle: t.title, stepTitle: s.title, estimateMin: s.estimateMin, actualSec: s.actualSec ?? null, kind: s.kind, duringWait: false, manual: true, via: 'chat', ...doneExtra(t) })
    if (shown?.taskId === t.id && shown?.stepId === s.id) hideCard()
    reflectNotionDone(t.id)
    refreshUi()
  } else if (name === 'open') openFor(t, s ?? t.steps?.[0] ?? {})
  else if (name === 'login-help') uiAct('login-help')
  else if (name === 'pin') chatWin?.setAlwaysOnTop(!chatWin.isAlwaysOnTop())
  else if (name === 'reset') { chatProc?.kill(); saveChat(t.id, { sessionId: null, started: false, messages: [] }) }
  sendChat()
}

// ---------- Notion に完了を書き戻す ----------
// Notion のタスクのステップがすべて済んだら、Notion でも完了にする（チェックボックス、なければステータス）。
// あいまが付けた完了は、ステップが1つでも済みでなくなったら元に戻す。
async function reflectNotionDone(taskId) {
  const cfg = lib.read('config.json', {}).notion
  const t0 = tasksNow().find(x => x.id === taskId)
  if (!cfg?.token || !t0 || t0.source !== 'notion' || !t0.steps?.length) return
  const all = t0.steps.every(s => s.status === 'done')
  if (all === !!t0.notionMarked) return
  const notion = lib.createNotion(cfg.token)
  // 書き込みのあいだに、ほかの操作で tasks.json が変わっているかもしれないので、読み直してから直す
  const update = fn => { const ts = tasksNow(); const t = ts.find(x => x.id === taskId); if (t) { fn(t); save(ts) } }
  try {
    if (all) {
      const r = await lib.setNotionDone(notion, cfg.databases, taskId, true)
      update(t => { t.notionMarked = { at: new Date().toISOString(), property: r.property, prev: r.prev }; t.done = true })
      lib.logEvent('notion-done', { task: taskId })
      lms.message = `Notion の「${t0.title}」を完了にしました（${r.property}）`
    } else {
      await lib.setNotionDone(notion, cfg.databases, taskId, false, t0.notionMarked.prev)
      update(t => { delete t.notionMarked; delete t.done })
      lms.message = `Notion の「${t0.title}」を未完了に戻しました`
    }
  } catch (e) { lms.message = `Notion の「${t0.title}」に書き込めませんでした：${lib.netMessage(e)}` }
  refreshUi()
}

// ---------- 分解 ----------
// 分解には時間がかかる。その間に人が付けた済みの印やメモを消さないよう、分解が変えた項目だけを今のファイルに写す。
// ステップは作り直すので、同じ題のステップの進み具合は、今のファイルのものを引き継ぐ
function savePlanned(before, after) {
  const latest = tasksNow()
  const keep = (k, mine, theirs) => (k !== 'steps' || !Array.isArray(mine) || !Array.isArray(theirs) ? theirs : theirs.map(s => {
    const m = mine.find(x => x.title === s.title)
    return m ? { ...s, status: m.status, startedAt: m.startedAt, doneAt: m.doneAt, actualSec: m.actualSec, auto: m.auto } : s
  }))
  const merged = lib.mergeChanges([before], [after], latest.filter(x => x.id === after.id), keep)[0]
  if (merged) save(latest.map(x => (x.id === after.id ? merged : x)))
}
// 分解している間は、どの課題を分けているか（current）と、あと何件か（queue）を画面に渡す
let decomposing = false
let decomp = null
// redo：false はまだ分けていない課題だけ、true はすべて、
//       'upgrade' は AI が使えずに決まった手順で分けてあり、まだ手を付けていない課題だけ
async function decomposeAll(redo) {
  if (decomposing) return
  const tasks = tasksNow()
  const now = new Date()
  const untouched = t => (t.steps ?? []).every(s => s.status === 'todo' || s.auto)
  const want = t => (redo === 'upgrade' ? !t.noAI && t.plan?.provider === 'rules' && untouched(t) : redo || !t.steps?.length)
  const targets = tasks.filter(t => !(new Date(t.due) < now || t.submitted === true || t.done === true || t.kind === 'quiz-open') && want(t))
  if (!targets.length) return
  decomposing = true
  const exclude = []   // ログインしていないと分かった AI は、残りの課題では試さない
  if (claudeAuth.loggedIn === false) exclude.push('claude-cli')
  decomp = { current: null, queue: targets.map(t => t.id), done: 0, total: targets.length, failed: 0 }
  refreshUi()
  for (const t of targets) {
    decomp.current = t.id
    decomp.queue = decomp.queue.filter(id => id !== t.id)
    refreshUi()
    const before = structuredClone(t)
    try {
      const a = aiCfg()
      const r = await lib.makePlan(t, { provider: a.provider, keys: a.keys, Anthropic, exclude })
      ai.provider = r.provider
      ai.message = r.provider === 'rules' && r.fallback ? r.fallback : ''
      for (const e of r.errors ?? []) if (e.code === 'not-logged-in' && !exclude.includes(e.provider)) { exclude.push(e.provider); if (e.provider === 'claude-cli') checkClaudeAuth(true) }
    } catch (e) {
      ai.message = lib.netMessage(e)
      decomp.failed++
      if (e.code === 'not-logged-in') checkClaudeAuth(true)
    }
    decomp.done++
    savePlanned(before, t)
  }
  decomposing = false
  decomp = null
  refreshUi()
}

// ---------- 操作ウインドウ ----------
// できたことの記録（30日分）。ステップを終えた記録と、済みの印が付いたステップを合わせる。新しい順
function doneLog(events, now) {
  const all = tasksNow()
  const hues = huesFor(activeTasks(all, now))
  const since = new Date(now - 30 * 86400e3)
  const out = new Map()
  const put = (taskId, stepId, at, extra) => {
    const t = all.find(x => x.id === taskId)
    const st = t?.steps?.find(x => x.id === stepId)
    const key = `${taskId}|${stepId}`
    if (new Date(at) < since || out.has(key)) return
    out.set(key, {
      at, taskId, task: extra.taskTitle ?? t?.title ?? '（今はない課題）', step: extra.stepTitle ?? st?.title ?? '',
      min: Math.max(1, Math.round(extra.actualSec ? extra.actualSec / 60 : extra.estimateMin ?? st?.estimateMin ?? 0)) || null,
      wait: !!extra.duringWait, hue: hues.get(taskId) ?? null, auto: !!extra.auto,
    })
  }
  // 新しい記録を先に入れる（同じステップを何度も済みにしたときは、最後の1回だけ）
  for (const e of [...events].reverse()) if (e.type === 'done' && e.task) put(e.task, e.step, e.at, e)
  for (const t of all) for (const st of t.steps ?? []) if (st.status === 'done' && st.doneAt) put(t.id, st.id, st.doneAt, { auto: !!st.auto, estimateMin: st.estimateMin, actualSec: st.actualSec })
  return [...out.values()].filter(x => x.step).sort((a, b) => b.at.localeCompare(a.at))
}
function uiState() {
  const now = new Date()
  const tasks = activeTasks(tasksNow(), now)
  const hues = huesFor(tasks)
  const since = new Date(now - 7 * 86400e3)
  const c = calc(tasks, now)
  const hm = iso => (iso ? new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '')
  return {
    paused, waiting: !!waiting, decomposing, decomp: decomp && { ...decomp, title: tasks.find(t => t.id === decomp.current)?.title ?? '' }, lms: { ...lms }, notion: { ...notionState }, ai: { ...ai, name: lib.PROVIDERS[ai.provider]?.name ?? (ai.provider === 'rules' ? '決まった手順' : '') },
    // はじめの設定がまだで、取り込み元もないときだけ、画面を開いたときに設定を出す
    needsSetup: (c => !c.setupDone && !c.moodle?.calendarUrl && !c.notion?.token)(lib.read('config.json', {})),
    metrics: lib.metrics(c.events, since),
    newVersion,
    trial: (() => { const t = trialCfg(); return { code: t.code ?? '', boardFrom: t.boardFrom ?? null, boardOn: boardOn(now), canSend: lib.sendable(t.uploadUrl), consent: t.consent ?? null, survey: lib.sendable(t.surveyUrl), sentAt: t.lastSentAt ?? '', sendError: t.sendError ?? '' } })(),
    theme: boardTheme(),
    done: doneLog(c.events, now),
    board: (() => { const b = boardCfg(); return { theme: b.theme !== false, place: b.place?.name ?? '', label: boardTheme()?.label ?? '', error: weatherState.error } })(),
    // 期限を過ぎても Notion で完了になっていないタスク。出す順の計算には入れず、一覧だけ見せる
    overdue: tasksNow().filter(t => t.source === 'notion' && !t.done && new Date(t.due) <= now)
      .sort((a, b) => b.due.localeCompare(a.due)).map(t => ({ id: t.id, title: t.title, group: t.parentTitle ?? '', due: t.due })),
    // 見通し：使える時間の前提、今日やる量、間に合わない・余裕わずかの件数、計算にかかった時間
    outlook: { cap: c.cap, today: c.out.today, late: c.out.late, tight: c.out.tight, ms: Math.round(c.ms * 100) / 100, samples: c.survival.samples },
    // 次に出す順（上位3つ）と、点数の内訳
    queue: c.rank.slice(0, 3).map(q => ({
      id: q.task.id, task: q.task.title, step: q.step.title, hue: hues.get(q.task.id), doing: q.doing, same: q.same && !!lastTaskId, verdict: q.verdict,
      estimateMin: q.step.estimateMin, prob: Math.round(q.prob * 100), gainMin: Math.round(q.gainMin * 10) / 10, slackH: Math.round(q.slackMin / 60),
    })),
    tasks: tasks.map(t => ({
      hue: hues.get(t.id), colorGroup: groupOf(t), posted: t.posted === true, nextStep: lib.pickNext([t], { now })?.step.id ?? (t.steps ?? []).find(s => s.status !== 'done')?.id ?? null,
      verdict: c.out.byTask.get(t.id) ? { ...c.out.byTask.get(t.id), finish: hm(c.out.byTask.get(t.id).finishAt) } : null,
      source: t.source === 'notion' ? 'Notion' : 'LMS', done: t.done === true, gate: c.out.byTask.get(t.id)?.gate ?? [],
      id: t.id, title: t.title, course: t.project?.parent ? `${t.project.parent} › ${t.project.name}` : (t.courseName ?? t.course ?? '').split(' / ')[0], due: t.due, url: taskUrl(t),
      project: t.project ? { purpose: t.project.purpose, status: t.project.status, weightFrom: t.weightFrom } : null,
      // まとめ方「プロジェクトごと」のときの見出し。Notion はプロジェクト（なければ親タスク）、LMS は科目
      group: t.source === 'notion' ? (t.project ? (t.project.parent ? `${t.project.parent} › ${t.project.name}` : t.project.name) : t.parentTitle || 'プロジェクトなし') : (t.courseName ?? t.course ?? '').split(' / ')[0],
      submitted: t.submitted === true, noAI: !!t.noAI, chatOn: !!t.chatOn, provider: t.plan?.provider ?? '', summary: lib.summary(t),
      steps: (t.steps ?? []).map(s => ({ id: s.id, title: s.title, status: s.status, fit: s.fit, estimateMin: s.estimateMin, doneWhen: s.doneWhen, auto: !!s.auto, autoBy: s.doneBy ?? null, uses: (s.uses ?? []).map(u => ({ ...u, found: !!(findMaterial(t, u.name) || (t.related ?? []).some(r => r.name === u.name)) })) })),
      asks: (t.asks ?? []).map(a => ({ ...a, value: t.inputs?.[a.key] ?? '' })),
      materials: (t.materials ?? []).map(m => ({ id: m.id, name: m.filename ?? m.name, origin: m.source === 'manual' ? '自分で追加' : m.origin })),
      related: (t.related ?? []).map(r => r.name), notes: (t.notes ?? []).map(n => n.text),
    })),
  }
}
function refreshUi() {
  if (!lib) return
  if (controlWin && !controlWin.isDestroyed()) controlWin.webContents.send('ui:state', uiState())
}
// 操作ウインドウからの操作。失敗しても黙って止まらず、上の帯に理由を出す
async function uiAct(name, arg) {
  try { return await uiActInner(name, arg) } catch (e) {
    log('操作で失敗', name, e?.stack || String(e))
    lms.message = `うまくいきませんでした：${lib.netMessage(e)}`
    refreshUi()
  }
}
async function uiActInner(name, arg) {
  const tasks = tasksNow()
  const task = arg?.task && tasks.find(t => t.id === arg.task)
  if (name === 'sync') return sync()
  if (name === 'lms-connect') return lmsConnect()
  if (name === 'redo') return decomposeAll(true)
  if (name === 'pause') { paused = !paused; if (paused && shown?.mode === 'offer') hideCard() }
  else if (name === 'try') { if (!shown) { skip = []; if (!offer()) dialog.showMessageBox(controlWin, { message: '今出せるステップがありません', detail: '待ち時間に収まるステップが残っていないか、課題がまだ分解されていません。' }) } }
  else if (name === 'toggle' && task) {
    const s = (task.steps ?? []).find(s => s.id === arg.step)
    if (!s) return refreshUi()   // 分け直しなどで、もうないステップ
    if (s.status === 'done') { s.status = 'todo'; s.doneAt = undefined } else { lib.finishStep(task, s.id); lib.logEvent('done', { task: task.id, step: s.id, taskTitle: task.title, stepTitle: s.title, estimateMin: s.estimateMin, actualSec: s.actualSec ?? null, kind: s.kind, duringWait: false, manual: true, ...doneExtra(task) }) }
    save(tasks)
    reflectNotionDone(task.id)
  } else if (name === 'input' && task) {
    task.inputs = { ...task.inputs, [arg.key]: arg.value }
    lib.applyInputs(task)
    save(tasks)
  } else if (name === 'no-ai' && task) { task.noAI = !task.noAI; save(tasks) }
  else if (name === 'chat-toggle' && task) { task.chatOn = !task.chatOn; save(tasks) }
  else if (name === 'work' && task) {
    // 取り組む：次のステップの課題の場所を開き、チャットと組んでいれば右にチャットを出す
    const s = chatStep(task)
    if (s) openFor(task, s)
    if (task.chatOn) openChat(task.id)
  }
  else if (name === 'board-theme') { saveBoardCfg({ theme: boardCfg().theme === false }); await refreshWeather() }
  else if (name === 'board-place' && arg?.name) {
    // 地名から緯度経度を引いて覚える。送るのは地名と、丸めた緯度経度だけ
    try { saveBoardCfg({ place: await lib.weather.geocode(String(arg.name).slice(0, 60)) }); weatherState.error = ''; await refreshWeather() } catch (e) { weatherState.error = lib.netMessage(e) }
  }
  else if (name === 'board-reset') reattachBoard()
  else if (name === 'trial-export') { await trialSave(); return }
  else if (name === 'trial-consent') { await trialConsent(); return }
  else if (name === 'trial-survey') { const u = trialCfg().surveyUrl; if (lib.sendable(u)) openLink(String(u).replaceAll('{code}', trialCode())); return }
  else if (name === 'open-download') { openLink(lib.update.DOWNLOAD_PAGE); return }
  else if (name === 'capacity') {
    // 1日に課題へ使えるまとまった時間（平日・休日）。見通しの計算に使う
    const cfg = lib.read('config.json', {})
    cfg.capacity = { blockWeekday: Number(arg.weekday), blockWeekend: Number(arg.weekend) }
    lib.write('config.json', cfg)
  }
  else if (name === 'note' && task && arg.text) { task.notes = [...(task.notes ?? []), { text: arg.text, addedAt: new Date().toISOString() }]; save(tasks) }
  else if (name === 'add-files' && task) {
    const r = await dialog.showOpenDialog(controlWin, { title: `「${task.title}」に資料を足す`, properties: ['openFile', 'multiSelections'] })
    if (!r.canceled && r.filePaths.length) { lib.addMaterials(tasks, task.id, r.filePaths, ''); save(tasks) }
  } else if (name === 'open-task') {
    if (taskUrl(task)) openLink(taskUrl(task))
    else lms.message = '開けるページがありません'
  }
  else if (name === 'view' && task) {
    const mat = findMaterial(task, arg.material)
    const rel = (task.related ?? []).find(r => r.name === arg.material)
    if (mat && openViewer(task, mat, arg.pages)) { /* 専用ウインドウで開いた */ }
    else if (rel?.url || mat?.url) openLink(rel?.url ?? mat.url)
    else lms.message = mat ? `資料「${mat.filename ?? mat.name}」のファイルが見つかりません。上の取り込みボタンで取り直してください` : 'この資料は、まだ取り込まれていません'
  }
  else if (name === 'login-help') { showControl(); controlWin.webContents.send('ui:open-setup', 'ai') }
  else if (name === 'quit') app.quit()
  refreshUi()
}
// 操作ウインドウの大きさ。覚えた大きさが今の画面に収まればそれを使い、なければ画面に合わせて横長に開く
function controlBounds() {
  const saved = lib.read('window.json', {}).control
  const fits = saved && screen.getAllDisplays().some(d => saved.x >= d.workArea.x - 40 && saved.y >= d.workArea.y - 40 && saved.x + saved.width <= d.workArea.x + d.workArea.width + 40 && saved.y + saved.height <= d.workArea.y + d.workArea.height + 40)
  if (fits) return saved
  const wa = screen.getPrimaryDisplay().workArea
  const width = Math.min(1240, wa.width - 60), height = Math.min(860, wa.height - 40)
  return { width, height, x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2) }
}
function showControl() {
  if (controlWin && !controlWin.isDestroyed()) { controlWin.show(); controlWin.focus(); return }
  controlWin = new BrowserWindow({
    ...controlBounds(), minWidth: 560, minHeight: 520, title: 'あいま(AI-ma)', show: false, backgroundColor: '#f6f7f9',
    webPreferences: { preload: path.join(__dirname, 'control-preload.js'), contextIsolation: true },
  })
  // 大きさと場所を覚えておく（window.json）
  let saveTimer = null
  const remember = () => { if (SHOT) return; clearTimeout(saveTimer); saveTimer = setTimeout(() => { if (!controlWin.isDestroyed() && !controlWin.isMinimized()) lib.write('window.json', { ...lib.read('window.json', {}), control: controlWin.getBounds() }) }, 500) }
  controlWin.on('resize', remember)
  controlWin.on('move', remember)
  controlWin.setMenuBarVisibility(false)
  controlWin.loadFile(path.join(__dirname, 'control', 'index.html'))
  controlWin.once('ready-to-show', () => {
    controlWin.show()
    // 送り先が決まっている試行版で、まだ答えていない人には、参加するかを 1 回聞く
    const t = trialCfg()
    if (!SELFTEST && !SHOT && lib.sendable(t.uploadUrl) && t.consent == null && (c => c.setupDone || c.moodle?.calendarUrl || c.notion?.token)(lib.read('config.json', {}))) setTimeout(() => trialConsent().catch(() => {}), 800)
  })
  controlWin.on('close', e => {
    if (quitting) return
    e.preventDefault()
    controlWin.hide()
    // 窓を閉じても、あいまは動き続ける。Windows では初めて閉じたときに、どこにいるかを知らせる
    const w = lib.read('window.json', {})
    if (tray && !w.trayHint && !SELFTEST && !SHOT) {
      try { tray.displayBalloon({ title: 'あいまは動いています', content: 'AI の待ち時間を見張り続けます。開き直すときや終了するときは、画面右下のあいまのアイコンから。' }) } catch {}
      lib.write('window.json', { ...w, trayHint: true })
    }
  })
}

// ---------- 起動 ----------
app.setName('あいま')
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', (_e, argv) => {
  const url = argv.find(a => a.startsWith('moodlemobile://'))
  if (url) onLaunchUrl(url)
  else if (!SELFTEST) showControl()
})
app.on('open-url', (e, url) => { e.preventDefault(); if (url.startsWith('moodlemobile://')) onLaunchUrl(url) })
app.on('activate', () => { if (!SELFTEST) showControl() })
app.on('before-quit', () => { quitting = true; timers.forEach(clearInterval) })
app.on('will-quit', () => { globalShortcut.unregisterAll(); if (lib && !SELFTEST && !SHOT) lib.logEvent('quit') })
app.on('window-all-closed', () => app.quit())

app.whenReady().then(async () => {
  await load()
  if (process.platform === 'darwin') {
    app.dock?.setIcon(path.join(__dirname, 'assets', 'icon.png'))
    app.dock?.setMenu(Menu.buildFromTemplate([
      { label: 'ボードを試す', click: () => uiAct('try') },
      { label: '止める・再開する', click: () => uiAct('pause') },
    ]))
  } else {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png')).resize({ width: 16, height: 16 }))
    tray.setToolTip('あいま(AI-ma)')
    tray.on('click', showControl)
    // Windows・Linux では Dock の代わりに、タスクトレイのアイコンの右クリックで操作する
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'あいまを開く', click: showControl },
      { label: 'ボードを試す', click: () => uiAct('try') },
      { label: '止める・再開する', click: () => uiAct('pause') },
      { type: 'separator' },
      { label: '終了する', click: () => app.quit() },
    ]))
  }
  ipcMain.on('card:act', (_e, name) => cardAct(name))
  ipcMain.on('card:hover', (_e, on) => { if (!cardWin?.isDestroyed()) cardWin.setIgnoreMouseEvents(!on, { forward: true }) })
  ipcMain.on('card:moveBy', (_e, dx, dy) => {
    if (!cardWin || cardWin.isDestroyed() || !Number.isFinite(dx) || !Number.isFinite(dy)) return
    const [x, y] = cardWin.getPosition()
    cardWin.setPosition(Math.round(x + dx), Math.max(cardMinY(), Math.round(y + dy)))
  })
  ipcMain.on('card:pinned', () => {
    if (!cardWin || cardWin.isDestroyed()) return
    lib.logEvent('board-moved', {})
    refreshUi()
  })
  ipcMain.on('card:reattach', () => reattachBoard())
  ipcMain.handle('chat:state', () => chatPayload())
  ipcMain.on('chat:send', (_e, text) => chatSend(String(text ?? '').slice(0, 8000)))
  ipcMain.on('chat:stop', () => chatProc?.kill())
  ipcMain.on('chat:act', (_e, name) => chatAct(name))
  ipcMain.handle('ui:state', () => uiState())
  ipcMain.on('ui:act', (_e, name, arg) => uiAct(name, arg))
  ipcMain.handle('ui:ask', (_e, name, arg) => uiAsk(name, arg).catch(e => ({ ok: false, error: e.message })))
  if (!SELFTEST && !SHOT) { startWaitServer(); registerShortcut(); lib.logEvent('launch', { version: app.getVersion(), platform: process.platform }) }
  ipcMain.on('viewer:ready', () => { if (viewerWin?.pending) { viewerWin.webContents.send('viewer:show', viewerWin.pending); viewerWin.pending = null } })
  ipcMain.on('viewer:act', (_e, name) => {
    if (!viewing) return
    if (name === 'web' && viewing.url) openLink(viewing.url)
    else if (name === 'app') shell.openPath(viewing.path)
    else if (name === 'reveal') shell.showItemInFolder(viewing.path)
  })
  createCard()
  timers.push(watchSessions(SESSIONS_DIR, onEvent))
  if (SELFTEST) return cardWin.webContents.once('did-finish-load', () => setTimeout(selftest, 600))
  showControl()
  await refreshLms()
  if (SHOT) {
    controlWin.setSize(Number(process.env.AIMA_SHOT_W || 1240), Number(process.env.AIMA_SHOT_H || 860))
    return controlWin.webContents.once('did-finish-load', () => setTimeout(async () => {
      if (process.env.AIMA_SHOT_JS) await controlWin.webContents.executeJavaScript(process.env.AIMA_SHOT_JS)
      if (process.env.AIMA_SHOT_START) {
        // AIMA_SHOT_START=<課題の番号>：チャットと組んだ課題のステップをボードに出し、「始める」を押したのと同じ操作をする。
        // 課題の場所の窓・チャットの窓・ボードの状態を記録し、画面全体を保存する
        const tasks = tasksNow()
        const t = activeTasks(tasks)[Number(process.env.AIMA_SHOT_START)]
        tasks.find(x => x.id === t.id).chatOn = true
        save(tasks)
        const s = t.steps.find(x => x.status !== 'done')
        shown = { taskId: t.id, stepId: s.id, mode: 'offer', reason: '' }
        showCard()
        await new Promise(r => setTimeout(r, 1500))
        cardAct('start')
        await new Promise(r => setTimeout(r, 4000))
        const b = w => (w && !w.isDestroyed() && w.isVisible() ? w.getBounds() : null)
        log('始める', JSON.stringify({ step: s.title, viewer: b(viewerWin), chat: b(chatWin), board: b(cardWin), shown: !!shown, status: tasksNow().find(x => x.id === t.id).steps.find(x => x.id === s.id).status }))
        if (chatWin) fs.writeFileSync(SHOT, (await chatWin.webContents.capturePage()).toPNG())
        if (viewerWin) fs.writeFileSync(SHOT.replace(/\.png$/, '-viewer.png'), (await viewerWin.webContents.capturePage()).toPNG())
        return app.quit()
      }
      if (process.env.AIMA_SHOT_CHAT) {
        // AIMA_SHOT_CHAT=<課題の番号> でその課題のチャットを開き、AIMA_SHOT_SAY があれば送って返事を待ち、チャットの画面を保存する
        const t = activeTasks(tasksNow())[Number(process.env.AIMA_SHOT_CHAT)]
        openChat(t.id)
        await new Promise(r => chatWin.webContents.once('did-finish-load', r))
        if (process.env.AIMA_SHOT_SAY) { chatSend(process.env.AIMA_SHOT_SAY); for (let i = 0; i < 360 && chatProc; i++) await new Promise(r => setTimeout(r, 500)) }
        await new Promise(r => setTimeout(r, 1000))
        log('チャット', JSON.stringify(chatOf(t.id).messages.map(m => ({ role: m.role, chars: m.text.length, tools: m.tools, error: m.error }))))
        fs.writeFileSync(SHOT, (await chatWin.webContents.capturePage()).toPNG())
        return app.quit()
      }
      if (process.env.AIMA_SHOT_VIEW) {
        // 最初に見つかった PDF の資料を専用ウインドウで開き、その画像を保存する
        const task = tasksNow().find(t => (t.materials ?? []).some(m => /\.pdf$/i.test(m.path ?? '')))
        openViewer(task, task.materials.find(m => /\.pdf$/i.test(m.path)), process.env.AIMA_SHOT_VIEW)
        await new Promise(r => setTimeout(r, 3500))
        fs.writeFileSync(SHOT, (await viewerWin.webContents.capturePage()).toPNG())
        return app.quit()
      }
      await new Promise(r => setTimeout(r, 400))
      fs.writeFileSync(SHOT, (await controlWin.webContents.capturePage()).toPNG())
      app.quit()
    }, 900))
  }
  if (lms.setup || notionState.setup) sync()
  timers.push(setInterval(sync, SYNC_EVERY_MS))
  refreshWeather()
  timers.push(setInterval(refreshWeather, 30 * 60e3))
  if (!SELFTEST && !SHOT) { checkUpdate(); timers.push(setInterval(checkUpdate, 24 * 3600e3)) }
  // 試行：同意した人の記録を、起動の少しあとと 3 時間ごとに見て、前に送ってから 20 時間たっていれば送る
  if (!SELFTEST && !SHOT) { setTimeout(trialAutoSend, 2 * 60e3); timers.push(setInterval(trialAutoSend, 3 * 3600e3)) }
})

// ---------- 自己テスト（npm run selftest） ----------
async function selftest() {
  const outDir = SELFTEST.includes('=') ? SELFTEST.split('=')[1] : os.tmpdir()
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const results = []
  const check = (name, ok, detail = '') => { results.push(ok); log(ok ? '合格' : '不合格', name, typeof detail === 'string' ? detail : JSON.stringify(detail)) }
  const shot = async name => { const f = path.join(outDir, name); fs.writeFileSync(f, (await cardWin.webContents.capturePage()).toPNG()); return f }
  const text = () => cardWin.webContents.executeJavaScript("document.getElementById('board').innerText")
  const session = status => fs.writeFileSync(path.join(SESSIONS_DIR, '1.json'), JSON.stringify({ pid: 1, sessionId: 's1', kind: 'interactive', name: 'テスト', status }))
  const events = () => lib.readEvents().map(e => e.type)
  try {
    const due = new Date(Date.now() + 2 * 86400e3).toISOString()
    const tasks = [{ id: 'moodle:1@x', source: 'moodle-ical', kind: 'due', title: 'Lecture 6 Assignment', courseName: 'スマート製造 / Smart Production', due, url: 'https://example.org/forum', posted: true, related: [{ type: 'mediasite', name: 'Lec6_Part1', url: 'https://example.org/v' }] }]
    await lib.makePlan(tasks[0], { provider: 'rules' })
    save(tasks)
    session('idle'); await wait(900)

    session('busy'); await wait(1800)
    let t = await text()
    check('送信するとボードが出て、待ち時間向きの最初のステップが載る', cardWin.isVisible() && /ほかの人の投稿を2件読み/.test(t) && /始める/.test(t), t.replace(/\n/g, ' / '))
    check('出した画面', true, await shot('aima-offer.png'))

    cardAct('other'); await wait(600)
    t = await text()
    check('「別の」で次の候補に替わる（なければしまう）', !shown || !/ほかの人の投稿を2件読み/.test(t), shown ? t.replace(/\n/g, ' / ') : 'しまった')
    skip = []; if (!shown) offer(); await wait(1200)

    cardAct('start'); await wait(900)
    t = await text()
    check('「始める」で進行中になり、完了ボタンに替わる', shown?.mode === 'doing' && /進行中/.test(t) && /完了/.test(t) && tasksNow()[0].steps.find(s => s.status === 'doing'))

    session('idle'); await wait(1200)
    t = await text()
    check('進行中に回答が届くと、しまわずに知らせる', cardWin.isVisible() && /AIの回答が届きました/.test(t))
    check('届いたときの画面', true, await shot('aima-arrived.png'))

    cardAct('done'); await wait(1200)
    const done = tasksNow()[0].steps.find(s => /ほかの人の投稿/.test(s.title))
    check('「完了」で済みになり、かかった時間が残り、ボードがしまわれる', done.status === 'done' && done.actualSec >= 1 && !cardWin.isVisible(), { actualSec: done.actualSec })

    session('busy'); await wait(1500)
    check('次の送信では、次のステップが出る', /コメントを書いて投稿する/.test(await text()))
    session('idle'); await wait(1500)
    check('始めていない提案は、回答が届くとしまう', !cardWin.isVisible())

    const ev = events()
    check('記録に、送信・提示・開始・到着・完了・見送りが残る', ['submit', 'shown', 'start', 'arrival', 'done', 'timeout'].every(x => ev.includes(x)), ev.join(','))
    const m = lib.metrics(lib.readEvents())
    check('指標が計算できる', m.shown >= 2 && m.started === 1 && m.done === 1, m)

    // 試行の記録：書き出しには課題名もステップ名も入らず、記録だけの週はボードを出さない
    const exp = JSON.stringify(trialExport())
    check('書き出しに課題名・ステップ名・もとの番号が入らない', /"claude-code:1"/.test(exp) && /"task":"t1"/.test(exp) && !/Lecture|投稿|moodle|Smart|スマート/.test(exp), exp.slice(0, 200))
    lib.write('trial.json', { ...lib.read('trial.json', {}), boardFrom: new Date(Date.now() + 86400e3).toISOString() })
    session('busy'); await wait(900)
    const quiet = lib.readEvents().at(-1)
    check('記録だけの週は、送信してもボードを出さず、記録だけ残す', !cardWin.isVisible() && !shown && quiet.type === 'submit' && quiet.board === false, quiet)
    session('idle'); await wait(900)
    // 待ち時間の過ごし方の質問：返事が届いたときに出て、押した答えだけが残る
    lib.write('trial.json', { ...lib.read('trial.json', {}), ask: true, askMinWaitSec: 0 })
    session('busy'); await wait(900); session('idle'); await wait(1600)
    t = await text()
    check('返事が届くと、待ち時間の過ごし方を聞く', shown?.mode === 'ask' && cardWin.isVisible() && /何をしていましたか/.test(t) && /課題・勉強/.test(t), t.replace(/\n/g, ' / '))
    check('質問の画面', true, await shot('aima-ask.png'))
    await cardWin.webContents.executeJavaScript(`document.querySelector('[data-act="ans:task"]').click()`); await wait(300)
    const last2 = lib.readEvents().slice(-2)
    check('答えは選んだ記号だけが残り、ボードはしまわれる', !shown && last2[0].type === 'ask' && last2[1].type === 'answer' && last2[1].choice === 'task', last2)
    session('busy'); await wait(900); session('idle'); await wait(1200)
    check('続けては聞かない（前の質問から間をあける）', !shown && lib.readEvents().filter(e => e.type === 'ask').length === 1)
    const exp2 = JSON.stringify(lib.exportEvents(lib.readEvents()))
    check('書き出しに、質問と答え・締切までの時間が入る', /"type":"ask"/.test(exp2) && /"choice":"task"/.test(exp2) && /"dueInH":\d+/.test(exp2) && /"taskDone":false/.test(exp2))
    lib.write('trial.json', { ...lib.read('trial.json', {}), boardFrom: null, ask: false })
    await wait(900)
    // 自動で送る：同意した人だけ。送る中身に課題名は入らない。同じ日に 2 回は送らない
    let got = []
    const srv = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d }); req.on('end', () => { got.push(b); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true}') }) })
    await new Promise(r => srv.listen(0, '127.0.0.1', r))
    const setTrial = patch => lib.write('trial.json', { ...lib.read('trial.json', {}), ...patch })
    setTrial({ uploadUrl: `http://127.0.0.1:${srv.address().port}/`, consent: false })
    await trialAutoSend()
    check('同意していない人の記録は送らない', got.length === 0 && boardOn())
    setTrial({ consent: true })
    const sent = await trialAutoSend()
    const body = got[0] ?? ''
    check('同意した人の記録は自動で送り、課題名は入らない', sent.ok && /"format":"aima-trial-1"/.test(body) && /"type":"answer"/.test(body) && !/Lecture|投稿|moodle|スマート/.test(body) && !!lib.read('trial.json', {}).lastSentAt, body.slice(0, 120))
    await trialAutoSend()
    check('前に送ってから 20 時間たつまでは、もう一度は送らない', got.length === 1)
    srv.close()
    setTrial({ uploadUrl: null, consent: undefined })

    // つかんで強く引くと紐がちぎれ、運んだ場所に留まる。次に出すときもそこに出る
    // ボードが降りてきて止まるまで待ってから引く（出した直後は描画が間引かれることがある）
    session('busy'); await wait(3000)
    const before = cardWin.getPosition()
    // 掴む点は、ウインドウの中の座標（clientX/Y）で渡す。板は左右 90px の余白の内側、上から 58px
    const ptr = (type, x, y, cx = 260, cy = 150) => `document.getElementById('board').dispatchEvent(new PointerEvent('${type}', { bubbles: true, pointerId: 7, button: 0, screenX: ${x}, screenY: ${y}, clientX: ${cx}, clientY: ${cy} }))`
    const bs = () => cardWin.webContents.executeJavaScript('__board()')
    // 掴んだ場所で傾き方が変わる：右下を掴んで下へ引くと右が下がり、左下なら左が下がる
    await cardWin.webContents.executeJavaScript(ptr('pointerdown', 500, 300, 400, 250)); await wait(50)
    await cardWin.webContents.executeJavaScript(ptr('pointermove', 500, 380, 400, 250)); await wait(500)
    const right = await bs()
    check('掴んだ場所の画面（右下を下へ）', true, await shot('aima-pull-right.png'))
    await cardWin.webContents.executeJavaScript(ptr('pointerup', 500, 380)); await wait(200)
    await cardWin.webContents.executeJavaScript(ptr('pointerdown', 500, 300, 120, 250)); await wait(50)
    await cardWin.webContents.executeJavaScript(ptr('pointermove', 500, 380, 120, 250)); await wait(500)
    const left = await bs()
    check('掴んだ場所の画面（左下を下へ）', true, await shot('aima-pull-left.png'))
    await cardWin.webContents.executeJavaScript(ptr('pointerup', 500, 380)); await wait(200)
    check('掴んだ場所で傾き方が変わり、引くと板が少し伸びる', right.phi > 0.05 && left.phi < -0.05 && right.ey > 0.01 && right.s > 10 && right.mode === 'pull', { right: right.phi, left: left.phi, stretch: right.s, elastic: right.ey })
    await cardWin.webContents.executeJavaScript(ptr('pointerdown', 500, 300, 260, 250)); await wait(50)
    await cardWin.webContents.executeJavaScript(ptr('pointermove', 570, 300, 260, 250)); await wait(400)
    await cardWin.webContents.executeJavaScript(ptr('pointerup', 570, 300)); await wait(3500)
    const calm = await bs()
    check('離すと3秒半で揺れがほぼ収まる', calm.mode === 'hang' && Math.abs(calm.th) < 0.01 && Math.abs(calm.phi) < 0.01 && Math.abs(calm.ex) < 0.002, calm)
    await cardWin.webContents.executeJavaScript(ptr('pointerdown', 500, 300)); await wait(100)
    await cardWin.webContents.executeJavaScript(ptr('pointermove', 560, 360)); await wait(100)
    const pulling = await cardWin.webContents.executeJavaScript('__board()')
    await cardWin.webContents.executeJavaScript(ptr('pointermove', 400, 480)); await wait(150)
    const torn = await cardWin.webContents.executeJavaScript('__board()')
    await cardWin.webContents.executeJavaScript(ptr('pointermove', 340, 500)); await wait(30)
    await cardWin.webContents.executeJavaScript(ptr('pointermove', 300, 520)); await wait(30)
    const moving = await bs()
    await wait(300)
    await cardWin.webContents.executeJavaScript(ptr('pointerup', 300, 520)); await wait(400)
    const after = cardWin.getPosition()
    check('引っ張ると紐が伸び、強く引くとちぎれて運べる', pulling.mode === 'pull' && torn.torn && after[0] < before[0] - 100, { pulling: pulling.mode, torn: torn.torn, before, after })
    check('運んでいる間の傾きは小さい（4°未満）', moving.mode === 'free' && Math.abs(moving.phi) < 0.07, moving.phi)
    check('ちぎれたあと板が手に追いつく', Math.abs(after[0] - (before[0] - 200)) <= 6 && Math.abs(after[1] - (before[1] + 220)) <= 6, { before, after })
    await cardWin.webContents.executeJavaScript(ptr('pointerdown', 300, 520)); await wait(50)
    await cardWin.webContents.executeJavaScript(ptr('pointermove', 300, -2000)); await wait(600)
    const high = cardWin.getPosition()
    await cardWin.webContents.executeJavaScript(ptr('pointerup', 300, -2000)); await wait(300)
    check('上へ運ぶと、板の上辺が画面のいちばん上まで行って止まる', high[1] === cardMinY(), { high, min: cardMinY(), workAreaTop: screen.getPrimaryDisplay().workArea.y })
    cardWin.setPosition(after[0], after[1])
    check('運んだ場所は覚えない', boardCfg().pos == null, boardCfg())
    check('ちぎったあとの画面', true, await shot('aima-torn.png'))
    session('idle'); await wait(1500); session('busy'); await wait(1500)
    const again = await bs()
    check('次に出すときは、運んだ場所でなく右上に紐でぶら下がって出る', cardWin.isVisible() && JSON.stringify(cardWin.getPosition()) === JSON.stringify([defaultBounds().x, defaultBounds().y]) && again.mode === 'hang' && !again.torn, { pos: cardWin.getPosition(), mode: again.mode })
    check('右上に出た画面', true, await shot('aima-reshow.png'))
    cardWin.setPosition(after[0], after[1]); reattachBoard(); await wait(300)
    check('テープをダブルクリックすると、紐で右上に戻る', cardWin.getPosition()[0] > after[0] && (await cardWin.webContents.executeJavaScript('__board()')).mode === 'hang')
    const b = await cardWin.webContents.executeJavaScript('__board()')
    check('季節の見た目が付く', new RegExp(`s-${lib.weather.seasonOf()}`).test(b.cls) && b.wx.length > 0, b)
    // 季節と天気の見た目を、並べて確かめるための画像
    const themes = [['spring', 'clear', false, '春・晴れ・18℃'], ['summer', 'clear', true, '夏・晴れ・26℃'], ['autumn', 'cloudy', false, '秋・くもり・14℃'], ['autumn', 'rain', false, '秋・雨・12℃'], ['winter', 'snow', false, '冬・雪・-1℃'], ['winter', 'thunder', true, '冬・雷・3℃']]
    for (const [i, [season, weather, night, label]] of themes.entries()) {
      cardWin.webContents.send('card:show', { ...cardPayload(tasksNow()), theme: { season, weather, night, label, phase: night ? 'night' : i === 2 ? 'dusk' : 'day' } })
      await wait(900)
      await shot(`aima-theme-${i}.png`)
    }
    session('idle'); await wait(1500)

    paused = true; session('busy'); await wait(1300)
    check('止めている間は出さない', !cardWin.isVisible())

    // はじめの設定：貼ったカレンダー URL が、「確かめています…」の描き直しで消えずに、確かめる処理まで届く。
    // （以前は描き直しで欄が空になり、正しい URL でも「URL として読めません」と出ていた）
    showControl()
    await new Promise(r => controlWin.webContents.once('did-finish-load', r))
    await wait(800)
    const su1 = await controlWin.webContents.executeJavaScript(`(async () => {
      openSetup('sources'); await new Promise(r => setTimeout(r, 600))
      document.getElementById('su-lms-url').value = 'https://lms.example.invalid/calendar/export_execute.php?userid=1&authtoken=abc'
      document.querySelector('[data-su=lms-url]').click()
      for (let i = 0; i < 40 && !su.msg['lms-url']; i++) await new Promise(r => setTimeout(r, 200))
      return { msg: su.msg['lms-url'], left: document.getElementById('su-lms-url').value.length }
    })()`)
    check('はじめの設定：貼ったカレンダー URL が、確かめる処理まで届く', !!su1.msg && !/読めません/.test(su1.msg.text) && su1.left > 0, su1)
  } catch (e) { check('例外なく終わる', false, String(e?.stack || e)) }
  log(`自己テスト：${results.filter(Boolean).length} / ${results.length} 合格`)
  fs.rmSync(SESSIONS_DIR, { recursive: true, force: true })
  fs.rmSync(process.env.AIMA_HOME, { recursive: true, force: true })
  process.exitCode = results.every(Boolean) ? 0 : 1
  app.quit()
}
