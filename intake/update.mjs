// 新しい版が出ているかを見る。配布ファイルを置いている公開リポジトリの「最新のリリース」の版と比べる。
// 送るのは「最新の版を教えて」という問い合わせだけ。このPCの情報は何も付けない。
import { fetchT } from './net.mjs'
export const DOWNLOAD_PAGE = 'https://thepenguinno1-gif.github.io/aima-download/'
const LATEST = 'https://api.github.com/repos/thepenguinno1-gif/aima-download/releases/latest'

const parts = v => { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v ?? '').trim()); return m ? m.slice(1).map(Number) : null }
// a が b より新しいか。読めない版は「新しくない」とする
export function isNewer(a, b) {
  const x = parts(a), y = parts(b)
  if (!x || !y) return false
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

// 新しい版があればその版（例 '0.1.7'）、なければ ''。つながらないときも ''（知らせないだけで、困らない）
export async function latestVersion(current, fetcher = fetchT) {
  try {
    const r = await fetcher(LATEST, { headers: { accept: 'application/vnd.github+json' } }, 10_000)
    if (!r.ok) return ''
    const tag = (await r.json()).tag_name
    return isNewer(tag, current) ? parts(tag).join('.') : ''
  } catch { return '' }
}
