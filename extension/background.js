// ページからの合図を、このPCのあいまアプリ（127.0.0.1:47815）に渡す。アプリが動いていなければ何もしない。
const APP = 'http://127.0.0.1:47815'
async function post(body) {
  try { await fetch(`${APP}/event`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-aima': '1' }, body: JSON.stringify(body) }) } catch {}
}
chrome.runtime.onMessage.addListener((m, sender) => {
  if (!m || !['submit', 'complete', 'hello'].includes(m.type)) return
  // 質問の文字数（数）と添付の有無（あり・なし）だけを足す。ほかのものは渡さない
  const extra = m.type === 'submit' ? { ...(Number.isInteger(m.chars) && { chars: m.chars }), ...(typeof m.attach === 'boolean' && { attach: m.attach }) } : {}
  post({ type: m.type, site: m.site, tab: sender.tab?.id ?? 0, ...extra })
})
chrome.runtime.onInstalled.addListener(() => post({ type: 'hello', site: 'extension', tab: 0 }))
chrome.runtime.onStartup.addListener(() => post({ type: 'hello', site: 'extension', tab: 0 }))
