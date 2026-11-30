// AI の待ち時間の分布 S(p)：待ちが p 分以上続く確率。待ち時間の推定はここに足していく。
// 人の行動ではなく、AI の応答時間だけを扱う。

// AIの待ち時間が p 分以上続く確率。記録から求め、記録が少ないうちは仮の分布（中央値 3分45秒）と混ぜる。
// これはAIの応答時間の分布で、人の行動の予測ではない。
export const PRIOR_MEDIAN_MIN = 3.75
export const PRIOR_WEIGHT = 20
// 記録がないときに使う仮の分布（中央値 3分45秒）
export const priorSurvival = p => Math.pow(0.5, p / PRIOR_MEDIAN_MIN)
export function waitSurvival(events) {
  const waits = events.filter(e => e.type === 'arrival' && e.waitSec > 0).slice(-300).map(e => e.waitSec / 60)
  const n = waits.length
  const S = p => {
    const prior = priorSurvival(p)
    const emp = n ? waits.filter(w => w >= p).length / n : 0
    return (n * emp + PRIOR_WEIGHT * prior) / (n + PRIOR_WEIGHT)
  }
  S.samples = n
  return S
}
