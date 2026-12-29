import { call, cover, el, FREE, shelf, store, tell } from './shared.js'

const main = document.getElementById('shelf')
const stats = await Promise.race([call('/stats').catch(() => null), new Promise((ok) => setTimeout(ok, 2500))]) ?? {}

/** 읽던 책이면 얼마나 읽었는지 */
const action = (b) => {
  const pos = store.get('pos:' + b.id)
  return !pos?.page ? '읽기' : pos.done ? '다시 읽기' : `이어 읽기 ${pos.pct}%`
}

function facts(b) {
  const s = stats[b.id]
  return el('p.facts', {}, el('span', {}, `약 ${b.minutes}분`),
    s?.n ? el('span', {}, `★ ${s.avg.toFixed(1)} (${s.n}명)`) : null,
    b.sequel ? el('span', {}, '후속작 나옴') : s?.votes ? el('span', {}, `후속작 바람 ${s.votes}/${shelf.sequelAt}`) : null)
}

const [now, ...past] = shelf.books
if (!now) main.replaceChildren(el('p.note', {}, '첫 이야기를 쓰는 중입니다.'))
else {
  const href = (b) => `read.html?b=${b.id}`
  main.replaceChildren(
    el('section.now', {},
      el('a.cover', { href: href(now), ariaLabel: `${now.title} 읽기` }, cover(now)),
      el('h2', {}, now.title),
      el('div.start', {}, facts(now), el('a.go', { href: href(now) }, action(now))),
      el('p.blurb', {}, now.blurb.replace(/([.?!]["'”’]?) +/g, '$1\n')),
      now.note ? el('p.fan', {}, now.note.replace(/([.]) +/g, '$1\n')) : null),
    ...(past.length ? [el('h2.past', {}, '지난 이야기'), el('ul.grid', {}, ...past.map((b) =>
      el('li', {}, el('a', { href: href(b) }, cover(b), el('strong', {}, b.title), el('span.logline', {}, b.logline), facts(b), el('span.mini', {}, action(b))))))] : []))
}
document.querySelector('.foot').append(el('p.free', {}, FREE))
tell('/visit')
