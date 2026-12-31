import { app, bell, call, cover, el, FREE, shelf, store, tell } from './shared.js'

const main = document.getElementById('shelf')

/** 읽던 책이면 얼마나 읽었는지 */
const action = (b) => {
  const pos = store.get('pos:' + b.id)
  return !pos?.page ? '읽기' : pos.done ? '다시 읽기' : `이어 읽기 ${pos.pct}%`
}

/** 별점과 후속작 바람은 서버가 대답하면 덧붙인다. 책은 기다리지 않고 먼저 놓는다 */
let stats = null
const facts = (b) => {
  const s = stats?.[b.id]
  return [`약 ${b.minutes}분`, b.audio && '듣기 있음', s?.n && `★ ${s.avg.toFixed(1)} (${s.n}명)`, b.sequel ? '후속작 나옴' : s?.votes && `후속작 바람 ${s.votes}/${shelf.sequelAt}`]
    .filter(Boolean).map((t) => el('span', {}, t))
}

/** 고른 책은 위에 펼쳐 놓고, 나머지는 모두 아래 책장에 꽂아 둔다. 새 책이 왼쪽이다 */
let picked = shelf.books[0]
const scene = el('img.scene', { alt: '', onload() { scene.classList.add('dry'); early() } }), ring = bell()
const ink = (b, img) => { const at = (b.ink ? `books/${b.id}` : 'ink') + '/ink'; return Object.assign(img, { sizes: '(max-width: 700px) 240px, 70vw', srcset: `${at}-s.webp 800w, ${at}.webp 1600w`, src: at + '.webp' }) }
/** 첫 화면이 다 뜨면 다른 책의 작은 표지를 미리 받는다. 뽑는 순간 빈 책이 나오지 않게 */
let early = () => { early = () => {}; for (const b of shelf.books) if (b.cover) new Image().src = `books/${b.id}/small.webp` }
/** 책등에 손이 닿으면 큰 표지와 수묵화를 받기 시작한다 */
const reach = (b) => { if (b.cover) new Image().src = `books/${b.id}/cover.webp`; ink(b, new Image()) }
/** 책등. 여섯 자가 넘는 제목은 두 줄로, 두 줄의 길이가 가장 비슷한 띄어쓰기에서 나눈다 */
const spine = (b) => {
  const cuts = [...b.title.matchAll(/ /g)].map((m) => [b.title.slice(0, m.index), b.title.slice(m.index + 1)]), tall = ([x, y = '']) => Math.max(x.length, y && y.length + 1)
  const lines = b.title.length > 6 && cuts.length ? cuts.reduce((a, c) => tall(c) < tall(a) ? c : a) : [b.title]
  const e = el('span.spine', {}, el('strong', {}, ...lines.map((l) => el('i', {}, l))))
  e.style.setProperty('--long', tall(lines) * .82 + .2)
  return e
}
const slot = (b) => {
  const e = el('li', {}, el('button', { ariaPressed: b === picked, ariaLabel: `${b.title}, ${b === picked ? '펼쳐 둔 책' : action(b)}`, onpointerenter() { reach(b) }, onclick() { b === picked ? main.querySelector('.go').focus() : pull(b) } }, spine(b), b === picked ? el('small', {}, '펼쳐 둔 책') : null))
  e.style.setProperty('--cloth', b.accent)
  e.style.setProperty('--thick', b.minutes) // 긴 이야기일수록 두껍다
  e.classList.toggle('mark', b !== picked && action(b).startsWith('이어')) // 읽던 책에는 가름끈
  return e
}
function show() {
  const b = picked, href = `read.html?b=${b.id}`
  scene.classList.remove('dry')
  ink(b, scene)
  const row = main.querySelector('.rack')?.scrollLeft
  main.replaceChildren(
    el('section.now', {}, scene,
      el('a.cover', { href, ariaLabel: `${b.title} 읽기` }, cover(b)),
      el('div.about', {},
        el('h2', {}, b.title),
        el('p.blurb', {}, b.blurb.replace(/([.?!]["'”’]?) +/g, '$1\n')),
        el('div.start', {}, el('a.go', { href }, action(b)), ring, el('p.facts', {}, ...facts(b))))),
    el('ul.rack', { ariaLabel: '책장', onwheel(e) { this.scrollLeft += e.deltaY } }, ...shelf.books.map(slot), shelf.books.length > 1 ? el('li.hint', { ariaHidden: 'true' }, '뽑아 보세요') : null))
  main.querySelector('.rack').scrollLeft = row ?? 0
}

/** 책을 뽑는다: 고른 책은 책장에서 나오며 돌아서 표지가 되고, 보던 책은 거꾸로 제자리에 꽂힌다 */
let land = () => {}
function pull(b) {
  land()
  const old = picked, from = main.querySelector('.cover .book').getBoundingClientRect(), at = (x) => main.querySelectorAll('.rack .spine')[shelf.books.indexOf(x)]
  const out = at(b).getBoundingClientRect()
  picked = b
  show()
  main.querySelector('.go').focus({ preventScroll: true })
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const front = main.querySelector('.cover .book'), hole = at(old)
  front.style.visibility = hole.style.visibility = 'hidden'
  const flights = [fly(old, from, hole.getBoundingClientRect(), true), fly(b, front.getBoundingClientRect(), out)]
  land = () => { land = () => {}; flights.forEach((f) => f.box.remove()); front.style.visibility = hole.style.visibility = '' }
  const mine = land
  Promise.allSettled(flights.map((f) => f.run.finished)).then(() => { if (land === mine) mine() })
}
/** 표지와 책등 두 면을 붙인 책 하나를 표지 자리(face)와 책장 자리(edge) 사이로 움직인다 */
function fly(b, face, edge, back) {
  const side = spine(b), box = el('div.fly', { ariaHidden: 'true' }, cover(b), side), k = edge.height / face.height
  Object.assign(box.style, { left: face.left + 'px', top: face.top + 'px', width: face.width + 'px', height: face.height + 'px' })
  Object.assign(side.style, { width: edge.width + 'px', height: edge.height + 'px', left: -edge.width + 'px', transform: `rotateY(-90deg) scale(${1 / k})` })
  box.style.setProperty('--cloth', b.accent)
  box.style.setProperty('--book', edge.height + 'px')
  document.body.append(box)
  const pose = (x, y, s, turn) => ({ transform: `translate(${x}px, ${y}px) perspective(1600px) scale(${s}) rotateY(${turn}deg)` })
  const x = edge.right - face.left, y = edge.top - face.top
  const steps = [pose(x, y, k, 90), { ...pose(x, y - edge.height * .45, k * 1.12, 82), offset: .3 }, pose(0, 0, 1, 0)]
  return { box, run: box.animate(steps, { duration: 720, easing: 'cubic-bezier(.45, .05, .2, 1)', direction: back ? 'reverse' : 'normal', fill: 'both' }) }
}
if (picked) {
  show()
  call('/stats').then((s) => { stats = s; main.querySelector('.facts').replaceChildren(...facts(picked)) }).catch(() => {})
} else main.replaceChildren(el('p.note', {}, '첫 이야기를 쓰는 중입니다.'))
// 폰, 패드: 읽기를 누르면 전체 화면으로 연다. 다른 주소로 넘어가면 전체 화면이 풀리므로 이 자리에서 읽는 화면으로 갈아 끼운다
if (matchMedia('(pointer: coarse)').matches && document.fullscreenEnabled && !app) main.addEventListener('click', async (e) => {
  const a = e.target.closest('a')
  if (!a) return
  e.preventDefault()
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
  try {
    const next = new DOMParser().parseFromString(await (await fetch(a.href)).text(), 'text/html')
    history.pushState(null, '', a.href)
    addEventListener('popstate', () => location.reload())
    document.body = next.body
    document.head.append(Object.assign(document.createElement('script'), { textContent: next.head.querySelector('script').textContent }))
    await import('./reader.js')
  } catch { location.href = a.href }
})
document.getElementById('notice').textContent = FREE + '\n철면수심의 이름과 캐릭터는 철면수심 님의 것이며, 허락을 받아 썼습니다.'
tell('/visit')
