import { app, bell, call, cover, el, FREE, GUEST, shelf, store, tell } from './shared.js'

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

/** 고른 책 한 권을 펼쳐 놓는다. 지난 책은 지우지 않고 아래에 꽂아 두며, 누르면 그 책으로 바뀐다 */
const RECENT = 6 // 이보다 많으면 '모두 보기'로 서가를 편다
const all = document.getElementById('all')
let picked = shelf.books[0]
const scene = document.querySelector('.scene'), ring = bell()
const spine = (b) => el('li', {}, el('button', { ariaPressed: b === picked, onclick() { all.hidePopover(); picked = b; show(); main.querySelector('.go').focus() } },
  cover(b, 'span', true), el('span', {}, el('strong', {}, b.title), el('small', {}, action(b)))))
function show() {
  const b = picked, href = `read.html?b=${b.id}`, n = shelf.books.length
  const land = `ink/${b.id === GUEST ? 'hero' : 'road'}`
  if (scene.getAttribute('src') !== land + '.webp') Object.assign(scene, { srcset: `${land}-1000.webp 1000w, ${land}.webp 1800w`, src: land + '.webp' })
  main.replaceChildren(
    el('section.now', {},
      el('a.cover', { href, ariaLabel: `${b.title} 읽기` }, cover(b)),
      el('div.about', {},
        el('h2', {}, b.title),
        el('p.blurb', {}, b.blurb.replace(/([.?!]["'”’]?) +/g, '$1\n')),
        el('div.start', {}, el('a.go', { href }, action(b)), ring, el('p.facts', {}, ...facts(b))))),
    ...(n > 1 ? [el('ul.row', { ariaLabel: '모든 이야기' }, ...shelf.books.slice(0, RECENT).map(spine),
      n > RECENT ? el('li', {}, el('button.more', { popoverTargetElement: all }, '모두 보기', el('small', {}, `${n}편`))) : null)] : []))
  all.replaceChildren(el('h2', {}, '모든 이야기'), el('ul', {}, ...shelf.books.map(spine)))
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
