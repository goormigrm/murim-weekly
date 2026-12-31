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
const scene = el('img.scene', { alt: '', onload() { scene.classList.add('dry') } }), ring = bell()
const ink = (b, img) => { const at = (b.ink ? `books/${b.id}` : 'ink') + '/ink'; return Object.assign(img, { sizes: '(max-width: 700px) 240px, 70vw', srcset: `${at}-s.webp 800w, ${at}.webp 1600w`, src: at + '.webp' }) }
/** 꽂힌 책에 손이 닿으면 큰 표지와 수묵화를 받기 시작한다 */
const reach = (b) => { if (b.cover) new Image().src = `books/${b.id}/cover.webp`; ink(b, new Image()) }
const slot = (b) => {
  const e = el('li', {}, el('button', { ariaPressed: b === picked, ariaLabel: `${b.title}, ${b === picked ? '펼쳐 둔 책' : action(b)}`, onpointerenter() { reach(b) }, onclick() { b === picked ? main.querySelector('.go').focus() : pull(b) } }, cover(b, 'span', true), b === picked ? el('small', {}, '펼쳐 둔 책') : null))
  e.classList.toggle('mark', b !== picked && action(b).startsWith('이어')) // 읽던 책에는 가름끈
  return e
}
/** 다음 책이 꽂히는 날. 2027년 1월 2일까지는 날마다, 그 뒤로는 토요일마다 */
function coming() {
  const day = 86400_000, last = Date.parse(shelf.books[0].date), today = Date.parse(new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10))
  const next = new Date(last < Date.parse('2027-01-02') ? last + day : last + (7 - (new Date(last).getUTCDay() + 1) % 7) * day), left = (next - today) / day
  return left < 0 ? '곧' : left === 0 ? '오늘' : left === 1 ? '내일' : `${next.getUTCMonth() + 1}월 ${next.getUTCDate()}일`
}
/** 책장 끝의 화살표. 그쪽에 책이 더 있을 때만 보이고, 누르면 한 화면쯤 밀린다. 글쇠로는 책을 차례로 짚으면 되므로 읽어 주지 않는다 */
const calm = matchMedia('(prefers-reduced-motion: reduce)')
const more = (way) => el(way < 0 ? 'li.more.left' : 'li.more.right', { ariaHidden: 'true', onclick(e) { const r = e.currentTarget.parentNode; r.scrollBy({ left: way * r.clientWidth * .75, behavior: calm.matches ? 'auto' : 'smooth' }) } })
function edges() {
  const r = main.querySelector('.rack')
  r.classList.toggle('before', r.scrollLeft > 4)
  r.classList.toggle('after', r.scrollLeft + r.clientWidth < r.scrollWidth - 4)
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
    el('ul.rack', { ariaLabel: '책장', onscroll: edges, onwheel(e) { this.scrollLeft += e.deltaY } }, more(-1), el('li.next', {}, `${coming()} 새 책`), ...shelf.books.map(slot), shelf.books.length > 1 ? el('li.hint', { ariaHidden: 'true' }, '뽑아 보세요') : null, more(1)))
  main.querySelector('.rack').scrollLeft = row ?? 0
  edges()
}

/** 책을 뽑는다: 고른 책은 책장에서 올라오며 커지고, 보던 책은 거꾸로 제자리에 꽂힌다 */
let land = () => {}
function pull(b) {
  land()
  const old = picked, from = main.querySelector('.cover .book').getBoundingClientRect(), at = (x) => main.querySelectorAll('.rack .book')[shelf.books.indexOf(x)]
  const out = at(b).getBoundingClientRect()
  picked = b
  show()
  main.querySelector('.go').focus({ preventScroll: true })
  if (calm.matches) return
  const front = main.querySelector('.cover .book'), hole = at(old)
  front.style.visibility = hole.style.visibility = 'hidden'
  const flights = [fly(old, from, hole.getBoundingClientRect(), true), fly(b, front.getBoundingClientRect(), out)]
  land = () => { land = () => {}; flights.forEach((f) => f.box.remove()); front.style.visibility = hole.style.visibility = '' }
  const mine = land
  Promise.allSettled(flights.map((f) => f.run.finished)).then(() => { if (land === mine) mine() })
}
/** 책 하나를 표지 자리(face)와 책장 자리(edge) 사이로 움직인다 */
function fly(b, face, edge, back) {
  const box = el('div.fly', { ariaHidden: 'true' }, cover(b)), k = edge.width / face.width, x = edge.left - face.left, y = edge.top - face.top
  Object.assign(box.style, { left: face.left + 'px', top: face.top + 'px', width: face.width + 'px' })
  document.body.append(box)
  const pose = (x, y, s, turn) => ({ transform: `translate(${x}px, ${y}px) perspective(1200px) scale(${s}) rotateY(${turn}deg)` })
  const steps = [pose(x, y, k, 0), { ...pose(x, y - edge.height * .5, k * 1.15, -24), offset: .3 }, pose(0, 0, 1, 0)]
  return { box, run: box.animate(steps, { duration: 640, easing: 'cubic-bezier(.45, .05, .2, 1)', direction: back ? 'reverse' : 'normal', fill: 'both' }) }
}
if (picked) {
  show()
  addEventListener('resize', edges)
  // 읽던 책이 책장 저쪽에 있으면 그 책이 보이게 밀어 둔다
  const r = main.querySelector('.rack'), mine = r.querySelector('.mark')
  if (mine && mine.offsetLeft + mine.offsetWidth > r.clientWidth - 44) r.scrollLeft = mine.offsetLeft - r.clientWidth / 2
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
navigator.clearAppBadge?.().catch(() => {})
tell('/visit')
