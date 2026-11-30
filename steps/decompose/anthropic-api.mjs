// Claude API（Anthropic のキー）で分解する。SDK（@anthropic-ai/sdk）はアプリ本体が読み込んで渡す。
// 資料の PDF は document ブロックで添付する。安全のために断られたときは、サーバー側で別のモデルが続ける（fallbacks）。
export async function runAnthropicApi(prompt, { key, files = [], Anthropic, model = 'claude-opus-5-5' } = {}) {
  if (!Anthropic) throw new Error('Claude API の部品が読み込めませんでした')
  const client = new Anthropic({ apiKey: key })
  const content = [
    ...files.map(f => ({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data }, title: f.name })),
    { type: 'text', text: prompt },
  ]
  let res
  try {
    res = await client.beta.messages.create({
      model,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{ role: 'user', content }],
    })
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw Object.assign(new Error('Claude の API キーが使えません。キーを確かめてください'), { code: 'bad-key' })
    if (e instanceof Anthropic.RateLimitError) throw Object.assign(new Error('Claude API の利用上限に達しました。しばらく待ってください'), { code: 'quota' })
    if (e instanceof Anthropic.APIError) throw new Error(`Claude API が失敗しました（${e.status ?? '接続'}）：${e.message}`.slice(0, 240))
    throw e
  }
  if (res.stop_reason === 'refusal') throw new Error('Claude がこの課題の分解を断りました')
  return res.content.filter(b => b.type === 'text').map(b => b.text).join('')
}
