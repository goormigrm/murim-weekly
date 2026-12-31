// 두 화면이 같이 쓰는 것: 저장, 서버 부르기, 요소 만들기, 책 표지

/** 이 브라우저에만 남는 저장. 사생활 보호 모드처럼 저장이 막혀도 읽기는 된다. */
export const store = {
  get(key, or) { try { return JSON.parse(localStorage.getItem('murim:' + key)) ?? or } catch { return or } },
  set(key, value) { try { localStorage.setItem('murim:' + key, JSON.stringify(value)) } catch { /* 저장 못 함 */ } },
}

/** 로그인 없이 같은 사람을 알아보는 이름표 (개인정보 아님) */
export function readerId() {
  const id = store.get('reader') ?? crypto.randomUUID()
  store.set('reader', id)
  return id
}

export const shelf = await early.shelf // html 머리에서 미리 부른다
if (shelf.api && location.hostname === 'localhost') shelf.api = 'http://localhost:8798' // 이 PC 의 시험이 실제 서버에 평을 남기지 않게

/** 평과 후속작 서버. 주소가 없으면 null 을 돌려준다. */
export async function call(path, body) {
  if (!shelf.api) return null
  const late = '서버에 닿지 못했습니다. 잠시 뒤 다시 해 주세요.'
  const r = await fetch(shelf.api + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { throw new Error(late) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.error ?? late)
  return d
}

/** 몇 사람이 얼마나 읽는지 세는 신호. 화면을 닫는 순간에도 나가고, 실패해도 그만이다 */
export const tell = (path, body) => shelf.api && navigator.sendBeacon(shelf.api + path, JSON.stringify({ reader: readerId(), ...body }))

/** 첫 화면 아래와 책 끝에 똑같이 붙는 안내 */
export const FREE = `이곳은 책을 팔거나 돈을 받지 않습니다.
소설과 그림과 읽어 주는 목소리는 모두 AI가 만들었고, 저작권을 주장하지 않습니다(CC0).
누구나 읽고, 옮기고, 나누어도 됩니다.
인물과 문파와 사건은 지어낸 것입니다.
읽은 사람 수와 쪽 수만 이름 없이 셉니다.
새 편 알림을 켜면 알림을 보낼 주소만 맡아 두고, 끄면 지웁니다.
휴대폰 홈 화면에 추가하면 앱처럼 열립니다.`

/** el('p.note', { id: 'x' }, '글', 자식) */
export function el(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.')
  const e = Object.assign(document.createElement(name), props)
  e.classList.add(...cls)
  e.append(...kids.filter((k) => k != null))
  return e
}

/** 홈 화면에 추가한 아이콘으로 열었는가. 이때는 이미 전체 화면이라 더 키울 것이 없다 */
export const app = matchMedia('(display-mode: fullscreen)').matches && !document.fullscreenElement

/** 화면 가운데에 잠깐 뜨는 한마디. 누르면 바로 사라진다 */
export function toast(text, ms = 5000) {
  document.getElementById('toast')?.remove()
  const e = el('p', { id: 'toast', role: 'status', onclick() { e.remove() } }, text)
  document.body.append(e)
  setTimeout(() => e.remove(), ms)
  return e
}

/** 네이버, 카카오톡 앱 안에서 연 화면은 알림을 못 받는다. 그 앱에서 바깥 브라우저로 여는 주소를 만든다 */
function outside() {
  const ua = navigator.userAgent, here = new URL('./?bell', document.baseURI)
  if (/KAKAOTALK/.test(ua)) return 'kakaotalk://web/openExternal?url=' + encodeURIComponent(here)
  if (/NAVER\(/.test(ua) && /Android/.test(ua)) return `intent://${here.host}${here.pathname}${here.search}#Intent;scheme=https;package=com.android.chrome;end`
}

/** 새 편 알림을 켜고 끄는 단추 */
export function bell() {
  const word = el('span', {}, '새 편 알림')
  const b = el('button.bell', { type: 'button', hidden: !shelf.pushKey }, word)
  b.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/></svg>')
  let sub = null
  const show = (s) => { sub = s; b.ariaPressed = Boolean(s); word.textContent = s ? '알림 켜짐' : '새 편 알림' }
  show(null)
  const can = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (can) navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => s && show(s)).catch(() => {})
  b.onclick = async () => {
    const out = outside()
    if (out) {
      location.href = out
      return toast('이 앱 안에서는 알림을 켤 수 없어\n바깥 브라우저로 엽니다.\n\n안 열리면 이 앱의 메뉴에서\n\'다른 브라우저로 열기\'를 눌러 주세요.', 15_000)
    }
    if (!can) return toast(/iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints ? '아이폰과 아이패드는 사파리의 공유 단추에서\n\'홈 화면에 추가\'를 누른 뒤,\n새로 생긴 아이콘으로 열면 알림을 켤 수 있습니다.' : '이 브라우저는 알림을 받지 못합니다.\n크롬이나 삼성 인터넷으로 열어 주세요.', 12_000)
    b.disabled = true
    try {
      if (sub) {
        const { endpoint } = sub
        await sub.unsubscribe()
        show(null)
        await call('/push/off', { endpoint })
        toast('알림을 껐습니다.')
      } else if (await Notification.requestPermission() !== 'granted') toast('알림이 막혀 있습니다.\n브라우저의 사이트 설정에서 알림을 허용해 주세요.', 9000)
      else {
        await navigator.serviceWorker.register('sw.js')
        const s = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: shelf.pushKey })
        await call('/push/on', { endpoint: s.endpoint, seen: shelf.books[0].id }).catch(async (e) => { await s.unsubscribe(); throw e })
        show(s)
        toast('새 편이 나온 날 아침에\n알려 드리겠습니다.')
      }
    } catch (e) { toast(e instanceof DOMException ? '이 브라우저에서는 알림을 켜지 못했습니다.' : e.message) }
    b.disabled = false
  }
  if (new URLSearchParams(location.search).has('bell')) { // 다른 앱에서 알림을 켜러 넘어왔다
    history.replaceState(null, '', './')
    if (can) setTimeout(() => { toast('\'새 편 알림\'을 한 번 더 눌러 주세요.', 9000); b.focus() })
    else setTimeout(b.onclick)
  }
  return b
}

/** 철면수심이 주인공인 편. 그 얼굴이 든 도장과 그림은 이 편에만 쓴다 */
export const GUEST = '2026w53'

export const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n)

/** 새로 그린 그림이 없는 자리에 놓는 수묵화. 책과 장마다 늘 같은 것이 나온다 */
export const ink = (id, n) => `ink/${(Number(id.replace('w', '')) + n) % 8}.webp`

/** 표지: 그림 위에 붓글씨 제목과 붉은 도장. small 은 서가에 꽂힌 작은 책(240px 사본, 보일 때만 받는다) */
export function cover(b, tag = 'span', small = false) {
  const src = b.cover ? `books/${b.id}/cover.webp` : ink(b.id, 0)
  const e = el(tag + '.book.' + (b.cover ? 'art' : 'ink'), {},
    el('img', { loading: small ? 'lazy' : 'eager', src: small ? src.replace('ink/', 'ink/s/').replace('cover.', 'small.') : src, alt: b.cover ? b.coverAlt : '', decoding: 'async' }),
    el('span.title', {}, b.title), b.id === GUEST ? el('img.seal', { src: 'icon.svg', alt: '' }) : el('span.seal', { ariaHidden: 'true' }, '주간', el('br'), '강호'))
  if (b.cover && !small) e.firstChild.style.background = `url(books/${b.id}/small.webp) 50% 100% / cover` // 큰 그림이 올 때까지 작은 표지가 보인다
  const long = Math.max(...b.title.split(' ').map((w) => w.length)), all = b.title.length
  e.style.setProperty('--fit', Math.min(38, 150 / Math.max(long, all > 6 ? all / 2 + 1 : all)) + 'cqw')
  return e
}
