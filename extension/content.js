// ChatGPT・Claude・Gemini のページで、AI が答えを書いている間かどうかを見る。
// 見るのは「停止ボタンがあるか」「書いている途中の印があるか」だけ。会話の文章は読まない。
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

let state = false, settle = null
function send(type) { try { chrome.runtime.sendMessage({ type, site: SITE }) } catch {} }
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
