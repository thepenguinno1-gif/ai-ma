// ボードの見た目に使う、季節と天気。
// 天気は Open-Meteo（登録不要・無料）から取る。送るのは、本人が入力した地名と、その地点の緯度経度（小数1桁、約10km単位に丸める）だけ。
import { fetchT } from './net.mjs'

const GEO = 'https://geocoding-api.open-meteo.com/v1/search'
const FORECAST = 'https://api.open-meteo.com/v1/forecast'

// 日本の季節：3〜5月 春、6〜8月 夏、9〜11月 秋、12〜2月 冬
export function seasonOf(date = new Date()) {
  const m = date.getMonth() + 1
  return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter'
}

// WMO の天気コードを、ボードの見た目の種類に分ける
export function weatherOf(code) {
  if (code == null) return null
  if (code === 0 || code === 1) return 'clear'
  if (code === 2 || code === 3) return 'cloudy'
  if (code === 45 || code === 48) return 'fog'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'thunder'
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain'
  return 'cloudy'
}

export const LABEL = {
  season: { spring: '春', summer: '夏', autumn: '秋', winter: '冬' },
  weather: { clear: '晴れ', cloudy: 'くもり', fog: '霧', rain: '雨', snow: '雪', thunder: '雷' },
}

const round1 = v => Math.round(v * 10) / 10

// 地名から緯度経度を引く。日本語の地名でよい（例：大岡山、目黒区）
export async function geocode(name, fetchImpl = fetchT) {
  const u = new URL(GEO)
  u.searchParams.set('name', name)
  u.searchParams.set('count', '1')
  u.searchParams.set('language', 'ja')
  const r = await fetchImpl(u)
  if (!r.ok) throw new Error(`地名を調べられませんでした（${r.status}）`)
  const hit = (await r.json()).results?.[0]
  if (!hit) throw new Error(`「${name}」が見つかりませんでした。市区町村名で試してください`)
  return { name: [hit.name, hit.admin1].filter(Boolean).join('・'), lat: round1(hit.latitude), lon: round1(hit.longitude) }
}

// 今の天気。{ weather, isDay, temp, code, at }
export async function currentWeather({ lat, lon }, fetchImpl = fetchT, now = new Date()) {
  const u = new URL(FORECAST)
  u.searchParams.set('latitude', String(round1(lat)))
  u.searchParams.set('longitude', String(round1(lon)))
  u.searchParams.set('current', 'weather_code,is_day,temperature_2m')
  u.searchParams.set('timezone', 'auto')
  const r = await fetchImpl(u)
  if (!r.ok) throw new Error(`天気を取れませんでした（${r.status}）`)
  const c = (await r.json()).current ?? {}
  return { weather: weatherOf(c.weather_code), isDay: c.is_day !== 0, temp: c.temperature_2m ?? null, code: c.weather_code ?? null, at: now.toISOString() }
}

// ボードに渡す見た目。天気が取れていなければ季節だけ。夜かどうかは、天気がなければ時刻で決める
export function boardTheme({ enabled = true, wx = null, now = new Date() } = {}) {
  if (!enabled) return null
  const season = seasonOf(now)
  const h = now.getHours()
  const fresh = wx && now - new Date(wx.at) < 3 * 3600e3
  const night = fresh ? !wx.isDay : h < 6 || h >= 18
  const weather = fresh ? wx.weather : null
  const label = [LABEL.season[season], weather && LABEL.weather[weather], fresh && wx.temp != null ? `${Math.round(wx.temp)}℃` : null].filter(Boolean).join('・')
  return { season, weather, night, label }
}
