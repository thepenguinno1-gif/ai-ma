// Moodle のウェブサービス（公式の Moodle アプリが使う入口）を呼ぶ。読み取りにしか使わない。
// トークンは、本人がブラウザで LMS にログインした結果として LMS から渡される。パスワードはこちらを通らない。
import crypto from 'node:crypto'
import { fetchT } from './net.mjs'

// LMS は、ブラウザ以外の名乗りのアクセスを 403 で断ることがある（ログインが重なったときなどに起きる）。
// 本人の了承を得て、LMS への通信はブラウザの名乗りで送る。
export const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'
export const lmsFetch = (url, opts = {}, ms) => fetchT(url, { ...opts, headers: { 'user-agent': BROWSER_UA, ...(opts.headers ?? {}) } }, ms)

// PHP 形式の入れ子の引数にする（courseids[0]=12 など）
export function flatten(value, prefix, out = []) {
  if (Array.isArray(value)) value.forEach((v, i) => flatten(v, `${prefix}[${i}]`, out))
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) flatten(v, prefix ? `${prefix}[${k}]` : k, out)
  else if (value !== undefined && value !== null) out.push([prefix, typeof value === 'boolean' ? (value ? '1' : '0') : String(value)])
  return out
}

export function createClient({ baseUrl, token }, fetchImpl = lmsFetch) {
  return async function ws(fn, params = {}) {
    const body = new URLSearchParams([['wstoken', token], ['wsfunction', fn], ['moodlewsrestformat', 'json'], ...flatten(params, '')])
    const res = await fetchImpl(`${baseUrl}/webservice/rest/server.php`, { method: 'POST', body })
    if (!res.ok) throw new Error(`LMS が ${res.status} を返しました（${fn}）`)
    const data = await res.json()
    if (data && data.exception) {
      const e = new Error(`${fn}: ${data.message ?? data.errorcode}`)
      e.code = data.errorcode
      throw e
    }
    return data
  }
}

// ログイン後に LMS が返す moodlemobile://token=<base64> を読む。
// 中身は「署名:::トークン:::（あれば）非公開トークン」。署名は md5(サイトのURL + こちらが出した合言葉) で、
// 自分が始めた連携への返事であることを確かめる。
export function decodeLaunch(url, passport, baseUrl) {
  const m = /^[a-z][a-z0-9+.-]*:\/\/token=([A-Za-z0-9+/=_-]+)/i.exec(url)
  if (!m) throw new Error('連携の返事の形が違います')
  const [signature, token] = Buffer.from(m[1], 'base64').toString('utf8').split(':::')
  const expect = s => crypto.createHash('md5').update(s + passport).digest('hex')
  if (!token || (signature !== expect(baseUrl) && signature !== expect(baseUrl + '/'))) throw new Error('連携の返事を確かめられませんでした。もう一度やり直してください')
  return token
}

export const launchUrl = (baseUrl, passport) =>
  `${baseUrl}/admin/tool/mobile/launch.php?service=moodle_mobile_app&passport=${encodeURIComponent(passport)}&urlscheme=moodlemobile`

// ファイルの URL にトークンを付けてダウンロードする。URL はログに出さない。
export async function downloadFile(fileurl, token, dest, fetchImpl = lmsFetch) {
  const u = new URL(fileurl)
  u.searchParams.set('token', token)
  const res = await fetchImpl(u, {}, 180_000)   // 資料は大きいことがあるので、長めに待つ
  if (!res.ok) throw new Error(`ダウンロードできませんでした（${res.status}）`)
  const fs = await import('node:fs')
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
}
