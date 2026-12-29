import { call, cover, el, FREE, shelf, store, tell } from './shared.js'

const main = document.getElementById('shelf')

/** 읽던 책이면 얼마나 읽었는지 */
const action = (b) => {
  const pos = store.get('pos:' + b.id)
  return !pos?.page ? '읽기' : pos.done ? '다시 읽기' : `이어 읽기 ${pos.pct}%`
}

const facts = (b) => el('p.facts', { id: 'f' + b.id }, el('span', {}, `약 ${b.minutes}분`), b.sequel ? el('span', {}, '후속작 나옴') : null)
/** 별점과 후속작 바람은 서버가 대답하면 덧붙인다. 책은 기다리지 않고 먼저 놓는다 */
call('/stats').then((stats) => {
  for (const b of shelf.books) {
    const s = stats?.[b.id], p = document.getElementById('f' + b.id)
    if (s?.n) p.children[0].after(el('span', {}, `★ ${s.avg.toFixed(1)} (${s.n}명)`))
    if (s?.votes && !b.sequel) p.append(el('span', {}, `후속작 바람 ${s.votes}/${shelf.sequelAt}`))
  }
}).catch(() => {})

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
