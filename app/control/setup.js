// はじめの設定。アプリの画面だけで終わるようにする（ターミナルは使わない）。
//   ようこそ → 課題の取り込み元（LMS・Notion）→ 分解に使う AI → 待ち時間の見つけ方 → あなたの時間 → 完了
// 初めて開いたときは自動で出る。あとからは上の「設定」ボタンや ⌘K（Windows は Ctrl+K）から開ける。
const SU_STEPS = [['welcome', 'ようこそ'], ['sources', '課題の取り込み元'], ['ai', '分解に使う AI'], ['watch', '待ち時間の見つけ方'], ['life', 'あなたの時間'], ['done', '完了']]
const su = { open: false, step: 0, st: null, notion: null, msg: {}, busy: {}, poll: null, autoOpened: false, clear: new Set() }
const $su = () => document.getElementById('setup')
const ok = t => `<span class="su-ok">✓ ${t}</span>`
const ng = t => `<span class="su-ng">${t}</span>`

function openSetup(step) {
  su.open = true
  su.step = typeof step === 'string' ? Math.max(0, SU_STEPS.findIndex(s => s[0] === step)) : 0
  su.msg = {}
  $su().classList.add('on')
  refreshSetup()
}
function closeSetup() { su.open = false; $su().classList.remove('on'); clearInterval(su.poll); su.poll = null }
async function refreshSetup() {
  su.st = await aima.ask('setup-state')
  drawSetup()
  // 待ち時間の見つけ方を開いている間は、拡張機能から合図が届いたかを2秒ごとに見る
  clearInterval(su.poll); su.poll = null
  // 分解に使う AI では、Claude Code のログインを確かめている間とログイン中だけ見る（キーの欄を書き直さないため）
  const cc = su.st?.ai?.list.find(p => p.id === 'claude-cli')
  const claudePending = cc?.found && (cc.loggingIn || cc.loggedIn === null)
  const step = SU_STEPS[su.step][0]
  if (su.open && (step === 'watch' || (step === 'ai' && claudePending))) su.poll = setInterval(async () => {
    su.st = await aima.ask('setup-state')
    if (!document.activeElement?.closest?.('#setup input, #setup select')) drawSetup()
    if (step === 'ai') { const c = su.st.ai.list.find(p => p.id === 'claude-cli'); if (!(c.loggingIn || c.loggedIn === null)) { clearInterval(su.poll); su.poll = null } }
  }, 2000)
}
function drawSetup() {
  if (!su.open || !su.st) return
  const [id] = SU_STEPS[su.step]
  const body = { welcome, sources, ai: aiStep, watch: watchStep, life, done: doneStep }[id]()
  const dots = SU_STEPS.map(([, l], i) => `<li class="${i < su.step ? 'past' : i === su.step ? 'now' : ''}" data-su="goto" data-i="${i}"><i>${i < su.step ? '✓' : i + 1}</i><span>${l}</span></li>`).join('')
  const last = su.step === SU_STEPS.length - 1
  // 描き直すと入力欄が作り直されるので、入力途中の文字とチェックの状態を覚えておいて戻す。
  // 保存に成功した欄（su.clear に入れたもの）だけは空に戻す
  const typed = {}, checks = {}
  $su().querySelectorAll('input[id]:not([type=checkbox])').forEach(el => { if (el.value) typed[el.id] = el.value })
  $su().querySelectorAll('input[data-db]').forEach(el => { checks[el.dataset.db] = el.checked })
  const focused = document.activeElement?.closest?.('#setup') ? document.activeElement.id : ''
  $su().innerHTML = `<div class="su-panel">
    <button class="su-x" data-su="close" aria-label="閉じる">✕</button>
    <ol class="su-dots">${dots}</ol>
    <div class="su-body">${body}</div>
    <div class="su-foot">${su.step > 0 ? '<button data-su="back">戻る</button>' : '<span></span>'}${last ? '' : `<button class="su-next" data-su="next">${su.step === 0 ? 'はじめる' : '次へ'}</button>`}</div>
  </div>`
  for (const [id, v] of Object.entries(typed)) { const el = document.getElementById(id); if (el && !su.clear.has(id)) el.value = v }
  $su().querySelectorAll('input[data-db]').forEach(el => { if (!el.disabled && el.dataset.db in checks) el.checked = checks[el.dataset.db] })
  su.clear.clear()
  if (focused) document.getElementById(focused)?.focus()
}
const msg = k => su.msg[k] ? `<p class="su-msg ${su.msg[k].ok ? 'good' : 'bad'}">${esc(su.msg[k].text)}</p>` : ''
const busy = (k, label, cls = '') => `<button class="${cls}" data-su="${k}" ${su.busy[k] ? 'disabled' : ''}>${su.busy[k] ? '確かめています…' : label}</button>`

function welcome() {
  return `<h2>ようこそ、あいま(AI-ma)へ</h2>
  <p class="su-lead">AI に質問して返事を待つ数分のあいだに、課題をひと区切り進めるアプリです。返事を待ち始めると、画面の右上に「今できる一歩」を書いたボードがぶら下がります。</p>
  <div class="su-grid">
    <div class="su-card"><b>1. 課題をどこから取るか</b><p>大学の LMS（Moodle）や Notion から、締切のある課題を集めます。</p></div>
    <div class="su-card"><b>2. 分解に使う AI</b><p>課題を「数分でできる一歩」に分けます。Claude・ChatGPT・Gemini のどれでも使えます。</p></div>
    <div class="su-card"><b>3. 待ち時間の見つけ方</b><p>AI が返事を書いている間を見つけて、ボードを出します。</p></div>
    <div class="su-card"><b>4. あなたの時間</b><p>1日に課題へ使える時間から、締切に間に合うかを見積もります。</p></div>
  </div>
  <p class="su-note">3分ほどで終わります。あとから ${MOD}+K の「はじめの設定」でやり直せます。<br>LMS の URL・シークレット・API キーは、このパソコンの中だけに保存します。課題を分解するときだけ、選んだ AI に課題文と資料を送ります。</p>`
}

function sources() {
  const s = su.st
  const nl = su.notion
  const notionList = nl ? `<div class="su-dbs">${nl.map(d => `<label class="${d.project || !d.usable ? 'off' : ''}">
      <input type="checkbox" data-db="${esc(d.id)}" ${d.project || !d.usable ? 'disabled' : d.count ? 'checked' : ''}>
      <span><b>${esc(d.title)}</b>${d.project ? '<small>プロジェクトのデータベースです。タスクの整理に使うので、選ばなくて大丈夫です</small>' : !d.usable ? '<small>名前の列か、日付の列（期限・実施予定）が見つからないので使えません</small>' : `<small>取り込めるタスク ${d.count} 件・${d.map.map(([l, c]) => `${l} ← ${esc(c)}`).join('、')}</small>`}</span></label>`).join('')}</div>
      ${busy('notion-save', 'この内容で保存', 'su-primary')}` : ''
  return `<h2>課題をどこから取りますか</h2>
  <p class="su-lead">使っているものだけで大丈夫です。どちらか片方でも、両方でも使えます。</p>
  <section class="su-card wide">
    <div class="su-head"><b>大学の LMS（Moodle）</b>${s.lms.setup ? ok(`登録済み${s.lms.connected ? '・連携済み' : ''}`) : ''}</div>
    <ol class="su-steps">
      <li>LMS を開いて、アドレス欄の URL をここに貼り、ボタンを押します。カレンダーを書き出すページが開きます。
        <div class="su-row"><input id="su-lms-site" placeholder="例：https://lms.example.ac.jp/my/" value="${esc(s.lms.base)}"><button data-su="lms-page">書き出しページを開く</button></div>${msg('lms-page')}</li>
      <li>開いたページで、「すべてのイベント」と「最近および次の60日間」を選びます。</li>
      <li>「カレンダー URL を取得する」を押し、出てきた長い URL をコピーして、ここに貼ります。
        <div class="su-row"><input id="su-lms-url" type="password" placeholder="https://…/calendar/export_execute.php?…" autocomplete="off">${busy('lms-url', '確かめて保存', 'su-primary')}</div>${msg('lms-url')}
        <p class="su-note">この URL は、ログインしなくても予定を読める合言葉です。人に見せないでください。</p></li>
    </ol>
    ${s.lms.setup ? `<div class="su-extra"><p>LMS と連携すると、科目名・配られた資料・提出したかどうかも取れます（LMS にログインするだけです）。</p><button data-su="lms-connect">${s.lms.connected ? 'LMS と連携し直す' : 'LMS と連携する'}</button></div>` : ''}
  </section>
  <section class="su-card wide">
    <div class="su-head"><b>Notion</b>${s.notion.setup ? ok(`登録済み：${esc(s.notion.databases.join('、'))}`) : ''}</div>
    <ol class="su-steps">
      <li>Notion のインテグレーションの画面で「新しいインテグレーション」を作ります。種類は「内部」、機能は「コンテンツを読み取る」と「コンテンツを更新」にします。更新は、ステップがすべて済んだタスクに、Notion で完了の印を付けるのに使います。
        <div class="su-row"><button data-su="link" data-key="notion-integrations">インテグレーションの画面を開く</button></div></li>
      <li>Notion でタスクのデータベースを開き、右上の「…」→「接続」から、作ったインテグレーションを追加します。タスクとつながっている「所属プロジェクト」などのデータベースにも、同じように追加します。</li>
      <li>作ったインテグレーションの「内部インテグレーションシークレット」をコピーして、ここに貼ります。
        <div class="su-row"><input id="su-notion" type="password" placeholder="ntn_… または secret_…" autocomplete="off">${busy('notion-inspect', '接続する', 'su-primary')}</div>${msg('notion-inspect')}</li>
    </ol>
    ${notionList}${msg('notion-save')}
  </section>`
}

function aiStep() {
  const a = su.st.ai
  const chip = p => p.kind === 'key' ? (a.keys[p.id.split('-')[0]] ? ok('キー保存済み') : ng('キー未入力')) : p.found ? (p.loggedIn === false ? ng('見つかりました・ログインが必要です') : ok('このパソコンにあります')) : ng('見つかりません')
  // Claude Code は、見つかってもログインしていなければ、ここからブラウザでログインしてもらう
  const claudeRow = p => p.id !== 'claude-cli' || !p.found || p.loggedIn !== false ? ''
    : `<div class="su-row">${p.loggingIn ? '<span class="su-note">ブラウザでログインしてください。Claude のプランのアカウント（チームならチームのもの）を選びます。済むと自動で「使えます」に変わります。</span>' : '<button class="su-primary" data-su="claude-login">Claude Code にログイン</button>'}</div>${!p.loggingIn && p.loginError ? `<p class="su-msg bad">${esc(p.loginError)}</p>` : ''}`
  const cliChip = p => p.id === 'claude-cli' && p.found && p.loggedIn === true ? ok('ログイン済み・使えます') : chip(p)
  const cli = a.list.filter(p => p.kind === 'cli').map(p => `<div class="su-prov"><b>${esc(p.name)}</b><small>${esc(p.plan)}</small>${cliChip(p)}${claudeRow(p)}</div>`).join('')
  const keyRow = (id, label, link, ph) => `<div class="su-prov key"><b>${label}</b>${chip(a.list.find(p => p.id === id))}
      <div class="su-row"><input id="su-key-${id.split('-')[0]}" type="password" placeholder="${ph}" autocomplete="off"><button data-su="link" data-key="${link}">キーを作る</button></div></div>`
  const opts = [['auto', '自動（おすすめ）：使えるものを順に試す'], ...a.list.map(p => [p.id, p.name]), ['rules', 'AI を使わない（決まった手順で分ける）']]
  return `<h2>課題を分けるのに使う AI</h2>
  <p class="su-lead">課題を「数分でできる一歩」に分けるのに AI を使います。Claude・ChatGPT・Gemini のどれでも動きます。使えるものが見つからないときは、決まった手順で分けます。</p>
  <div class="su-tip"><b>いちばん手軽なのは、Gemini の API キー（無料）です。</b> Google アカウントがあれば、「キーを作る」から1分で作れます。「API キーを作成」を押して、出てきたキーを下に貼ってください。</div>
  <section class="su-card wide"><div class="su-head"><b>月額プランや無料ログインで使う（キーは要りません）</b></div>
    <div class="su-provs">${cli}</div>
    <p class="su-note">Claude Code は、Claude のデスクトップアプリ（Pro / Max / Team）に入っています。初めて使うときは、上の「Claude Code にログイン」からログインします。Codex は ChatGPT のプランで、Gemini CLI は Google アカウントでログインして使います。<button class="su-link" data-su="link" data-key="claude-download">Claude アプリを入れる</button></p>
  </section>
  <section class="su-card wide"><div class="su-head"><b>API キーで使う</b></div>
    ${keyRow('gemini-api', 'Gemini（無料枠あり）', 'gemini-key', 'AIza…')}
    ${keyRow('openai-api', 'ChatGPT（OpenAI・従量課金）', 'openai-key', 'sk-…')}
    ${keyRow('anthropic-api', 'Claude（Anthropic・従量課金）', 'anthropic-key', 'sk-ant-…')}
    <p class="su-note">キーはこのパソコンの中だけに保存し、画面には二度と表示しません。入れ直すと上書きされます。</p>
  </section>
  <section class="su-card wide"><div class="su-head"><b>使う AI</b></div>
    <select id="su-provider">${opts.map(([v, l]) => `<option value="${v}" ${a.provider === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <div class="su-row">${busy('ai-save', '保存', 'su-primary')}${busy('ai-test', '試す')}</div>${msg('ai-save')}${msg('ai-test')}
  </section>`
}

function watchStep() {
  const w = su.st.watch
  const seen = w.extension.lastSeen
  const sites = w.extension.sites.map(x => ({ chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini' })[x] ?? x).join('・')
  const browsers = w.browsers.length ? w.browsers.map(b => `<button data-su="ext-browser" data-app="${esc(b.app)}">${esc(b.label)} で拡張機能のページを開く</button>`).join('') : '<span class="su-note">Chrome・Edge・Brave・Arc のどれかで使えます。</span>'
  return `<h2>AI の待ち時間の見つけ方</h2>
  <p class="su-lead">AI が返事を書いている間を見つけて、ボードを出します。使っている AI に合わせて、当てはまるものを用意してください（いくつでも）。</p>
  <section class="su-card wide"><div class="su-head"><b>ブラウザで ChatGPT・Claude・Gemini を使う</b>${seen ? ok(`つながりました${sites ? `（${sites}）` : ''}`) : ng('まだ合図が届いていません')}</div>
    <ol class="su-steps">
      <li>拡張機能のフォルダを表示します。<div class="su-row"><button data-su="ext-folder">フォルダを表示</button></div></li>
      <li>ブラウザの拡張機能のページを開きます。<div class="su-row">${browsers}</div></li>
      <li>ページの右上にある「デベロッパー モード」をオンにします。</li>
      <li>「パッケージ化されていない拡張機能を読み込む」を押し、1 で表示した「extension」フォルダを選びます。</li>
      <li>ChatGPT・Claude・Gemini のページを開き直します。ここに「つながりました」と出れば完了です。</li>
    </ol>
    <p class="su-note">拡張機能が見るのは「停止ボタンが出ているか」と、送った質問の文字数・添付の有無だけです。質問や返事の文章は送らず、残しません。合図はこのパソコンの中のあいまにだけ送ります。${w.server ? `<br>${esc(w.server)}` : ''}</p>
  </section>
  <section class="su-card wide"><div class="su-head"><b>Claude Code（Claude デスクトップの Code タブ・ターミナル）</b>${w.claudeCode ? ok('設定は要りません') : ng('まだ使われていません')}</div>
    <p class="su-note">Claude Code を使うと、自動で待ち時間が分かります。</p></section>
  <section class="su-card wide"><div class="su-head"><b>アプリ版の ChatGPT・Claude を使う</b></div>
    <p>送信したら <kbd>${esc(w.shortcut)}</kbd> を押してください。ボードが出ます。返事が来たら、もう一度押します（押し忘れても10分で終わります）。</p>
    ${w.shortcutOk === false ? '<p class="su-msg bad">このショートカットは、ほかのアプリが使っているため登録できませんでした。そのアプリを閉じてから、あいまを開き直してください。</p>' : ''}</section>`
}

function life() {
  const c = su.st.capacity
  return `<h2>あなたの時間</h2>
  <p class="su-lead">締切に間に合うかを見積もるのに使います。だいたいで大丈夫です。あとから「設定」や「見通し」で変えられます。</p>
  <section class="su-card wide"><div class="su-head"><b>1日に課題へ使える、まとまった時間</b></div>
    <div class="su-row">平日 <input id="su-wd" type="number" min="0" value="${c.weekday}" style="width:80px"> 分　休日 <input id="su-we" type="number" min="0" value="${c.weekend}" style="width:80px"> 分</div></section>
  <section class="su-card wide"><div class="su-head"><b>天気を見る場所（なくても大丈夫）</b></div>
    <p class="su-note">入れると、ボードと画面の景色が、その日の天気（晴れ・雨・雪など）で変わります。</p>
    <div class="su-row"><input id="su-place" placeholder="例：大岡山、目黒区" value="${esc(su.st.place)}"></div></section>`
}

function doneStep() {
  const s = su.st
  const line = (good, text, sub) => `<li class="${good ? 'g' : ''}"><i>${good ? '✓' : '–'}</i><span>${text}${sub ? `<small>${sub}</small>` : ''}</span></li>`
  const ai = s.ai.provider === 'rules' ? 'AI を使わない' : s.ai.provider === 'auto' ? `自動（${s.ai.list.filter(p => p.found && p.loggedIn !== false).map(p => p.name).join('・') || '使えるものなし：決まった手順で分けます'}）` : s.ai.list.find(p => p.id === s.ai.provider)?.name
  return `<h2>準備ができました</h2>
  <ul class="su-sum">
    ${line(s.lms.setup || s.notion.setup, '課題の取り込み元', [s.lms.setup && 'LMS', s.notion.setup && 'Notion'].filter(Boolean).join('・') || 'まだありません（あとから設定できます）')}
    ${line(s.ai.provider === 'rules' || s.ai.list.some(p => p.found && p.loggedIn !== false), '分解に使う AI', ai)}
    ${line(s.watch.extension.lastSeen || s.watch.claudeCode, '待ち時間の見つけ方', [s.watch.extension.lastSeen && 'ブラウザ', s.watch.claudeCode && 'Claude Code', 'ショートカット'].filter(Boolean).join('・'))}
  </ul>
  ${s.lms.setup || s.notion.setup
    ? `<p class="su-lead">「始める」を押すと課題を取り込み、AI でステップに分けます。課題が多いと数分かかります。進み具合は、画面の上の帯に出ます。</p>
  <div class="su-row">${busy('finish', '課題を取り込んで始める', 'su-primary big')}</div>`
    : `<p class="su-msg bad">課題の取り込み元がまだありません。このままだと、ボードに出す課題がありません。</p>
  <div class="su-row"><button class="su-primary big" data-su="goto" data-i="1">取り込み元を登録する</button>${busy('finish', 'あとで登録する')}</div>`}`
}

// ---------- 操作 ----------
async function suAct(b) {
  const k = b.dataset.su
  const val = id => document.getElementById(id)?.value ?? ''
  const run = async (key, fn) => { su.busy[key] = true; drawSetup(); try { su.msg[key] = await fn() } catch (e) { su.msg[key] = { ok: false, text: e.message } } su.busy[key] = false; await refreshSetup() }
  if (k === 'close') return closeSetup()
  if (k === 'next') { if (SU_STEPS[su.step][0] === 'life') await saveLife(); su.step = Math.min(SU_STEPS.length - 1, su.step + 1); su.msg = {}; return refreshSetup() }
  if (k === 'back') { su.step = Math.max(0, su.step - 1); su.msg = {}; return refreshSetup() }
  if (k === 'goto') { su.step = Number(b.dataset.i); su.msg = {}; return refreshSetup() }
  if (k === 'link') return aima.ask('open-link', { key: b.dataset.key })
  if (k === 'lms-page') { const r = await aima.ask('lms-export-page', { url: val('su-lms-site') }); su.msg['lms-page'] = r.ok ? { ok: true, text: 'ブラウザで開きました。LMS にログインしていなければ、ログインしてください' } : { ok: false, text: r.error }; return drawSetup() }
  // 入力欄は、押した時点で読む（run が「確かめています…」に描き直す前に）
  if (k === 'lms-url') {
    const url = val('su-lms-url')
    if (!url.trim()) { su.msg['lms-url'] = { ok: false, text: 'カレンダーの URL を貼ってから押してください' }; return drawSetup() }
    return run('lms-url', async () => { const r = await aima.ask('lms-url', { url }); if (r.ok) su.clear.add('su-lms-url'); return r.ok ? { ok: true, text: `保存しました。${r.count} 件の予定が読めました` } : { ok: false, text: r.error } })
  }
  if (k === 'lms-connect') { aima.act('lms-connect'); su.msg['lms-url'] = { ok: true, text: 'ブラウザで LMS にログインしてください。終わると自動でこのアプリに戻ります' }; return drawSetup() }
  if (k === 'notion-inspect') {
    const token = val('su-notion')
    if (!token.trim()) { su.msg['notion-inspect'] = { ok: false, text: 'シークレットを貼ってから押してください' }; return drawSetup() }
    return run('notion-inspect', async () => { const r = await aima.ask('notion-inspect', { token }); if (!r.ok) { su.notion = null; return { ok: false, text: r.error } } su.notion = r.databases; return { ok: true, text: `つながりました。タスクを取り込むデータベースを選んでください` } })
  }
  if (k === 'notion-save') {
    const ids = [...document.querySelectorAll('#setup [data-db]:checked')].map(x => x.dataset.db)
    return run('notion-save', async () => { const r = await aima.ask('notion-save', { ids }); if (r.ok) { su.notion = null; su.clear.add('su-notion') } return r.ok ? { ok: true, text: `保存しました（${r.count} 個のデータベース）` } : { ok: false, text: r.error } })
  }
  if (k === 'ai-save' || k === 'ai-test') {
    const keys = {}
    for (const n of ['gemini', 'openai', 'anthropic']) { const v = val(`su-key-${n}`).trim(); if (v) keys[n] = v }
    await aima.ask('ai-save', { provider: val('su-provider') || 'auto', keys })
    for (const n of Object.keys(keys)) su.clear.add(`su-key-${n}`)   // 保存したキーは欄から消す（画面に残さない）
    if (k === 'ai-save') { su.msg['ai-save'] = { ok: true, text: '保存しました' }; return refreshSetup() }
    return run('ai-test', async () => { const r = await aima.ask('ai-test'); return r.ok ? { ok: true, text: `${r.name} から返事が来ました（${r.sec} 秒）。この AI で課題を分けます` } : { ok: false, text: r.error } })
  }
  if (k === 'claude-login') { const r = await aima.ask('claude-login'); if (!r.ok) su.msg['ai-test'] = { ok: false, text: r.error }; return refreshSetup() }
  if (k === 'ext-folder') return aima.ask('ext-folder')
  if (k === 'ext-browser') return aima.ask('ext-browser', { app: b.dataset.app })
  if (k === 'finish') { await aima.ask('setup-done'); closeSetup() }
}
async function saveLife() {
  const wd = Number(document.getElementById('su-wd')?.value), we = Number(document.getElementById('su-we')?.value)
  if (wd >= 0 && we >= 0) aima.act('capacity', { weekday: wd, weekend: we })
  const place = document.getElementById('su-place')?.value.trim()
  if (place && place !== su.st.place) aima.act('board-place', { name: place })
}
document.addEventListener('click', e => {
  const b = e.target.closest('#setup [data-su]')
  if (!b) return
  e.stopPropagation()
  if (b.tagName !== 'BUTTON' || !b.disabled) suAct(b)
}, true)
document.addEventListener('keydown', e => { if (e.key === 'Escape' && su.open) { e.stopPropagation(); closeSetup() } }, true)
aima.onOpenSetup(step => openSetup(step))
// 初めて開いたときは自動で出す
aima.onState(s => { if (s.needsSetup && !su.autoOpened) { su.autoOpened = true; openSetup() } })
aima.state().then(s => { if (s.needsSetup && !su.autoOpened) { su.autoOpened = true; openSetup() } })
