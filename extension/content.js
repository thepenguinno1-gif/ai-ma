// ChatGPT・Claude・Gemini のページで、AI が答えを書いている間かどうかを見る。
// 見るのは「停止ボタンがあるか」「書いている途中の印があるか」と、送った質問の文字数・添付の有無だけ。
// 文字数はこのページの中で数え、数だけを送る。質問や返事の文章は、送らないし、どこにも残さない。
const SITE = /claude\.ai$/.test(location.hostname) ? 'claude' : /gemini\.google\.com$/.test(location.hostname) ? 'gemini' : 'chatgpt'
const STOP_LABEL = /^(stop|停止|中止)|stop (generating|streaming|response)|(生成|応答|回答)を(停止|中止)/i

function visible(el) { return !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length)) }

function generating() {
  // ChatGPT：送信ボタンが停止ボタンに変わる
  if (visible(document.querySelector('[data-testid="stop-button"]'))) return true
  // Claude：書いている途中のメッセージに印が付く
  if (document.querySelector('[data-is-streaming="true"]')) return true
  // Gemini など：停止ボタン
  if (SITE === 'gemini' && visible(document.querySelector('button.send-button.stop, [data-mat-icon-name="stop"]'))) return true
  // どのサイトでも：「停止」と読み上げられるボタン
  for (const b of document.querySelectorAll('button[aria-label]')) if (STOP_LABEL.test(b.getAttribute('aria-label') ?? '') && visible(b)) return true
  return false
}

// ---------- 質問の文字数と添付の有無 ----------
// 入力欄の文字数は、送る操作（Enter か、ボタンを押す）の瞬間に数える。持っておくのは数だけ。
// 添付は、ファイルを選ぶ・落とす・貼る操作があったかどうかで見る。ファイルの名前も中身も見ない。
const FRESH_MS = 30_000
let box = null, draft = null, attached = false
const isBox = el => !!el && (el.tagName === 'TEXTAREA' || el.isContentEditable)
const boxOf = t => (t?.tagName === 'TEXTAREA' ? t : t?.closest?.('[contenteditable="true"], [contenteditable=""]') ?? null)
function count() {
  if (!box?.isConnected) return
  const n = (box.tagName === 'TEXTAREA' ? box.value : box.innerText ?? '').trim().length
  if (n > 0) draft = { chars: n, at: Date.now() }
}
const hasFiles = dt => !!dt && (dt.files?.length > 0 || [...(dt.types ?? [])].includes('Files'))
addEventListener('input', e => { const b = boxOf(e.target); if (isBox(b)) box = b }, true)
addEventListener('focusin', e => { const b = boxOf(e.target); if (isBox(b)) box = b }, true)
addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) count() }, true)
addEventListener('pointerdown', count, true)
addEventListener('change', e => { if (e.target?.type === 'file' && e.target.files?.length) attached = true }, true)
addEventListener('drop', e => { if (hasFiles(e.dataTransfer)) attached = true }, true)
addEventListener('paste', e => { if (hasFiles(e.clipboardData)) attached = true }, true)
// 送った直後にだけ使う。古い数や、数えられなかったときは、何も付けない
function detail() {
  const out = draft && Date.now() - draft.at < FRESH_MS ? { chars: draft.chars, attach: attached } : {}
  draft = null; attached = false
  return out
}

let state = false, settle = null
function send(type) { try { chrome.runtime.sendMessage({ type, site: SITE, ...(type === 'submit' ? detail() : {}) }) } catch {} }
function check() {
  const g = generating()
  if (g && !state) { clearTimeout(settle); settle = null; state = true; send('submit') }
  // 停止ボタンは一瞬だけ消えることがあるので、1.5秒消えたままなら書き終えたとみなす
  else if (!g && state && !settle) settle = setTimeout(() => { settle = null; if (!generating()) { state = false; send('complete') } }, 1500)
  else if (g && settle) { clearTimeout(settle); settle = null }
}
let pending = null
new MutationObserver(() => { if (!pending) pending = setTimeout(() => { pending = null; check() }, 200) })
  .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label', 'data-is-streaming', 'data-testid', 'class'] })
setInterval(check, 2000)
send('hello')
