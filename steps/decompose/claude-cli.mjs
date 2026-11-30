// このPCに入っている Claude Code を、裏で1回だけ呼ぶ。資料のフォルダだけを読ませ、書き込みや実行はさせない。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

// 決まった深さまでフォルダをたどり、名前の合うファイルのうちいちばん新しいものを返す
function newestFile(root, name, depth = 4) {
  let best = null
  const walk = (dir, d) => {
    let ents
    try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      const p = path.join(dir, e.name)
      if (e.isFile() && e.name.toLowerCase() === name) { const t = fs.statSync(p).mtimeMs; if (!best || t > best.t) best = { p, t } }
      else if (e.isDirectory() && d > 0) walk(p, d - 1)
    }
  }
  walk(root, depth)
  return best?.p ?? null
}

// Claude デスクトップアプリに同梱の実行ファイルか、PATH 上の claude を探す（Mac と Windows）
export function findClaude() {
  if (process.env.AIMA_CLAUDE) return process.env.AIMA_CLAUDE
  if (process.platform === 'win32') {
    // ストア版などのデスクトップアプリは %LOCALAPPDATA%\Claude-Data\claude_<id>\claude-code に置く
    const data = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Claude-Data') : null
    let stores = []
    try { stores = data ? fs.readdirSync(data).filter(n => n.startsWith('claude_')).map(n => path.join(data, n, 'claude-code')) : [] } catch {}
    const roots = [process.env.APPDATA, process.env.LOCALAPPDATA].filter(Boolean).flatMap(r => [path.join(r, 'Claude', 'claude-code'), path.join(r, 'AnthropicClaude')]).concat(stores)
    for (const r of roots) { const f = newestFile(r, 'claude.exe'); if (f) return f }
    const local = path.join(os.homedir(), '.local', 'bin', 'claude.exe')
    if (fs.existsSync(local)) return local
  } else {
    const root = path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code')
    try {
      const found = []
      for (const v of fs.readdirSync(root)) for (const h of fs.readdirSync(path.join(root, v))) {
        const bin = path.join(root, v, h, 'claude.app', 'Contents', 'MacOS', 'claude')
        if (fs.existsSync(bin)) found.push([v.split('.').map(Number), bin])
      }
      found.sort((a, b) => { for (let i = 0; i < 3; i++) if (a[0][i] !== b[0][i]) return b[0][i] - a[0][i]; return 0 })
      if (found[0]) return found[0][1]
    } catch {}
  }
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude']
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) for (const n of names) {
    const bin = path.join(dir, n)
    if (fs.existsSync(bin)) return bin
  }
  return null
}

// 実行ファイルを動かす。Windows の .cmd（npm で入れた CLI）は、シェルを通さないと動かせないので、引数を囲んで渡す
export function spawnBin(bin, args, opts) {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin)) {
    const q = s => (/[\s"&|<>^()]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s))
    return spawn([q(bin), ...args.map(q)].join(' '), [], { ...opts, shell: true, windowsHide: true })
  }
  return spawn(bin, args, { ...opts, windowsHide: true })
}

// デスクトップアプリから受け継いだ環境変数があると、別のセッションの子として動こうとするので外す
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/.test(k)))

// ログインしているかを Claude Code 自身に聞く（claude auth status）。true / false、分からなければ null
export function claudeLoggedIn(bin = findClaude(), timeoutMs = 20_000) {
  return new Promise(resolve => {
    if (!bin) return resolve(null)
    let out = ''
    let child
    try { child = spawnBin(bin, ['auth', 'status', '--json'], { env: cleanEnv(), cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] }) } catch { return resolve(null) }
    const timer = setTimeout(() => { child.kill(); resolve(null) }, timeoutMs)
    child.stdout.on('data', d => { out += d })
    child.on('error', () => { clearTimeout(timer); resolve(null) })
    child.on('close', () => {
      clearTimeout(timer)
      try { const v = JSON.parse(out.slice(out.indexOf('{'))).loggedIn; resolve(typeof v === 'boolean' ? v : null) } catch { resolve(null) }
    })
  })
}

// ブラウザでログインしてもらう（claude auth login）。Claude のプランのアカウントで入る
export function claudeLogin(bin = findClaude()) {
  if (!bin) throw Object.assign(new Error('Claude Code が見つかりません'), { code: 'no-claude' })
  return spawnBin(bin, ['auth', 'login', '--claudeai'], { env: cleanEnv(), cwd: os.tmpdir(), stdio: 'ignore' })
}

export function runClaude(prompt, { dirs = [], timeoutMs = 180_000, bin = findClaude() } = {}) {
  return new Promise((resolve, reject) => {
    if (!bin) return reject(Object.assign(new Error('Claude Code が見つかりません'), { code: 'no-claude' }))
    const args = ['-p', '--model', 'sonnet', '--allowedTools', 'Read', ...dirs.flatMap(d => ['--add-dir', d])]
    const child = spawnBin(bin, args, { env: cleanEnv(), cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', err = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error('Claude Code の応答が時間内に返りませんでした')) }, timeoutMs)
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { err += d })
    child.on('error', e => { clearTimeout(timer); reject(e) })
    child.on('close', code => {
      clearTimeout(timer)
      if (/Not logged in|Please run \/login/i.test(out + err)) return reject(Object.assign(new Error('Claude Code にログインしていません'), { code: 'not-logged-in' }))
      if (code !== 0) return reject(new Error(`Claude Code が失敗しました：${(err || out).trim().slice(0, 200)}`))
      resolve(out)
    })
    child.stdin.end(prompt)
  })
}
