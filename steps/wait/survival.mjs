// AI の待ち時間の分布 S(p)：待ちが p 分以上続く確率。待ち時間の推定はここに足していく。
// 人の行動ではなく、AI の応答時間だけを扱う。

// AIの待ち時間が p 分以上続く確率。記録から求め、記録が少ないうちは仮の分布（中央値 3分45秒）と混ぜる。
// これはAIの応答時間の分布で、人の行動の予測ではない。
export const PRIOR_MEDIAN_MIN = 3.75
export const PRIOR_WEIGHT = 20
// 同じ条件の記録がこれより少ないときは、条件で絞らずに全体の記録を使う
export const MIN_GROUP = 5
// 質問の長さの区切り（文字数）。短い・ふつう・長い
export const CHAR_BINS = [200, 1000]
// 待ちの長さの区分（分）。1 分未満・数分・それ以上。8 分はステップの fit が wait になる上限
export const CLASS_EDGES = [1, 8]
export const CLASSES = ['1分未満', '数分', 'それ以上']

// 記録がないときに使う仮の分布（中央値 3分45秒）
export const priorSurvival = p => Math.pow(0.5, p / PRIOR_MEDIAN_MIN)

// セッション名の頭から AI を取る。拡張機能は「chatgpt:12」の形で送る
export const siteOf = session => String(session ?? '').split(':')[0] || ''
export const charBin = chars => chars == null ? null : CHAR_BINS.filter(b => chars >= b).length

// 記録から、待ち 1 回ごとの { min, site, chars } を作る。
// arrival に、同じセッションの直前の submit を対応させる。chars は submit に入っていれば使う
export function waitSamples(events) {
  const last = new Map()
  const out = []
  for (const e of events) {
    if (e.type === 'submit') last.set(e.session, e)
    else if (e.type === 'arrival' && e.waitSec > 0) {
      const s = last.get(e.session)
      out.push({ min: e.waitSec / 60, site: siteOf(e.session), chars: s?.chars ?? null })
      last.delete(e.session)
    }
  }
  return out.slice(-300)
}

// 条件 q = { site, chars } に合う記録を選ぶ。合う記録が MIN_GROUP 件に満たない条件は使わない
function pick(samples, q) {
  let use = samples
  if (q.site) {
    const g = use.filter(s => s.site === q.site)
    if (g.length >= MIN_GROUP) use = g
  }
  if (q.chars != null) {
    const b = charBin(q.chars)
    const g = use.filter(s => s.chars != null && charBin(s.chars) === b)
    if (g.length >= MIN_GROUP) use = g
  }
  return use
}

function fromSamples(waits) {
  const n = waits.length
  const S = p => {
    const prior = priorSurvival(p)
    const emp = n ? waits.filter(w => w >= p).length / n : 0
    return (n * emp + PRIOR_WEIGHT * prior) / (n + PRIOR_WEIGHT)
  }
  S.samples = n
  return S
}

// events：記録。q：今の質問の条件 { site, chars }（なくてもよい。なければ全体の記録を使う）
export function waitSurvival(events, q = {}) {
  return fromSamples(pick(waitSamples(events), q).map(s => s.min))
}

// 分布から、いちばん起こりやすい区分を返す
export function predictClass(S) {
  const [a, b] = CLASS_EDGES
  const pr = [1 - S(a), S(a) - S(b), S(b)]
  return CLASSES[pr.indexOf(Math.max(...pr))]
}
export const classOf = min => CLASSES[CLASS_EDGES.filter(e => min >= e).length]

// 当たる割合。記録を 1 件ずつ外し、残りの記録で区分を当てる
export function classAccuracy(events, { useSite = true, useChars = true } = {}) {
  const all = waitSamples(events)
  let hit = 0
  all.forEach((s, i) => {
    const rest = all.filter((_, j) => j !== i)
    const S = fromSamples(pick(rest, { site: useSite ? s.site : null, chars: useChars ? s.chars : null }).map(r => r.min))
    if (predictClass(S) === classOf(s.min)) hit++
  })
  return { n: all.length, hit, rate: all.length ? hit / all.length : null }
}
