// 서버 점검: npx wrangler dev --port 8798 --var ADMIN_KEY:test-key-0123456789 를 띄운 뒤 node check.mjs
import assert from 'node:assert/strict'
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
console.log('서버 점검 통과')
