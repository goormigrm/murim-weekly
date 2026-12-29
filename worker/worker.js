// 주간강호 평, 별점, 후속작 바람 (Cloudflare Workers, 무료 요금제)
//
// 배포 (worker 폴더에서):
//   npx wrangler deploy                    -> https://murim-weekly.<계정>.workers.dev 를 docs/books/index.json 의 "api" 에 적는다
//   npx wrangler secret put ADMIN_KEY      # 관리자 화면 비밀번호 (16자 넘게)
// 관리자 화면: https://murim-weekly.<계정>.workers.dev/ 는 누구나 본다(접속, 읽은 양, 평). 1분에 한 번 새로 센다
// 평 지우기: 그 뒤에 /admin 을 붙여 열고 비밀번호 칸에 ADMIN_KEY (아이디는 아무거나)
// 시험: npx wrangler dev --port 8798 --var ADMIN_KEY:test-key -> node check.mjs
//
// 로그인이 없다. 브라우저마다 만든 이름표(UUID)로 한 사람 한 표를 지키고, 이름표와 IP 는 밖으로 내보내지 않는다.
import { DurableObject } from 'cloudflare:workers'
import { page } from './admin.js'

const SITES = ['https://goormigrm.github.io', 'http://localhost:8080']
const PER_IP = 3000 // 한 주소에서 하루에 새로 생기는 사람과 (사람, 책) 수. 휴대폰은 통신사 주소 하나를 여럿이 나눠 쓰므로 넉넉히
const BOOK = /^\d{4}w\d{2}$/
const READER = /^[0-9a-f-]{36}$/
let counted = { at: 0 } // 누구나 여는 화면이라 셈을 1분 동안 다시 쓴다
const day = (t = Date.now()) => new Date(t + 9 * 3600_000).toISOString().slice(0, 10)

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec(`CREATE TABLE IF NOT EXISTS opens (book TEXT, reader TEXT, at INTEGER, PRIMARY KEY (book, reader)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY, book TEXT, reader TEXT, stars INTEGER, text TEXT, nick TEXT, at INTEGER, UNIQUE (book, reader));
      CREATE TABLE IF NOT EXISTS wishes (book TEXT, reader TEXT, PRIMARY KEY (book, reader)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS days (day TEXT, reader TEXT, turned INTEGER, secs INTEGER, PRIMARY KEY (day, reader)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS reads (book TEXT, reader TEXT, pct INTEGER, turned INTEGER, secs INTEGER, PRIMARY KEY (book, reader)) WITHOUT ROWID`)
    this.seen = { day: '', ips: new Map() }
  }

  rows(q, ...a) { return this.sql.exec(q, ...a).toArray() }

  /** 첫 화면을 열 때마다 부르므로 바뀔 때만 다시 센다 */
  stats() {
    if (this.memo) return this.memo
    const out = {}
    for (const r of this.rows('SELECT book, COUNT(*) n, AVG(stars) avg FROM reviews GROUP BY book')) out[r.book] = { n: r.n, avg: r.avg, votes: 0 }
    for (const r of this.rows('SELECT book, COUNT(*) votes FROM wishes GROUP BY book')) out[r.book] = { n: 0, avg: 0, ...out[r.book], votes: r.votes }
    return (this.memo = out)
  }

  list(book) {
    return {
      reviews: this.rows('SELECT id, stars, text, nick, at FROM reviews WHERE book = ? ORDER BY at DESC LIMIT 200', book).map(({ at, ...r }) => ({ ...r, day: day(at) })),
      votes: this.rows('SELECT COUNT(*) n FROM wishes WHERE book = ?', book)[0].n,
    }
  }

  /** 관리자 화면에 쓸 숫자 */
  report() {
    const today = day(), week = day(Date.now() - 6 * 86400_000)
    const sum = (from) => this.rows('SELECT COUNT(DISTINCT reader) people, COALESCE(SUM(turned), 0) turned, COALESCE(SUM(secs), 0) secs FROM days WHERE day >= ?', from)[0]
    const books = this.rows(`SELECT o.book, COUNT(*) opened, COUNT(r.reader) started, COALESCE(SUM(r.pct >= 100), 0) done, AVG(r.pct) pct, AVG(r.turned) turned, AVG(r.secs) secs
      FROM opens o LEFT JOIN reads r ON r.book = o.book AND r.reader = o.reader GROUP BY o.book ORDER BY o.book DESC`)
    const stats = this.stats()
    for (const b of books) {
      Object.assign(b, { n: 0, avg: 0, votes: 0, ...stats[b.book], reached: Array(11).fill(0) })
      for (const r of this.rows('SELECT MIN(pct, 100) / 10 step, COUNT(*) n FROM reads WHERE book = ? GROUP BY step', b.book)) b.reached[r.step] = r.n
    }
    return {
      today: sum(today), week: sum(week), all: sum(''), books,
      days: this.rows('SELECT day, COUNT(*) people, SUM(turned) turned, SUM(secs) secs FROM days GROUP BY day ORDER BY day DESC LIMIT 30'),
      reviews: this.rows('SELECT id, book, stars, text, nick, at FROM reviews ORDER BY at DESC LIMIT 200').map(({ at, ...r }) => ({ ...r, day: day(at) })),
    }
  }

  /** 한 주소에서 하루에 새로 만들 수 있는 줄 수를 넘었는가 */
  crowded(ip) {
    if (this.seen.day !== day()) this.seen = { day: day(), ips: new Map() }
    const n = (this.seen.ips.get(ip) ?? 0) + 1
    this.seen.ips.set(ip, n)
    return n > PER_IP
  }

  /** 오늘 온 사람. 처음 온 것이면 줄을 만든다 */
  visit(reader, ip) {
    if (this.rows('SELECT 1 FROM days WHERE day = ? AND reader = ?', day(), reader).length) return true
    if (this.crowded(ip)) return false
    this.sql.exec('INSERT INTO days VALUES (?, ?, 0, 0)', day(), reader)
    return true
  }

  act(path, d, ip) {
    if (!READER.test(d.reader)) return { error: '잘못된 요청입니다.' }
    if (['/visit', '/open', '/read'].includes(path) && !this.visit(d.reader, ip)) return { error: '오늘은 이 인터넷에서 너무 많이 열었습니다.' }
    if (path === '/visit') return {}
    if (!BOOK.test(d.book)) return { error: '잘못된 요청입니다.' }
    const opened = this.rows('SELECT at FROM opens WHERE book = ? AND reader = ?', d.book, d.reader)[0]
    if (path === '/open') {
      if (opened) return {}
      if (this.crowded(ip)) return { error: '오늘은 이 인터넷에서 너무 많이 열었습니다.' }
      this.sql.exec('INSERT INTO opens VALUES (?, ?, ?)', d.book, d.reader, Date.now())
      return {}
    }
    if (!opened) return { error: '책을 먼저 열어 주세요.' }
    if (path === '/read') { // 5분마다, 그리고 화면을 떠날 때 온다. 그 사이에 있을 수 없는 숫자는 자른다
      const cap = (v, max) => Math.min(max, Math.max(0, Math.round(Number(v)) || 0)), turned = cap(d.turned, 60), secs = cap(d.secs, 320), pct = cap(d.pct, 100)
      this.sql.exec('INSERT INTO reads VALUES (?, ?, ?, ?, ?) ON CONFLICT (book, reader) DO UPDATE SET pct = MAX(pct, excluded.pct), turned = turned + excluded.turned, secs = secs + excluded.secs', d.book, d.reader, pct, turned, secs)
      this.sql.exec('UPDATE days SET turned = turned + ?, secs = secs + ? WHERE day = ? AND reader = ?', turned, secs, day(), d.reader)
      return {}
    }
    this.memo = null
    if (path === '/sequel') {
      this.sql.exec('INSERT OR IGNORE INTO wishes VALUES (?, ?)', d.book, d.reader)
      return {}
    }
    const text = String(d.text ?? '').trim().slice(0, 500), nick = String(d.nick ?? '').trim().slice(0, 20)
    if (![1, 2, 3, 4, 5].includes(d.stars)) return { error: '별점을 골라 주세요.' }
    this.sql.exec('INSERT INTO reviews (book, reader, stars, text, nick, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (book, reader) DO UPDATE SET stars = excluded.stars, text = excluded.text, nick = excluded.nick, at = excluded.at',
      d.book, d.reader, d.stars, text, nick, Date.now())
    return {}
  }

  remove(id) { this.memo = null; return this.sql.exec('DELETE FROM reviews WHERE id = ?', id).rowsWritten }
}

const same = async (a, b) => {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
  return crypto.subtle.timingSafeEqual(x, y)
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), origin = req.headers.get('origin')
    const headers = { 'content-type': 'application/json; charset=utf-8', vary: 'origin', 'cache-control': 'no-store' }
    if (SITES.includes(origin)) Object.assign(headers, { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' })
    const reply = (d, status = d.error ? 400 : 200) => new Response(JSON.stringify(d), { status, headers })
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    const db = env.STORE.get(env.STORE.idFromName('one'))
    const route = `${req.method} ${url.pathname}`
    if (route === 'GET /stats') return reply(await db.stats())
    if (route === 'GET /reviews') return reply(BOOK.test(url.searchParams.get('book')) ? await db.list(url.searchParams.get('book')) : { error: '없는 책입니다.' })
    if (route === 'GET /admin' || route === 'POST /remove') {
      let given = ''
      try { given = atob((req.headers.get('authorization') ?? '').replace(/^Basic /, '')).replace(/^[^:]*:/, '') } catch { /* 빈 비밀번호로 친다 */ }
      if (!(env.ADMIN_KEY?.length >= 16) || !(await same(given, env.ADMIN_KEY)))
        return new Response('평은 관리자만 지울 수 있습니다', { status: 401, headers: { 'content-type': 'text/plain; charset=utf-8', 'www-authenticate': 'Basic realm="murim-weekly", charset="UTF-8"', 'cache-control': 'no-store' } })
      if (route === 'POST /remove') {
        if (origin !== url.origin) return reply({ error: '관리자 화면에서만 지울 수 있습니다.' }, 403) // 다른 사이트가 시켜서 보내는 것을 막는다
        await db.remove(Number((await req.formData()).get('id')))
        return new Response(null, { status: 303, headers: { location: '/admin' } })
      }
    }
    if (route === 'GET /' || route === 'GET /admin') {
      const keeper = route === 'GET /admin' // 위에서 비밀번호를 확인했다
      if (keeper || Date.now() - counted.at > 60_000) counted = { at: Date.now(), report: await db.report() }
      const shelf = await fetch(SITES[0] + '/murim-weekly/books/index.json').then((r) => r.json()).catch(() => ({ books: [] }))
      return new Response(page(counted.report, Object.fromEntries(shelf.books.map((b) => [b.id, b.title])), keeper), {
        headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" },
      })
    }
    if (['POST /open', 'POST /review', 'POST /sequel', 'POST /visit', 'POST /read'].includes(route)) {
      if (!SITES.includes(origin)) return reply({ error: '이 사이트에서만 남길 수 있습니다.' }, 403)
      const body = await req.text()
      if (body.length > 5000) return reply({ error: '글이 너무 깁니다.' }, 413)
      let d
      try { d = JSON.parse(body) } catch { d = null }
      if (!d || typeof d !== 'object') return reply({ error: '잘못된 요청입니다.' })
      return reply(await db.act(url.pathname, d, req.headers.get('cf-connecting-ip') ?? ''))
    }
    return reply({ error: '없는 주소입니다.' }, 404)
  },
}
