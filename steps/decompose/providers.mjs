// 分解に使う AI をまとめて扱う。どれを使うかは、このPCで使えるものから自動で選ぶ（設定で決め打ちもできる）。
//
//   CLI（月額プランや無料のログインで動く。API キー不要）
//     claude-cli  … Claude Code（Claude の Pro / Max。Claude デスクトップアプリに同梱のものも使う）
//     codex-cli   … Codex CLI（ChatGPT のプランでログイン）
//     gemini-cli  … Gemini CLI（Google アカウントでログイン。無料枠あり）
//   API キー（キーを貼るだけで動く）
//     gemini-api    … Google AI Studio のキー（無料枠あり）
//     openai-api    … OpenAI のキー（従量課金）
//     anthropic-api … Anthropic のキー（従量課金。anthropic-api.mjs）
//   どれも使えないときは、決まった手順（rules）で分ける。
//
// CLI は資料のフォルダを読むだけにして、書き込みや実行はさせない。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findClaude, runClaude, spawnBin } from './claude-cli.mjs'

export const PROVIDERS = {
  'claude-cli': { name: 'Claude Code', kind: 'cli', plan: 'Claude の Pro / Max / Team' },
  'codex-cli': { name: 'Codex（ChatGPT）', kind: 'cli', plan: 'ChatGPT のプラン' },
  'gemini-cli': { name: 'Gemini CLI', kind: 'cli', plan: 'Google アカウント（無料枠あり）' },
  'gemini-api': { name: 'Gemini API', kind: 'key', plan: 'Google AI Studio のキー（無料枠あり）', keyUrl: 'https://aistudio.google.com/apikey' },
  'openai-api': { name: 'OpenAI API', kind: 'key', plan: 'OpenAI のキー（従量課金）', keyUrl: 'https://platform.openai.com/api-keys' },
  'anthropic-api': { name: 'Claude API', kind: 'key', plan: 'Anthropic のキー（従量課金）', keyUrl: 'https://platform.claude.com/settings/keys' },
}
// 自動で選ぶときの順番：月額・無料で使えるものを先に、従量課金のキーを後に
export const AUTO_ORDER = ['claude-cli', 'codex-cli', 'gemini-cli', 'gemini-api', 'anthropic-api', 'openai-api']

// Finder やスタートメニューから開いたアプリは PATH が短いので、よくある置き場所を足して探す
const HOME = os.homedir()
const EXTRA_DIRS = process.platform === 'win32'
  ? [process.env.APPDATA && path.join(process.env.APPDATA, 'npm'), path.join(HOME, '.local', 'bin'), path.join(HOME, '.volta', 'bin'), process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'nodejs')].filter(Boolean)
  : ['/opt/homebrew/bin', '/usr/local/bin', path.join(HOME, '.local/bin'), path.join(HOME, '.npm-global/bin'), path.join(HOME, '.volta/bin'), path.join(HOME, 'bin')]
function nvmDirs() {
  const root = path.join(HOME, '.nvm/versions/node')
  try { return fs.readdirSync(root).map(v => path.join(root, v, 'bin')) } catch { return [] }
}
export const searchPath = () => [...new Set([...(process.env.PATH ?? '').split(path.delimiter), ...EXTRA_DIRS, ...nvmDirs()].filter(Boolean))]
export function findBin(name) {
  const names = process.platform === 'win32' ? [`${name}.exe`, `${name}.cmd`] : [name]
  for (const dir of searchPath()) for (const n of names) {
    const bin = path.join(dir, n)
    if (fs.existsSync(bin)) return bin
  }
  return null
}
// 子プロセスに渡す環境変数。Windows では Path の大文字小文字が揺れるので、まとめて1つにする
const childEnv = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|ANTHROPIC)/.test(k) && !/^path$/i.test(k))), PATH: searchPath().join(path.delimiter) })

// このPCで使えそうなものを調べる。ログイン済みかどうかは、各 CLI の保存場所で見る（中身は読まない）
export function detect(keys = {}) {
  const exists = p => { try { return fs.existsSync(p) } catch { return false } }
  const claude = findClaude(), codex = findBin('codex'), gemini = findBin('gemini')
  return {
    'claude-cli': { found: !!claude, loggedIn: null, bin: claude },
    'codex-cli': { found: !!codex, loggedIn: exists(path.join(HOME, '.codex/auth.json')), bin: codex },
    'gemini-cli': { found: !!gemini, loggedIn: exists(path.join(HOME, '.gemini/oauth_creds.json')) || exists(path.join(HOME, '.gemini/google_accounts.json')), bin: gemini },
    'gemini-api': { found: !!keys.gemini },
    'openai-api': { found: !!keys.openai },
    'anthropic-api': { found: !!keys.anthropic },
  }
}

// 子プロセスで CLI を1回動かす
function run(bin, args, { input, timeoutMs = 180_000, label, loginHint }) {
  return new Promise((resolve, reject) => {
    const child = spawnBin(bin, args, { env: childEnv(), cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', err = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error(`${label} の応答が時間内に返りませんでした`)) }, timeoutMs)
    child.stdout.on('data', d => { out += d })
    child.stderr.on('data', d => { err += d })
    child.on('error', e => { clearTimeout(timer); reject(e) })
    child.on('close', code => {
      clearTimeout(timer)
      if (loginHint.test(out + err)) return reject(Object.assign(new Error(`${label} にログインしていません`), { code: 'not-logged-in' }))
      if (code !== 0) return reject(new Error(`${label} が失敗しました：${(err || out).trim().slice(-200)}`))
      resolve(out)
    })
    child.stdin.end(input ?? '')
  })
}

export async function runCodex(prompt, { dirs = [], bin = findBin('codex') } = {}) {
  if (!bin) throw Object.assign(new Error('Codex CLI が見つかりません'), { code: 'missing' })
  const outFile = path.join(os.tmpdir(), `aima-codex-${process.pid}-${Date.now()}.txt`)
  const args = ['exec', '--skip-git-repo-check', '--sandbox', 'read-only', '--color', 'never', '--output-last-message', outFile, ...dirs.flatMap(d => ['--add-dir', d]), '-']
  try {
    const out = await run(bin, args, { input: prompt, label: 'Codex', loginHint: /not logged in|please (log ?in|login)|codex login/i })
    try { return fs.readFileSync(outFile, 'utf8') || out } catch { return out }
  } finally { fs.rm(outFile, { force: true }, () => {}) }
}

export function runGeminiCli(prompt, { dirs = [], bin = findBin('gemini') } = {}) {
  if (!bin) return Promise.reject(Object.assign(new Error('Gemini CLI が見つかりません'), { code: 'missing' }))
  const args = dirs.length ? ['--include-directories', dirs.join(',')] : []
  return run(bin, args, { input: prompt, label: 'Gemini CLI', loginHint: /please (set an )?auth|login required|not authenticated|GEMINI_API_KEY/i })
}

// 資料の PDF を API に添付する。大きすぎるものは送らない（1つ 15MB・合わせて 3 つまで）
export function attachments(task) {
  return (task.materials ?? []).filter(m => /\.pdf$/i.test(m.path ?? '') && !task.noAI)
    .map(m => { try { const st = fs.statSync(m.path); return st.size <= 15e6 ? { name: m.filename ?? path.basename(m.path), data: fs.readFileSync(m.path).toString('base64') } : null } catch { return null } })
    .filter(Boolean).slice(0, 3)
}

// Gemini API（AI Studio のキー）。無料枠で使える Flash を使う
export async function runGeminiApi(prompt, { key, files = [], fetchImpl = fetch, model = 'gemini-flash-latest' } = {}) {
  const body = { contents: [{ role: 'user', parts: [...files.map(f => ({ inline_data: { mime_type: 'application/pdf', data: f.data } })), { text: prompt }] }] }
  const r = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (r.status === 400 && /API key/i.test(j.error?.message ?? '') || r.status === 401 || r.status === 403) throw Object.assign(new Error('Gemini の API キーが使えません。キーを確かめてください'), { code: 'bad-key' })
  if (r.status === 429) throw Object.assign(new Error('Gemini の無料枠の上限に達しました。しばらく待つと戻ります'), { code: 'quota' })
  if (!r.ok) throw new Error(`Gemini API が失敗しました（${r.status}）：${j.error?.message ?? ''}`.slice(0, 240))
  return (j.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('')
}

// OpenAI API（Responses API）。PDF はファイルとして添付する
export async function runOpenAiApi(prompt, { key, files = [], fetchImpl = fetch, model = 'gpt-5-mini' } = {}) {
  const content = [...files.map(f => ({ type: 'input_file', filename: f.name, file_data: `data:application/pdf;base64,${f.data}` })), { type: 'input_text', text: prompt }]
  const r = await fetchImpl('https://api.openai.com/v1/responses', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model, input: [{ role: 'user', content }] }) })
  const j = await r.json().catch(() => ({}))
  if (r.status === 401) throw Object.assign(new Error('OpenAI の API キーが使えません。キーを確かめてください'), { code: 'bad-key' })
  if (r.status === 429) throw Object.assign(new Error('OpenAI の利用上限か残高不足です'), { code: 'quota' })
  if (!r.ok) throw new Error(`OpenAI API が失敗しました（${r.status}）：${j.error?.message ?? ''}`.slice(0, 240))
  return j.output_text ?? (j.output ?? []).flatMap(o => o.content ?? []).map(c => c.text ?? '').join('')
}

export const runClaudeCli = runClaude
