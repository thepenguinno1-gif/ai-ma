// 資料を見る専用ウインドウ。PDF・画像・保存した案内ページはこの中に表示し、ほかの形式は外のアプリへ渡す。
const $ = s => document.querySelector(s)
viewer.onShow(p => {
  document.title = `${p.name} – 資料`
  document.querySelector('header').style.setProperty('--h', p.hue ?? 25)
  $('#name').textContent = p.name
  $('#meta').textContent = [p.task, p.origin, p.pages ? `このステップで使うのは ${p.pages} ページ` : ''].filter(Boolean).join('　・　')
  $('#web').hidden = !p.hasWeb
  const frame = $('#frame')
  const inline = p.kind === 'pdf' || p.kind === 'html' || p.kind === 'image' || p.kind === 'text'
  frame.style.display = inline ? 'block' : 'none'
  $('#fallback').style.display = inline ? 'none' : 'flex'
  if (inline) {
    // 保存した HTML は LMS から取ったままなので、スクリプトは動かさない
    if (p.kind === 'html') frame.setAttribute('sandbox', '')
    else frame.removeAttribute('sandbox')
    frame.src = p.fileUrl
  } else {
    frame.removeAttribute('src')
    $('#why').textContent = `${p.ext.toUpperCase()} のファイルです。PowerPoint や Word などのアプリで開けます。`
  }
})
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]')
  if (b) viewer.act(b.dataset.act)
})
viewer.ready()
