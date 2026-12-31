import { app, bell, call, cover, el, FREE, GUEST, ink, readerId, shelf, stars, store, tell, toast } from './shared.js'

const $ = (id) => document.getElementById(id)
const view = $('view'), flow = $('flow'), after = $('after')
const id = early.id ?? ''
const entry = shelf.books.find((b) => b.id === id)
if (!entry) location.replace('./')
const book = await early.book.then((r) => r.json())
await early.fonts // 이 책의 글꼴 표가 먼저 있어야 조각 글꼴을 헛받지 않는다
document.title = `${book.title} | 주간강호`
history.scrollRestoration = 'manual'

/** 곧은 따옴표를 책에서 쓰는 굽은 따옴표로 */
const quotes = (t) => t.replace(/"([^"]*)"/g, '“$1”').replace(/'([^']*)'/g, '‘$1’')

// ---------- 본문 깔기: 표지, 그리고 장마다 그림 한 쪽과 글 ----------
const front = el('div.plate.front', {}, cover(entry, 'div'))
flow.append(front)
const paras = [front] // 문단 요소. 읽던 자리는 문단 번호로 기억한다
const chapters = book.chapters.map((c, i) => {
  const img = el('img', { alt: c.image ? c.alt : '', decoding: 'async' })
  const open = el('header.plate.' + (c.image ? 'art' : 'ink'), {}, img,
    el('h2', {}, el('small', {}, `${i + 1}장`), c.title))
  const ps = c.text.map((t) => (t === '* * *' ? el('p.brk', {}, '＊') : el('p', {}, quotes(t))))
  flow.append(open, ...ps)
  const first = paras.push(open, ...ps) - ps.length - 1 // 이 장의 첫 문단 번호(장 제목 쪽)
  return { title: c.title, open, first, img, src: c.image ? `books/${id}/${c.image}` : ink(id, i) }
})
/** 그림은 n 쪽이 든 장과 그 다음 장 것만 받는다 */
function bring(n) {
  const i = chapters.findLastIndex((c) => c.from <= n)
  for (const c of chapters.slice(Math.max(i, 0), i + 2)) if (!c.img.src) c.img.src = c.src
}

// ---------- 쪽 나누기 ----------
const pos = store.get('pos:' + id, {}), away = Date.now() - pos.at // 떠나 있던 시간
if (pos.done || pos.p === undefined) Object.assign(pos, { p: 0, page: 0, pages: 0, pct: 0, done: false }) // 다 읽은 책을 다시 열면 처음부터
let W = 1, pages = 1, page = 0, moving = false, atEnd = false, ended = false, shown
const sound = new Audio()
let secs = 0, turned = 0, touched = Date.now(), seen = new Set()
const at = (x) => { const r = view.getBoundingClientRect(); return Math.max(0, Math.floor(((x - r.left) * W / r.width + view.scrollLeft + 1) / W)) } // 쪽을 줄여 놓았을 때도 맞게
const pageOf = (e) => at(e.getBoundingClientRect().left)
const endPageOf = (e) => at(e.getBoundingClientRect().right - 2)

function layout() {
  moving = true
  W = view.clientWidth
  const two = W >= 860 && W > view.clientHeight
  const pad = Math.round(Math.min(56, Math.max(22, W * (two ? 0.045 : 0.07))))
  const col = two ? W / 2 - pad * 2 : W - pad * 2
  Object.assign(flow.style, { columnWidth: col + 'px', columnGap: pad * 2 + 'px', marginLeft: pad + 'px', width: W - pad * 2 + 'px' })
  flow.classList.toggle('two', two)
  const form = `${Math.round(col)}/${look.size}`
  if ((pos.form ?? form) !== form) pos.pages = 0 // 화면이나 글자가 달라졌는데 쪽수만 우연히 같을 수 있다
  pos.form = form
  const before = pages
  pages = endPageOf(paras.at(-1)) + 1
  if (pages !== before) seen = new Set() // 쪽 번호가 달라졌다
  after.style.left = pages * W + 'px'
  after.style.width = W + 'px'
  view.querySelectorAll('.snap').forEach((s) => s.remove())
  for (let i = 0; i <= pages; i++) {
    const s = el('i.snap')
    s.style.left = i * W + 'px'
    view.append(s)
  }
  for (const c of chapters) c.from = pageOf(c.open)
  // 화면과 글자가 그대로면 바로 그 쪽, 달라졌으면 읽던 문단이 있는 쪽
  go(atEnd ? pages : pos.pages === pages ? pos.page : Math.min(pageOf(paras[pos.p] ?? paras[0]), pages - 1), true)
  fit()
  requestAnimationFrame(() => { moving = false; settle() })
}

const still = matchMedia('(prefers-reduced-motion: reduce)')
let goal = 0 // 넘어가는 중에 또 눌러도 한 쪽씩 더 가게
function go(n, now) {
  goal = Math.min(Math.max(n, 0), pages)
  bring(goal)
  if (!moving) mark(goal) // 넘어가는 사이에 글꼴이 도착해 쪽을 다시 짜도 가려던 곳으로 간다
  view.scrollTo({ left: goal * W, behavior: now || still.matches || Math.abs(goal - page) > 3 ? 'instant' : 'smooth' })
}

/** n 쪽을 읽던 자리로 삼는다 */
function mark(n) {
  atEnd = n >= pages
  if (atEnd) { // 평 쪽은 읽던 자리로 치지 않는다. 마지막 쪽에서 넘어왔을 때만 다 읽은 것
    if (pos.pages === pages && pos.page === pages - 1) Object.assign(pos, { done: true, pct: 100 })
  } else {
    if (pages === pos.pages && n !== pos.page) { // 화면이나 글자가 바뀐 것이면 읽던 문단을 그대로 둔다
      const first = paras.findIndex((p) => endPageOf(p) >= n)
      pos.p = pageOf(paras[first]) < n && pageOf(paras[first + 1] ?? paras[first]) === n ? first + 1 : first
    }
    Object.assign(pos, { page: n, pages, pct: pos.done ? 100 : Math.min(99, Math.round((n / pages) * 100)) })
  }
}

const titleAt = (n) => (chapters.findLast((c) => c.from <= n) ?? book).title
const slide = $('slide'), num = $('num'), tip = $('tip')
/** 넘기기가 멈춘 자리에서: 자리 저장, 아래 막대 */
function settle() {
  if (moving) return
  page = goal = Math.round(view.scrollLeft / W)
  bring(page)
  mark(page)
  pos.at = Date.now()
  store.set('pos:' + id, pos)
  touched = Date.now()
  if (!atEnd && !seen.has(page)) { seen.add(page); turned++ } // 멈춰서 본 서로 다른 쪽만 센다
  $('where').textContent = atEnd ? '평점' : titleAt(page)
  $('say').textContent = atEnd ? '읽던 곳' : '평점'
  $('say').classList.toggle('back', atEnd)
  $('of').textContent = slide.max = pages
  if (document.activeElement !== num) num.value = atEnd ? '' : page + 1
  slide.value = page + 1
  slide.style.setProperty('--at', Math.min(page / (pages - 1), 1))
  $('prev').disabled = page === 0
  $('next').disabled = atEnd
  if (atEnd) sound.pause()
  else if (!sound.paused && here() !== page) cue(page) // 듣다가 쪽을 넘기면 소리도 그 쪽부터
  rest.hidden = !hearing || !sound.paused || atEnd
  if (atEnd !== ended) { ended = atEnd; bars(atEnd || !rest.hidden) } // 평점 쪽에서는 '읽던 곳' 이 보여야 한다
  if (atEnd && shown !== pos.done) { shown = pos.done; ending() }
}

// ---------- 얼마나 읽었는지 세기 (관리자 화면) ----------
setInterval(() => { if (!atEnd && (!sound.paused || !document.hidden && Date.now() - touched < 180_000)) secs++ }, 1000) // 3분 넘게 안 넘기면 자리를 비운 것. 듣는 동안은 화면을 꺼도 센다
function report() {
  if (!secs && !turned) return
  tell('/read', { book: id, secs, turned, pct: pos.pct })
  secs = turned = 0
}
setInterval(report, 300_000)

let timer
view.addEventListener('scroll', () => { clearTimeout(timer); timer = setTimeout(settle, 120) }, { passive: true })
addEventListener('pagehide', () => { settle(); report() })
document.addEventListener('visibilitychange', () => { if (document.hidden) { settle(); report() } })

// ---------- 전체 화면: 폰과 패드에서는 늘 이것으로 시작한다. 글만 남고, 가운데를 누르면 위아래 막대가 나온다 ----------
let full = matchMedia('(pointer: coarse)').matches
const bars = (on) => { document.body.classList.toggle('bars', on); document.getElementById('toast')?.remove(); fit() }
const rest = $('rest'), bar = document.querySelector('.bar'), foot = document.querySelector('.progress')
/** 막대나 안내가 글을 가리면 쪽을 통째로 줄여 그 사이에 맞춘다. 쪽을 다시 나누지 않으니 보던 줄이 그대로 있다 */
function fit() {
  const y = view.offsetTop, h = view.offsetHeight, over = full && document.body.classList.contains('bars')
  const top = over ? Math.max(y, bar.offsetHeight + 4) : y, end = over ? innerHeight - foot.offsetHeight - 4 : y + h
  const k = Math.min(1, (Math.min(y + h, end) - (rest.hidden || full && !over ? 0 : rest.offsetHeight + 12) - top) / h)
  view.style.transform = k < 1 ? `translateY(${top - y}px) scale(${k})` : ''
}
/** 브라우저의 주소 줄까지 걷는다. 손이 닿은 뒤에만 되고, 아이폰 사파리에는 없는 기능이라 그때는 우리 막대만 걷힌다 */
function fill() {
  if (app || !document.fullscreenEnabled || document.fullscreenElement) return false
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
  return true
}
function focus(on) {
  full = on
  document.body.classList.toggle('full', on)
  $('full').ariaLabel = on ? '전체 화면 나가기' : '전체 화면'
  if (!on && document.fullscreenElement) document.exitFullscreen()
}
if (full) {
  $('full').hidden = false
  $('full').onclick = () => { if (!full) fill(); focus(!full) }
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && full) focus(false) }) // 뒤로 단추로 풀었을 때
  focus(true)
  if (!store.get('hint')) { store.set('hint', 1); toast(`가운데를 누르면 메뉴${entry.audio ? '와 듣기가' : '가'} 나옵니다`).style.pointerEvents = 'none' } // 안내 위를 눌러도 메뉴가 나오게
}

// ---------- 넘기기: 밀기(브라우저 기본), 양옆 누르기, 단추, 글쇠 ----------
$('prev').onclick = () => go(goal - 1)
$('next').onclick = () => go(goal + 1)
view.addEventListener('click', (e) => {
  if (after.contains(e.target) || String(getSelection())) return
  const now = full && fill() // 전체 화면으로 바뀌면 부드럽게 넘어가던 것이 취소되니 그때는 바로 넘긴다
  if (hearing && !atEnd) return sound.paused ? resume(e) : sound.pause()
  const r = view.getBoundingClientRect(), x = (e.clientX - r.left) / r.width
  if (x >= 0.3 && x <= 0.7) return bars(!document.body.classList.contains('bars'))
  bars(false)
  go(goal + (x < 0.3 ? -1 : 1), now)
})
view.addEventListener('touchmove', () => { if (!atEnd && rest.hidden) bars(false) }, { passive: true })
let rolled = 0
view.addEventListener('wheel', (e) => { // 바퀴 한 칸에 한 쪽. 판을 쓸어 줄줄이 오는 것은 한 번으로 친다
  if (after.contains(e.target) || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
  if (e.timeStamp - rolled > 120) go(goal + Math.sign(e.deltaY))
  rolled = e.timeStamp
}, { passive: true })
addEventListener('keydown', (e) => {
  if (document.querySelector('dialog') || e.target.matches('input, textarea') || e.key === ' ' && e.target.matches('button, a')) return
  const to = { ArrowRight: goal + 1, PageDown: goal + 1, ' ': goal + 1, ArrowLeft: goal - 1, PageUp: goal - 1, Home: 0, End: pages - 1 }[e.key]
  if (to === undefined) return
  e.preventDefault()
  go(to)
})

// ---------- 아래 막대: 누르거나 끌면 그 쪽으로, 숫자를 적어도 그 쪽으로 ----------
slide.oninput = () => { // 끄는 동안에는 어디쯤인지만 보여 주고, 손을 떼면 간다
  const n = slide.value - 1, at = n / (pages - 1)
  slide.style.setProperty('--at', at)
  num.value = slide.value
  tip.textContent = `${titleAt(n)} · ${slide.value}쪽`
  tip.style.setProperty('--at', at)
  tip.hidden = false
}
slide.onchange = () => {
  tip.hidden = true
  go(slide.value - 1, true)
  settle()
  if (!slide.matches(':focus-visible')) view.focus({ preventScroll: true }) // 누른 뒤에도 글쇠로 넘길 수 있게
}
num.onfocus = () => num.select()
num.onchange = () => {
  const n = parseInt(num.value, 10)
  if (n) go(Math.min(Math.max(n, 1), pages) - 1, true)
  num.value = goal < pages ? goal + 1 : ''
}
$('jump').onsubmit = (e) => { e.preventDefault(); num.blur(); view.focus({ preventScroll: true }) }

// ---------- 듣기: 지금 쪽부터 읽어 주고, 읽는 문단을 따라 쪽이 저절로 넘어간다 ----------
let tape = null, hearing = false, reel = -1, lit = null, aim = -1 // 문단마다의 시각표, 소리가 걸린 장, 읽는 중인 문단, 목차에서 고른 장
const high = (rs) => rs.reduce((a, r) => a + r.height, 0)
/** k 번째 문단에서 소리가 시작하는 때와 길이 */
const span = (k) => {
  const i = chapters.findLastIndex((c) => c.first <= k), { starts, secs } = tape.chapters[i], n = k - chapters[i].first
  return { i, from: starts[n], len: (starts[n + 1] ?? secs) - starts[n] }
}
/** 듣다가 멈춘 채로 화면을 누르면: 글이면 누른 문장부터, 빈 곳이면 '듣기' 를 누른 것과 같다 */
function resume(e) {
  const k = paras.indexOf(e.target.closest('#flow > *'))
  if (k > 0) {
    const { i, from } = span(k), n = k - chapters[i].first, spot = document.caretPositionFromPoint?.(e.clientX, e.clientY), old = spot ? null : document.caretRangeFromPoint?.(e.clientX, e.clientY)
    const letter = spot?.offset ?? old?.startOffset ?? 0, cut = tape.chapters[i].cuts.findLast((c) => c[0] === n && c[1] <= letter)
    wind(i, cut?.[2] ?? from)
  } else if (here() !== goal) cue(goal)
  play()
}
function play() {
  sound.play().catch(() => {})
  if (full) bars(false)
}
/** 지금 소리가 나는 쪽. 문단이 여러 쪽에 걸치면 읽은 만큼 들어간 쪽 */
function here() {
  if (reel < 0) return -1
  const { starts } = tape.chapters[reel], n = Math.max(starts.findLastIndex((t) => t <= sound.currentTime + .05), 0)
  const p = paras[chapters[reel].first + n], { from, len } = span(chapters[reel].first + n), rs = [...p.getClientRects()]
  if (p !== lit) { lit?.classList.remove('lit'); lit = p; p.classList.add('lit') }
  let left = (sound.currentTime - from) / len * high(rs)
  return at((rs.find((r) => (left -= r.height) < 0) ?? rs.at(-1)).left)
}
/** n 쪽에서 시작하는 첫 문단에 소리를 맞춘다. 한 문단이 쪽을 다 채웠으면 그만큼 들어간 곳 */
function cue(n) {
  if (chapters[aim]?.from === n) return wind(aim, 0) // 펼친 두 쪽의 왼쪽에 앞 장 끝이 남아 있어도 고른 장부터
  let k = paras.findIndex((p, j) => j && pageOf(p) >= n), skip = 0
  if (pageOf(paras[k] ?? paras[0]) !== n && n) {
    k = (k < 0 ? paras.length : k) - 1
    const rs = [...paras[k].getClientRects()]
    skip = high(rs.filter((r) => at(r.left) < n)) / high(rs) + .001
  }
  const { i, from, len } = span(k)
  wind(i, from + len * skip)
}
function wind(i, t) {
  if (i === reel && sound.readyState) { sound.currentTime = t; return }
  reel = i
  const playing = !sound.paused || sound.ended
  sound.src = `${shelf.audio}/${id}/${String(i + 1).padStart(2, '0')}.mp3?v=${tape.v}#t=${t.toFixed(2)}`
  if (playing) sound.play().catch(() => {})
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: `${i + 1}장 ${chapters[i].title}`, artist: book.title, album: '주간강호', artwork: [{ src: `books/${id}/cover.webp`, type: 'image/webp' }] })
}
let sleep = 0 // 이때가 되면 듣기를 멈춘다
$('doze').onchange = (e) => { sleep = e.target.checked ? Date.now() + 30 * 60_000 : 0 }
sound.ontimeupdate = () => {
  if (sleep && Date.now() > sleep) { sleep = 0; $('doze').checked = false; sound.pause() }
  if (sound.paused || moving || goal !== page || atEnd) return
  const n = here()
  if (n === page) return
  go(n)
  if (document.hidden) { view.scrollLeft = n * W; settle() } // 화면이 꺼져 있으면 넘기기가 멈춘 줄을 브라우저가 알려 주지 않는다
}
sound.onended = () => {
  if (reel + 1 < chapters.length) wind(reel + 1, 0)
  else go(pages)
}
sound.onplay = sound.onpause = () => {
  if (sound.ended && reel + 1 < chapters.length) return // 장이 바뀌는 사이
  hearing = !sound.ended
  rest.hidden = !hearing || !sound.paused || atEnd
  if (full && !rest.hidden) bars(true)
  else fit()
  $('play').classList.toggle('on', !sound.paused)
  $('play').lastElementChild.textContent = sound.paused ? '듣기' : '멈춤'
  touched = Date.now()
}
sound.onerror = () => { reel = -1; hearing = false; rest.hidden = true; fit(); toast('소리를 불러오지 못했습니다.\n잠시 뒤 다시 눌러 주세요.') }
$('play').onclick = () => {
  if (!sound.paused) return sound.pause()
  if (atEnd) $('say').click()
  if (here() !== goal) cue(goal)
  play()
}
$('quit').onclick = () => { // 다시 눈으로 읽기
  hearing = false
  rest.hidden = true
  lit?.classList.remove('lit')
  lit = null
  bars(false)
}
if (entry.audio) fetch(`books/${id}/audio.json`, { cache: 'no-cache' }).then((r) => r.json()).then((t) => { tape = t; $('play').hidden = false; for (const e of document.querySelectorAll('.tape')) e.hidden = false }).catch(() => {})
if ('mediaSession' in navigator) for (const [key, step] of [['previoustrack', -1], ['nexttrack', 1]]) navigator.mediaSession.setActionHandler(key, () => { if (chapters[reel + step]) wind(reel + step, 0) })

// ---------- 평, 목차, 설정(글자 크기, 어두운 바탕, 듣기 빠르기) ----------
$('say').onclick = () => go(!atEnd ? pages : pos.pages === pages ? pos.page : pageOf(paras[pos.p]), true) // 평점 쪽에서 다시 누르면 읽던 곳
$('toc').firstElementChild.append(...chapters.map((c, i) => el('li', {}, el('button', { onclick() { $('toc').hidePopover(); bars(false); aim = i; if (!sound.paused) wind(i, 0); go(c.from, true) } }, c.title))))
const look = store.get('look', { size: 18, theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'hanji' })
function dress() {
  document.documentElement.dataset.theme = look.theme
  flow.style.fontSize = look.size + 'px'
  sound.defaultPlaybackRate = sound.playbackRate = look.speed
  store.set('look', look)
}
const sizes = [...document.getElementsByName('size')]
const near = sizes.reduce((a, b) => (Math.abs(b.value - look.size) < Math.abs(a.value - look.size) ? b : a)) // 예전에 한 칸씩 고른 크기는 가까운 것으로
near.checked = true
look.size = Number(near.value)
for (const r of sizes) r.onchange = () => { look.size = Number(r.value); dress(); layout() }
look.speed ??= 1
for (const r of document.getElementsByName('speed')) { r.checked = Number(r.value) === look.speed; r.onchange = () => { look.speed = Number(r.value); dress() } }
$('night').checked = look.theme === 'night'
$('night').onchange = (e) => { look.theme = e.target.checked ? 'night' : 'hanji'; dress() }

dress()
layout()
new ResizeObserver(() => { if (view.clientWidth !== W || Math.abs(view.clientHeight - tall) > 1) { tall = view.clientHeight; layout() } }).observe(view)
let tall = view.clientHeight
document.fonts.addEventListener('loadingdone', layout) // 글꼴이 늦게 오면 쪽이 달라진다
view.focus({ preventScroll: true })
// 읽다 만 책을 한나절 넘게 있다가 다시 펴면, 앞 장까지의 이야기를 한 번 보여 준다
const past = !pos.done && away > 6 * 3600_000 && book.chapters[chapters.findLastIndex((c) => c.first <= pos.p) - 1]?.so_far
if (past) {
  const d = el('dialog.past', { onclick() { d.close(); if (full) fill() }, onclose() { d.remove(); view.focus({ preventScroll: true }) } }, el('h2', {}, '지난 이야기'), el('p', {}, quotes(past)), el('button.go', {}, '이어 읽기'))
  document.body.append(d)
  d.showModal()
}
call('/open', { book: id, reader: readerId() }).catch(() => {})

// ---------- 평, 별점, 후속작 (책 끝에 있고, 위의 '평점' 으로 언제든 오고 '읽던 곳' 으로 돌아간다) ----------
async function ending() {
  const box = el('div.end', {}, el('h2', {}, pos.done ? '끝까지 읽으셨습니다' : '이 이야기, 어떠셨습니까'))
  after.replaceChildren(box)
  box.prepend(id === GUEST ? el('img', { src: 'ink/face.webp', alt: '국수 그릇을 든 철면수심', width: 750, height: 750 }) : cover(entry, 'div', true))
  const url = new URL(`books/${id}/`, document.baseURI).href
  box.append(el('div.pair', {}, bell(), el('button.bell.share', { type: 'button', async onclick() {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: book.title, text: entry.logline, url })
      await navigator.clipboard.writeText(url)
      toast('주소를 복사했습니다.\n붙여 넣으면 표지가 함께 뜹니다.')
    } catch (e) { if (e.name !== 'AbortError') toast('이 주소를 보내 주세요.\n' + url, 15_000) }
  } }, '친구에게 보내기')))
  if (entry.sequel) box.append(el('a.go', { href: `read.html?b=${entry.sequel}` }, '후속작 읽기'))
  const free = el('p.free', {}, book.note ? `${book.note.replace(/([.]) +/g, '$1\n')}\n\n${FREE}` : FREE)
  if (!shelf.api) return box.append(free)
  const me = { book: id, reader: readerId() }
  const list = el('ul.reviews')
  const say = el('p.say', { role: 'status' })
  const refresh = async () => {
    const d = await call('/reviews?book=' + id)
    list.replaceChildren(...d.reviews.map((r) => el('li', {}, el('span.stars', { ariaLabel: `별 ${r.stars}개` }, stars(r.stars)), el('b', {}, r.nick || '이름 없는 협객'), el('time', {}, r.day), r.text ? el('p', {}, r.text) : null)))
    wish.textContent = d.votes >= shelf.sequelAt ? `후속작을 쓰기로 했습니다 (${d.votes}명이 바람)` : pos.wished ? `후속작을 바라는 사람 ${d.votes}/${shelf.sequelAt}명` : `후속작 내주세요 (${d.votes}/${shelf.sequelAt}명)`
  }
  const send = (path, body, done) => async (e) => {
    e?.preventDefault()
    try {
      await call(path, { ...me, ...body() })
      done()
      store.set('pos:' + id, pos)
      await refresh()
    } catch (err) { say.textContent = err.message }
  }
  const wish = el('button.wish', { disabled: Boolean(pos.wished), onclick: send('/sequel', () => ({}), () => { pos.wished = true; wish.disabled = true; say.textContent = '후속작을 바라는 마음을 전했습니다.' }) }, '후속작 내주세요')
  const form = el('form.review', {},
    el('fieldset', {}, el('legend', {}, '별점'), ...[5, 4, 3, 2, 1].flatMap((n) => [
      el('input', { type: 'radio', name: 'stars', id: 's' + n, value: n, required: true, checked: pos.stars === n }), el('label', { htmlFor: 's' + n, title: `별 ${n}개` }, el('span', {}, `별 ${n}개`))])),
    el('label', {}, '한 줄 평', el('textarea', { name: 'text', maxLength: 500, rows: 3, value: pos.said?.text ?? '' })),
    el('label', {}, '이름 (안 적어도 됩니다)', el('input', { name: 'nick', maxLength: 20, autocomplete: 'off', value: pos.said?.nick ?? '' })),
    el('button.go', {}, pos.stars ? '평 고치기' : '평 남기기'))
  let sent, wait
  const review = (words) => send('/review', () => { const { stars, ...f } = Object.fromEntries(new FormData(form)); return (sent = { stars: Number(stars), ...words(f) }) }, () => {
    pos.stars = sent.stars
    pos.said = { text: sent.text, nick: sent.nick }
    say.textContent = sent.text ? '평을 남겼습니다. 고맙습니다.' : '별점을 남겼습니다. 고맙습니다.'
    form.querySelector('button').textContent = '평 고치기'
  })
  const rate = review(() => pos.said ?? { text: '', nick: '' }), write = review((f) => f)
  form.onsubmit = (e) => { clearTimeout(wait); write(e) }
  form.onchange = (e) => { if (e.target.name === 'stars') { clearTimeout(wait); wait = setTimeout(rate, 300) } } // 별은 누르기만 해도 남는다. 쓰다 만 글은 보내지 않는다
  box.append(form)
  if (!entry.sequel) box.append(wish)
  box.append(say, el('h3', {}, pos.done ? '읽은 이들의 평' : '읽은 이들의 평 (줄거리가 드러날 수 있습니다)'), list, el('h3', {}, '안내'), free)
  refresh().catch((err) => { say.textContent = err.message })
}
