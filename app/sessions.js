// プラグインがなくても動くよう、Claude Code のセッション状態ファイル（~/.claude/sessions/<pid>.json）を見張る。
// status が busy に変わったら送信、busy から別の状態に変わったら回答到着とみなす。
// 数字だけの .json だけを読み、同じ場所にある .key ファイルには触れない。
const fs = require('node:fs')
const path = require('node:path')

function watchSessions(dir, onEvent, intervalMs = 400) {
  const last = new Map()
  let first = true

  function scan() {
    let files
    try { files = fs.readdirSync(dir).filter(f => /^\d+\.json$/.test(f)) } catch { return }
    const seen = new Set()
    for (const f of files) {
      let d
      try { d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) } catch { continue }
      if (d.kind && d.kind !== 'interactive') continue
      // 画面のない呼び出し（claude -p など）は数えない。人が前で待っていないため。あいま自身が分解やチャットのために裏で呼ぶ Claude Code も、ここに当たる
      if (d.entrypoint === 'sdk-cli') continue
      const id = d.sessionId || f
      const prev = last.get(id)
      const st = d.status
      seen.add(id)
      if (!first && prev !== st) {
        if (st === 'busy') onEvent({ type: 'submit', sessionId: id, prompt: d.name || '', via: 'sessions' })
        else if (prev === 'busy') onEvent({ type: 'complete', sessionId: id, via: 'sessions' })
      }
      last.set(id, st)
    }
    for (const id of [...last.keys()]) if (!seen.has(id)) last.delete(id)
    first = false
  }

  scan()
  return setInterval(scan, intervalMs)
}

module.exports = { watchSessions }
