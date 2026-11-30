// AI を使わない分解。課題の種類と、取れている情報だけから決まった手順を作る。
// AI が使えないとき（未ログイン、通信なし、無料の利用枠切れ）でも、最低限のステップが出るようにする。
const videoKey = r => `video:${r.name}`

// 大学の課題以外（Notion のタスクなど）：中身が分からないので、「最初の一手を決める」と「本体」の2つにする。
// 本人が所要時間を入れていればそれを使い、なければ質問する。
function genericPlan(task) {
  const est = Number(task.inputs?.['estimate']) || task.estimateHint || null
  const asks = est ? [] : [{ key: 'estimate', label: `「${task.title}」にかかる時間`, unit: '分', why: '間に合うかどうかの判定に入れられ、待ち時間に出せる長さかどうかも分かります' }]
  return {
    steps: [
      { id: 's1', title: '最初の一手を1行で書く', kind: 'write', estimateMin: 3, fit: 'wait', doneWhen: '何から始めるかが1行で書けている' },
      { id: 's2', title: task.title, kind: 'check', estimateMin: est, fit: est && est <= 8 ? 'wait' : 'block', doneWhen: '終わったと言える状態になった', after: ['s1'], needs: est ? undefined : 'estimate' },
    ],
    asks, note: '決まった手順で作りました（AI は使っていません）',
  }
}

export function rulePlan(task) {
  if (task.source && task.source !== 'moodle-ical') return genericPlan(task)
  const steps = []
  const asks = []
  // by：LMS がこの状態になったら自動で済みにできる。フォーラムは最初の投稿まで、ふつうの課題は提出まで
  let by = null
  const add = s => { steps.push({ id: `s${steps.length + 1}`, doneBy: by ?? undefined, ...s }); return steps[steps.length - 1].id }
  const inputs = task.inputs ?? {}
  const pdfs = (task.materials ?? []).filter(m => /\.(pdf|pptx?|docx?)$/i.test(m.filename ?? ''))
  const videos = (task.related ?? []).filter(r => /mediasite|video|kaltura|panopto|h5p/i.test(r.type))
  const isForum = task.kind === 'due' || /forum/.test(task.url ?? '')
  const finished = task.submitted === true

  by = isForum ? 'posted' : 'submitted'
  const read = add({ title: '課題文を読み、出すものと条件を3行でメモする', kind: 'read', estimateMin: 4, fit: 'wait', doneWhen: '提出物・字数や形式・締切の3点が書けている', done: finished || task.posted === true })
  const watched = videos.map(v => {
    const min = Number(inputs[videoKey(v)])
    if (!min) asks.push({ key: videoKey(v), label: `${v.name} の長さ`, unit: '分', why: '視聴にかかる時間を見積もりに入れられ、まとまった時間がどれだけ必要かを正しく出せます' })
    return add({ title: `講義動画「${v.name}」を見る`, kind: 'watch', estimateMin: min || null, fit: 'block', doneWhen: '最後まで見て、気になった点を1つメモした', uses: [{ name: v.name }], needs: min ? undefined : videoKey(v), done: finished || task.posted === true })
  })
  const skim = pdfs.slice(0, 3).map(m => add({ title: `資料「${m.filename}」で、課題に関係するページに印を付ける`, kind: 'read', estimateMin: 6, fit: 'wait', doneWhen: '使うページを3か所まで決めた', uses: [{ name: m.filename }], after: [read], done: finished || task.posted === true }))
  const outline = add({ title: '書く内容の骨組みを3〜5行で書く', kind: 'write', estimateMin: 5, fit: 'wait', doneWhen: '見出しか要点が3つ以上並んでいる', after: [read, ...skim], done: finished || task.posted === true })
  if (isForum) {
    const post = add({ title: '自分の意見を清書して投稿する', kind: 'write', estimateMin: 15, fit: 'block', doneWhen: 'フォーラムに投稿が表示されている', after: [outline, ...watched], done: task.posted === true })
    by = null // 返信したかどうかは LMS から分からないので、ここから先は自分で完了を押す
    const others = add({ title: 'ほかの人の投稿を2件読み、コメントしたい点を1つずつメモする', kind: 'read', estimateMin: 5, fit: 'wait', doneWhen: 'コメント先を1件決めた', after: [post] })
    add({ title: '1件にコメントを書いて投稿する', kind: 'write', estimateMin: 6, fit: 'wait', doneWhen: 'コメントが表示されている', after: [others] })
  } else {
    const body = add({ title: '本文を書く', kind: 'write', estimateMin: 30, fit: 'block', doneWhen: '骨組みの各項目に本文が入っている', after: [outline, ...watched], done: finished })
    const check = add({ title: '条件（字数・形式・名前）を満たしているか見直す', kind: 'check', estimateMin: 4, fit: 'wait', doneWhen: '最初のメモの3点をすべて確かめた', after: [body], done: finished })
    add({ title: 'ファイルを提出し、提出済みの表示を確かめる', kind: 'submit', estimateMin: 3, fit: 'wait', doneWhen: 'LMS に「提出済み」と出ている', after: [check], done: finished })
  }
  return { steps, asks, note: '決まった手順で作りました（AI は使っていません）' }
}
