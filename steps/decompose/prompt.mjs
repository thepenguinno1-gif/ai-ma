// 分解を頼む文章を作る。どの AI に渡しても同じ形の JSON が返るようにする。
// mode 'cli'：このPCの CLI（Claude Code・Codex・Gemini CLI）に渡す。資料はファイルの場所を教え、自分で読ませる。
// mode 'paste'：API に添付するか、無料の ChatGPT・Gemini・Claude などに人が貼り付ける。
export function buildPrompt(task, mode = 'cli') {
  const mats = (task.materials ?? []).filter(m => !task.noAI)
  const info = {
    課題名: task.title, 科目: task.courseName ?? task.course, 締切: task.due,
    課題文: task.description ?? '', 授業回: task.section ?? '', 授業回の説明: task.sectionSummary ?? '',
    提出済み: task.submitted ?? '不明', 投稿済み: task.posted ?? '不明',
    講義動画など: (task.related ?? []).map(r => ({ 名前: r.name, 種類: r.type })),
    本人のメモ: (task.notes ?? []).map(n => n.text),
    本人の見積もり: task.estimateHint ? `${task.estimateHint} 分以内` : '未入力',
    実施予定: task.scheduled ?? '未入力',
    取り込み元: task.source === 'notion' ? 'Notion のタスク' : '大学の LMS',
    プロジェクト: task.project ? { 名前: task.project.name, 目的: task.project.purpose || '未入力', 親プロジェクト: task.project.parent ?? 'なし', 締切: task.project.due ?? '未入力' } : 'なし',
    本人が入力した情報: task.inputs ?? {},
  }
  const files = mode === 'cli'
    ? `資料は次のファイルです。必要なものを読んでください（書き込みや実行はしないでください）。\n${mats.map(m => `- ${m.path}（${m.origin ?? '自分で追加'}）`).join('\n') || '- なし'}`
    : `資料は、この後に添付するファイルです：${mats.map(m => m.filename).join('、') || 'なし'}`
  return `課題やタスクを、短い空き時間（AIの回答待ちの3〜8分）に少しずつ進められるよう、行動のステップに分けてください。

# 課題の情報
${JSON.stringify(info, null, 2)}

# 資料
${files}

# 決まり
- 本人の見積もりがあれば、ステップの見積もり時間の合計がそれを大きく超えないようにします。
- 課題の解答や文章そのものは書かないでください。出すのは「何をするか」の手順だけです。
- 各ステップは、動詞で終わる具体的な行動を1つ、30字以内で書きます。読めばすぐ手が動く粒度にします。
- 3〜8分で終わり、途中で止めても失うものが少ないステップは fit を "wait" にします。動画の視聴や本文の執筆など、まとまった時間が要るものは "block" にします。
- 長い作業は、骨組み作り・資料のページ決め・条件の確認などを "wait" のステップとして切り出します。
- ステップの数は、作業の量に合わせます。全体で15分ほどのタスクなら1〜3個、1時間ほどなら5〜8個が目安です。小さなタスクを細かく割りすぎないでください。
- 内容が題名だけで分からないタスクは、手順を想像で足さず、「何をするか決める」などの短いステップ1〜2個にとどめます。
- 「Notion で完了にする」「LMS で完了を確かめる」のような記録だけのステップは作りません。完了はアプリが自動で取り込みます。
- doneWhen には「どうなったら区切りか」を1文で書きます。
- uses には使う資料の名前（上の資料一覧の名前そのまま）と、分かればページ範囲を書きます。資料がなく課題文の一部を見る場合は、その場所の短い名前を書きます。URL は書きません。
- 提出済み・投稿済みの情報から、もう済んでいるはずのステップは done を true にします。
- LMS で提出が済んだら当然済んでいるステップには doneBy に "submitted" を、フォーラムへの最初の投稿が済んだら当然済んでいるステップには "posted" を付けます。どちらでも判断できないステップ（ほかの人への返信など）には付けません。
- 課題文に書かれた手前の締切（例：意見は17日まで、コメントは18日まで）があれば、title に含めます。
- 見積もりに必要なのに分からない情報（動画の長さなど）は asks に入れ、該当ステップの estimateMin は null、needs に asks の key を書きます。why には、入力すると何が良くなるかを書きます。

# 出力
次の形の JSON だけを返してください。説明文は不要です。
{"steps":[{"id":"s1","title":"…","kind":"read|watch|write|solve|submit|check","estimateMin":5,"fit":"wait|block","doneWhen":"…","uses":[{"name":"資料名","pages":"3-7"}],"after":["前提のステップのid"],"needs":"asksのkey（あれば）","doneBy":"submitted|posted（あれば）","done":false}],"asks":[{"key":"video:名前","label":"何を知りたいか","unit":"分","why":"入力すると何が良くなるか"}],"note":"補足（あれば）"}
`
}
