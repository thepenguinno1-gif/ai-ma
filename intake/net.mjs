// 通信の共通部品。返事が来ないまま待ち続けないよう時間を切り、失敗の理由を人に分かる言葉にする。
export const TIMEOUT_MS = 30_000
export const fetchT = (url, opts = {}, ms = TIMEOUT_MS) => fetch(url, { ...opts, signal: opts.signal ?? AbortSignal.timeout(ms) })

export function netMessage(e) {
  const code = String(e?.cause?.code ?? e?.code ?? '')
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || /TIMEOUT|ETIMEDOUT/i.test(code)) return '相手から返事が来ませんでした。時間をおいて試してください'
  if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|ECONNRESET|INTERNET_DISCONNECTED/.test(code) || /^fetch failed$/i.test(e?.message ?? '')) return 'インターネットにつながっていないようです。つながってから、もう一度試してください'
  return e?.message ?? String(e)
}
