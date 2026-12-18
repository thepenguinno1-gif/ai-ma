// 課題をステップに分ける（プランを作る）。使う AI を選び、返事を形にそろえて課題に反映する。
import path from 'node:path'
import { normalizePlan, extractJSON } from '../core/schema.mjs'
import { applyPlan } from '../core/task.mjs'
import { rulePlan } from './rules.mjs'
import { buildPrompt } from './prompt.mjs'
import { PROVIDERS, AUTO_ORDER, detect, attachments, runClaudeCli, runCodex, runGeminiCli, runGeminiApi, runOpenAiApi } from './providers.mjs'
import { runAnthropicApi } from './anthropic-api.mjs'

export { PROVIDERS, AUTO_ORDER, detect as detectProviders } from './providers.mjs'

// 分解に使う AI を選んで、プランを作る。
//   provider：'auto'（このPCで使えるものを AUTO_ORDER の順に試す）、各 AI の名前（providers.mjs）、'rules'
//   keys：{ gemini, openai, anthropic } の API キー。Anthropic：Claude API の SDK（アプリ本体が渡す）
//   runners：テスト用に、AI の呼び出しを差し替える
// 使える AI がひとつもないとき・すべて失敗したときは、決まった手順（rules）で分け、理由を fallback に入れる。

//   exclude：自動のときに試さない AI（ログインしていないと分かっているものを、課題ごとに試し直さないため）
export async function makePlan(task, { provider = 'auto', keys = {}, Anthropic = null, runners = {}, run = null, now = new Date(), exclude = [] } = {}) {
  if (provider === 'rules' || task.noAI) return { task: applyPlan(task, normalizePlan(rulePlan(task)), 'rules', now), provider: 'rules', fallback: task.noAI ? 'この課題はAIに読ませない設定です' : '' }
  if (run) runners = { ...runners, 'claude-cli': run }
  const found = detect(keys)
  const usable = p => !exclude.includes(p) && (runners[p] || (found[p]?.found && found[p].loggedIn !== false))
  const order = provider === 'auto' ? (run ? ['claude-cli'] : AUTO_ORDER.filter(usable)) : [provider]
  const dirs = [...new Set((task.materials ?? []).map(m => path.dirname(m.path)))]
  const call = (p, extra = '') => askProvider(p, { cliPrompt: buildPrompt(task, 'cli') + extra, apiPrompt: buildPrompt(task, 'paste') + extra, dirs, files: PROVIDERS[p]?.kind === 'key' ? attachments(task) : [], keys, Anthropic, runners })
  const errors = []
  for (const p of order) {
    try {
      let plan = normalizePlan(extractJSON(await call(p)))
      // 資料があるのに読まずに終わったら、1 回だけ頼み直す
      if (skippedMaterials(plan, task)) plan = normalizePlan(extractJSON(await call(p, RETRY_NOTE)))
      return { task: applyPlan(task, plan, p, now), provider: p, fallback: '' }
    } catch (e) {
      if (provider !== 'auto') throw e
      errors.push({ provider: p, message: e.message, code: e.code })
    }
  }
  const fallback = errors.length ? errors.map(e => `${PROVIDERS[e.provider]?.name ?? e.provider}：${e.message}`).join(' / ') : 'このPCで使える AI が見つかりませんでした'
  return { task: applyPlan(task, normalizePlan(rulePlan(task)), 'rules', now), provider: 'rules', fallback, code: errors[0]?.code ?? 'none', errors }
}

// 資料があるのに、「資料を開いて確かめる」だけの短いプランで終わったか。過去の課題10件で、10回に2〜4回起きた
export const skippedMaterials = (plan, task) => (task.materials ?? []).length > 0 && (plan.steps ?? []).length <= 3 && plan.steps.every(s => s.kind === 'read' || s.kind === 'check')
export const RETRY_NOTE = '\n\n# 頼み直し\n前の返事は、資料を読まずに「資料を開いて確かめる」だけで終わっていました。資料のファイルをすべて開いて問題を読み、その中身に合わせて分け直してください。\n'

// AI を1つ選んで、文章を渡して返事を受け取る。CLI には資料の場所を教え、API には PDF を添付する
export function askProvider(p, { cliPrompt, apiPrompt = cliPrompt, dirs = [], files = [], keys = {}, Anthropic = null, runners = {} } = {}) {
  if (runners[p]) return runners[p](cliPrompt, { dirs })
  if (p === 'claude-cli') return runClaudeCli(cliPrompt, { dirs })
  if (p === 'codex-cli') return runCodex(cliPrompt, { dirs })
  if (p === 'gemini-cli') return runGeminiCli(cliPrompt, { dirs })
  if (p === 'gemini-api') return runGeminiApi(apiPrompt, { key: keys.gemini, files })
  if (p === 'openai-api') return runOpenAiApi(apiPrompt, { key: keys.openai, files })
  if (p === 'anthropic-api') return runAnthropicApi(apiPrompt, { key: keys.anthropic, files, Anthropic })
  return Promise.reject(new Error(`知らない AI です（${p}）`))
}

// 無料の ChatGPT・Gemini・Claude などに貼って得た返事から、プランを作る
export const planFromText = (task, text, now = new Date()) => applyPlan(task, normalizePlan(extractJSON(text)), 'paste', now)

