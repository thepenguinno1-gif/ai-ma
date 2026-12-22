// 試行の記録を、受け口（リーダーの Google ドライブにためる Apps Script など）へ送る。
// 送るのは渡された中身だけ。このPCの情報をほかに付けない。https（試すときは 127.0.0.1）にだけ送る。
import { fetchT, netMessage } from './net.mjs'

export const sendable = url => /^https:\/\/[^\s]+$/.test(String(url ?? '')) || /^http:\/\/127\.0\.0\.1(:\d+)?\//.test(String(url ?? ''))

export async function sendTrial(url, data, fetcher = fetchT) {
  if (!sendable(url)) return { ok: false, error: '送り先が決まっていません' }
  try {
    // 受け口が中身をそのまま読めるよう、文字として送る
    const r = await fetcher(url, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify(data), redirect: 'follow' }, 30_000)
    if (!r.ok) return { ok: false, error: `受け口が受け取れませんでした（${r.status}）` }
    // 受け口は { ok: true } を返す約束。ログインのページなど、別のものが返ったら失敗とする
    const reply = await r.json().catch(() => null)
    return reply?.ok === true ? { ok: true } : { ok: false, error: reply?.error ? String(reply.error).slice(0, 100) : '受け口の返事が読めませんでした' }
  } catch (e) { return { ok: false, error: netMessage(e) } }
}
