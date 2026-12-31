// 서버 점검: 시험용 열쇠를 .dev.vars 에 적고(아래 한 줄) npx wrangler dev --port 8798 을 띄운 뒤 node check.mjs
//   printf "ADMIN_KEY=test-key-0123456789\nPUSH_TEST=http://localhost:8799\nVAPID='%s'\n" "$(cat .vapid)" > .dev.vars
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
const API = process.env.API ?? 'http://localhost:8798'
const site = { origin: 'http://localhost:8080', 'content-type': 'application/json' }
const post = async (path, body, headers = site) => { const r = await fetch(API + path, { method: 'POST', headers, body: JSON.stringify(body) }); return [r.status, await r.json()] }
const get = (path) => fetch(API + path).then((r) => r.json())
const book = '2099w' + String(1 + Math.floor(Math.random() * 98)).padStart(2, '0')
const a = { book, reader: crypto.randomUUID() }, b = { book, reader: crypto.randomUUID() }

assert.equal((await post('/open', a, { ...site, origin: 'https://evil.example' }))[0], 403, '다른 사이트는 막는다')
assert.equal((await post('/review', { ...a, stars: 5 }))[0], 400, '책을 안 연 사람은 못 남긴다')
assert.equal((await post('/open', a))[0], 200)
assert.equal((await post('/open', b))[0], 200)
assert.equal((await post('/sequel', { ...a, reader: crypto.randomUUID() }))[0], 400, '책을 안 연 사람은 못 바란다')
assert.equal((await post('/review', { ...a, stars: 6 }))[0], 400, '별은 1~5')
assert.equal((await post('/review', { ...a, stars: '5' }))[0], 400, '별은 숫자')
assert.equal((await post('/review', { ...a, stars: 2, text: '<img src=x onerror=alert(1)>', nick: 'ㄱ'.repeat(50) }))[0], 200)
assert.equal((await post('/review', { ...a, stars: 4, text: '고쳤다' }))[0], 200, '다시 쓰면 고친다')
assert.equal((await post('/review', { ...b, stars: 5, text: 'x'.repeat(900) }))[0], 200)
for (let i = 0; i < 3; i++) await post('/sequel', a)
let d = await get('/reviews?book=' + book)
assert.equal(d.reviews.length, 2)
assert.equal(d.votes, 1, '한 사람 한 표')
assert.ok(d.reviews.every((r) => r.text.length <= 500 && !('reader' in r)), '이름표는 내보내지 않는다')
assert.deepEqual((await get('/stats'))[book], { n: 2, avg: 4.5, votes: 1 })

// 접속과 읽은 양
const admin = (key = 'test-key-0123456789') => fetch(API + '/admin', { headers: { authorization: 'Basic ' + btoa('x:' + key) } })
assert.equal((await fetch(API + '/admin')).status, 401, '비밀번호 없이는 못 들어간다')
const open = await fetch(API + '/')
assert.ok(open.status === 200 && !(await open.text()).includes('<button'), '누구나 보되 지우기 단추는 없다')
assert.equal((await admin('test-key-0123456780')).status, 401)
const beacon = (path, body) => post(path, body, { origin: site.origin, 'content-type': 'text/plain;charset=UTF-8' }) // sendBeacon 이 보내는 꼴
const c = { book, reader: crypto.randomUUID() }
assert.equal((await beacon('/visit', { reader: c.reader }))[0], 200)
assert.equal((await beacon('/read', { ...c, secs: 60, turned: 3, pct: 5 }))[0], 400, '책을 안 연 사람은 안 센다')
await beacon('/read', { ...a, secs: 100, turned: 12, pct: 40 })
await beacon('/read', { ...a, secs: 80, turned: 10, pct: 35 })
await beacon('/read', { ...b, secs: 1e9, turned: 1e9, pct: 1e9 })
await beacon('/read', { ...b, secs: -5, turned: 'x', pct: null })
const html = await (await admin()).text(), part = html.slice(html.indexOf(`<h3>${book}`)).split('</section>')[0]
for (const want of ['편 사람</dt><dd>2명', '끝까지 읽은 사람</dt><dd>1명', '평균 진행</dt><dd>70%', '평균 41쪽', '평균 4분', '40~49%: 1명', '끝까지: 1명']) assert.ok(part.includes(want), `${want} 없음\n${part}`)
assert.ok(!html.includes('<img') && !html.includes(a.reader), '평의 꺾쇠는 글자로, 이름표는 안 보인다')

const del = (key, origin) => fetch(API + '/remove', { method: 'POST', redirect: 'manual', headers: { origin, authorization: 'Basic ' + btoa('x:' + key), 'content-type': 'application/x-www-form-urlencoded' }, body: 'id=' + d.reviews[0].id }).then((r) => r.status)
assert.equal(await del('wrong', API), 401)
assert.equal((await fetch(API + '/remove', { method: 'POST', headers: { origin: API, 'content-type': 'application/x-www-form-urlencoded' }, body: 'id=' + d.reviews[0].id })).status, 401, '비밀번호 없이는 못 지운다')
assert.equal(await del('test-key-0123456789', 'https://evil.example'), 403, '다른 사이트가 시킨 지우기는 막는다')
assert.equal(await del('test-key-0123456789', API), 303)
d = await get('/reviews?book=' + book)
assert.equal(d.reviews.length, 1)
assert.equal((await post('/open', { book: "x' OR 1", reader: a.reader }))[0], 400)

// 새 편 알림: 이 자리에서 알림 서버와 책장 흉내를 내고, 서명이 맞는지까지 본다
const got = [], { pushKey } = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../docs/books/index.json', import.meta.url)))
let newest
const fake = createServer((req, res) => {
  if (req.url.startsWith('/books/')) return res.end(JSON.stringify({ books: [newest] }))
  got.push(req); req.resume(); res.writeHead(req.url.includes('gone') ? 410 : req.url.includes('busy') ? 500 : 201).end()
}).listen(8799)
const bell = (name) => 'http://localhost:8799/' + name + '-' + a.reader, mine = (name) => got.some((r) => r.url.includes(name + '-' + a.reader))
const ring = async (id, ago = 0) => { newest = { id, date: new Date(Date.now() - ago * 86400_000).toISOString().slice(0, 10) }; got.length = 0; assert.equal((await fetch(API + '/cdn-cgi/handler/scheduled')).status, 200) }
await ring('9998w01') // 지난 시험에서 남은 것은 다 알린 것으로 해 둔다
for (const n of ['ok', 'gone', 'busy']) assert.equal((await post('/push/on', { endpoint: bell(n), seen: '9998w01' }))[0], 200)
await post('/push/on', { endpoint: bell('ok'), seen: '9998w01' })
assert.equal((await post('/push/on', { endpoint: 'https://evil.example/aaaaaaaaaaaaaaaa', seen: '9998w01' }))[0], 400, '알림 서버가 아닌 주소는 안 받는다')
assert.equal((await post('/push/on', { endpoint: bell('x'), seen: 'x' }))[0], 400)
await ring('9998w01'); assert.ok(!mine('ok'), '켤 때 이미 나와 있던 편은 안 알린다')
await ring('9998w02', 5); assert.ok(!mine('ok'), '묵은 책은 안 알린다')
await ring('9998w02'); assert.ok(mine('ok') && mine('gone') && mine('busy'))
const mail = got.find((r) => r.url.includes('ok-' + a.reader)), [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(mail.headers.authorization)
assert.equal(k, pushKey, '브라우저가 아는 열쇠와 같아야 한다')
const [h, c1, sig] = t.split('.'), raw = (x) => Buffer.from(x, 'base64url')
assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await crypto.subtle.importKey('raw', raw(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), raw(sig), Buffer.from(h + '.' + c1)), '서명')
const claim = JSON.parse(raw(c1))
assert.ok(claim.aud === 'http://localhost:8799' && claim.exp > Date.now() / 1000 && claim.exp < Date.now() / 1000 + 86400 && claim.sub.startsWith('https://'))
await ring('9998w02')
assert.ok(!mine('ok') && !mine('gone') && mine('busy'), '같은 편을 두 번 알리지 않고, 없어진 곳에는 안 보내고, 못 받은 곳에는 다시 보낸다')
await post('/push/off', { endpoint: bell('ok') }); await post('/push/off', { endpoint: bell('busy') })
await ring('9998w03'); assert.ok(!mine('ok') && !mine('busy'), '끄면 안 온다')
fake.close()
console.log('서버 점검 통과')
