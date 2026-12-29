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

/** 첫 화면 아래와 책 끝에 똑같이 붙는 알림 */
export const FREE = `이곳은 책을 팔거나 돈을 받지 않습니다.
소설과 그림은 모두 AI가 만들었고, 저작권을 주장하지 않습니다(CC0).
누구나 읽고, 옮기고, 나누어도 됩니다.
인물과 문파와 사건은 지어낸 것입니다.
철면수심의 이름과 캐릭터는 철면수심 님의 것이며, 허락을 받아 썼습니다.
읽은 사람 수와 쪽 수만 이름 없이 셉니다.`

/** el('p.note', { id: 'x' }, '글', 자식) */
export function el(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.')
  const e = Object.assign(document.createElement(name), props)
  e.classList.add(...cls)
  e.append(...kids.filter((k) => k != null))
  return e
}

export const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n)

/** 붓그림 표지를 그대로 쓰는 책. 이 줄을 지우면 새로 그린 cover.webp 가 표지가 된다 */
const INK_COVER = { '2026w53': 'cheolmyeon' }
/** 새로 그린 그림이 없는 자리에 놓는 수묵화. 책과 장마다 늘 같은 것이 나온다 */
export const ink = (id, n) => `ink/${(Number(id.replace('w', '')) + n) % 8}.webp`

/** 표지: 그림 위에 붓글씨 제목과 붉은 도장. small 은 서가에 꽂힌 작은 책(240px 사본, 보일 때만 받는다) */
export function cover(b, tag = 'span', small = false) {
  const own = INK_COVER[b.id], art = b.cover && !own
  const src = art ? `books/${b.id}/cover.webp` : own ? `ink/${own}.webp` : ink(b.id, 0)
  const e = el(tag + '.book.' + (art ? 'art' : 'ink'), {},
    el('img', { loading: small ? 'lazy' : 'eager', src: small ? src.replace('ink/', 'ink/s/').replace('cover.', 'small.') : src, alt: art ? b.coverAlt : '', decoding: 'async' }),
    el('span.title', {}, b.title), el('img.seal', { src: 'icon.svg', alt: '' }))
  const long = Math.max(...b.title.split(' ').map((w) => w.length)), all = b.title.length
  e.style.setProperty('--fit', Math.min(38, 150 / Math.max(long, all > 6 ? all / 2 + 1 : all)) + 'cqw')
  return e
}
