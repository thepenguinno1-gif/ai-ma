// タスク専用の AI チャット（Claude Code）の画面。送った文章と返事を並べ、返事は書かれるそばから出す。
const $ = s => document.querySelector(s)
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
let st = null
let stick = true   // いちばん下を見ているときだけ、新しい返事に合わせて下へ送る

// 返事の文章を、読みやすい形にする（コード・太字・箇条書き・見出しだけ）
function md(text) {
  const parts = String(text ?? '').split(/```[\w-]*\n?/)
  return parts.map((p, i) => {
    if (i % 2) return `<pre>${esc(p.replace(/\n$/, ''))}</pre>`
    const lines = esc(p).split('\n')
    let html = '', list = null
    for (const l of lines) {
      const ul = l.match(/^\s*[-・*] (.*)/), ol = l.match(/^\s*\d+[.)] (.*)/), h = l.match(/^#{1,4} (.*)/)
      const kind = ul ? 'ul' : ol ? 'ol' : null
      if (list && kind !== list) { html += `</${list}>`; list = null }
      if (kind) { if (!list) { html += `<${kind}>`; list = kind } html += `<li>${(ul ?? ol)[1]}</li>` }
      else if (h) html += `<h4>${h[1]}</h4>`
      else html += l ? `${l}<br>` : '<br>'
    }
    if (list) html += `</${list}>`
    return html.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/(<br>){3,}/g, '<br><br>')
  }).join('')
}
const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }

function render(s) {
  st = s
  if (!s) return
  document.documentElement.style.setProperty('--h', s.hue ?? 25)
  document.title = `AI チャット：${s.title}`
  $('#head').innerHTML = `
    <div class="task"><i></i><div><small>${esc(s.course)}</small><b>${esc(s.title)}</b></div></div>
    ${s.step ? `<div class="step"><small>${s.step.doing ? '取り組んでいるステップ' : '次のステップ'}${s.step.doing ? `<span class="timer" id="timer">${clock(Date.now() - s.step.startedAt)}</span>` : ''}</small>${esc(s.step.title)}${s.step.doneWhen ? `<small>区切り：${esc(s.step.doneWhen)}</small>` : ''}</div>` : '<div class="step">ステップはすべて済んでいます</div>'}
    <div class="acts">
      ${s.step ? `<button class="go" data-a="done">このステップを完了</button>` : ''}
      <button data-a="open">課題を開く</button>
      <button data-a="pin" class="${s.pinned ? 'on' : ''}">${s.pinned ? '前に固定中' : '前に固定'}</button>
    </div>`
  $('#warn').innerHTML = !s.claude ? '<div class="warn">このパソコンに Claude Code が見つかりません。Claude のデスクトップアプリ（Pro / Max / Team）を入れると、ここで話せます。 <button data-a="login-help">設定を開く</button></div>'
    : s.noAI ? '<div class="warn">このタスクは「AI に読ませない」設定なので、資料は渡していません。題と課題文だけで答えます。</div>' : ''
  const log = $('#log')
  stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 30
  log.innerHTML = s.messages.length ? s.messages.map(m => `<div class="msg ${m.role}">${m.role === 'user' ? esc(m.text).replace(/\n/g, '<br>')
    : `${m.tools?.length ? `<div class="tools">${m.tools.map(esc).join('・')}</div>` : ''}${m.text ? md(m.text) : m.error ? '' : '<span class="dots"></span>'}${m.error ? `<div class="err">${esc(m.error)}${m.needLogin ? ' <button data-a="login-help">ログインの設定を開く</button>' : ''}</div>` : ''}`}</div>`).join('')
    : `<div class="hello">このタスクについて、Claude Code に聞きながら進められます。課題文とステップは伝えてあり、資料も読めます。<div class="chips">${['このステップの進め方を教えて', '資料の要点を短くまとめて', '区切りまでの下書きを一緒に作って'].map(q => `<button data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`
  if (stick) log.scrollTop = log.scrollHeight
  $('#send').textContent = s.busy ? '止める' : '送る'
  $('#send').classList.toggle('go', !s.busy)
  $('#send').disabled = !s.claude
}

function send(text) {
  text = text.trim()
  if (!text || !st?.claude) return
  if (st.busy) return
  chat.send(text)
  $('#in').value = ''
  fit()
  stick = true
}
const fit = () => { const t = $('#in'); t.style.height = 'auto'; t.style.height = `${Math.min(160, t.scrollHeight)}px` }
$('#in').addEventListener('input', fit)
// Enter で送る。日本語の変換を確定する Enter と、Shift+Enter（改行）では送らない
$('#in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send($('#in').value) } })
$('#send').addEventListener('click', () => (st?.busy ? chat.stop() : send($('#in').value)))
$('#reset').addEventListener('click', () => chat.act('reset'))
document.addEventListener('click', e => {
  const a = e.target.closest('[data-a]'); if (a) chat.act(a.dataset.a)
  const q = e.target.closest('[data-q]'); if (q) send(q.dataset.q)
})
setInterval(() => { const t = $('#timer'); if (t && st?.step?.doing) t.textContent = clock(Date.now() - st.step.startedAt) }, 1000)
chat.onState(render)
chat.state().then(render)
