// 눌러 보는 시험: 한 경우씩 새 브라우저로. 사이트(localhost:8080)와 서버(worker/check.mjs 첫 두 줄)를 띄운 뒤
//   node tools/cases.cjs <그림 폴더> <작품번호> [이름에 들어가는 말]
const assert = require('node:assert/strict')
const { chromium, devices } = require('playwright')
const [out, id, only] = process.argv.slice(2)
const SITE = process.env.SITE ?? 'http://localhost:8080/', KEY = 'test-key-0123456789'
const PHONE = { ...devices['iPhone 13'], defaultBrowserType: undefined }, PC = { viewport: { width: 1440, height: 900 } }
const read = `${SITE}read.html?b=${id}`

const text = (p, s) => p.locator(s).textContent()
const count = (p) => p.evaluate(() => document.getElementById('num').value + ' / ' + document.getElementById('of').textContent)
const calm = async (p) => { let was, now; const at = () => p.evaluate(() => document.getElementById('view')?.scrollLeft); now = await at(); do { was = now; await p.waitForTimeout(300); now = await at() } while (was !== now) }
const ready = async (p) => { await p.waitForFunction(() => document.getElementById('of')?.textContent); await calm(p) }
/** 폰과 패드는 전체 화면으로 시작한다. 막대를 만지는 시험은 나가서 한다 */
const leave = async (p) => { await ready(p); if (await p.locator('body.full').count()) { await p.click('#full'); await calm(p) } }
const open = async (p, url = read) => { await p.goto(url); await leave(p) }
/** 막대는 0.2초에 걸쳐 걷힌다 */
const gone = async (p) => { for (const bar of ['.bar', '.progress']) await p.locator(bar).waitFor({ state: 'hidden', timeout: 2000 }) }
const press = async (p, key) => { await p.keyboard.press(key); await calm(p) }
const page = async (p) => Number((await count(p)).split(' / ')[0]), total = async (p) => Number((await count(p)).split(' / ')[1])
/** 지금 쪽에서 화면 밖으로 잘린 글줄 수 */
const cut = (p) => p.evaluate(() => {
  const v = document.getElementById('view').getBoundingClientRect()
  return [...document.querySelectorAll('#flow p')].flatMap((e) => [...e.getClientRects()]).filter((r) => r.right > v.left + 1 && r.left < v.right - 1 && (r.bottom > v.bottom + 1 || r.top < v.top - 1 || r.left < v.left - 1 || r.right > v.right + 1)).length
})
/** 읽던 문단이 화면에 보이는가 */
const kept = (p) => p.evaluate((id) => { const pos = JSON.parse(localStorage.getItem('murim:pos:' + id)), v = document.getElementById('view').getBoundingClientRect(); return [...document.querySelectorAll('#flow > *')[pos.p].getClientRects()].some((r) => r.right > v.left && r.left < v.right) }, id)

const cases = {
  '책장: 표지, 단추, 뒤로 가기로 드나들기': [PC, async (p) => {
    await p.goto(SITE); await p.waitForSelector('.now')
    await p.click('.now .cover'); await p.waitForURL(/books\/\d/); await p.goBack(); await p.waitForSelector('.now')
    await p.click('.now .go'); await p.waitForURL(/books\/\d/); await calm(p); await p.click('.bar a'); await p.waitForSelector('.now')
    for (let i = 0; i < await p.locator('.rack button').count(); i++) {
      const name = (await p.locator('.rack button').nth(i).getAttribute('aria-label')).split(',')[0]; await p.locator('.rack button').nth(i).click()
      assert.equal(await text(p, '.now h2'), name); await p.click('.now .go'); await p.waitForURL(/books\/\d/); await calm(p); assert.ok((await p.title()).includes(name)); await p.goBack(); await p.waitForSelector('.now')
    }
  }],
  '책장: 책을 뽑으면 표지가 되고 보던 책은 꽂힌다, 빨리 눌러도': [PC, async (p) => {
    await p.goto(SITE); await p.waitForSelector('.now'); const n = await p.locator('.rack button').count(); if (n < 2) return '책이 한 권뿐이라 건너뜀'
    const out = () => p.evaluate(() => [...document.querySelectorAll('.rack button')].map((b) => getComputedStyle(b.querySelector('.book')).visibility === 'hidden')), landed = () => p.waitForFunction(() => !document.querySelector('.fly'))
    assert.deepEqual(await out(), Array.from({ length: n }, (_, i) => i === 0), '처음에는 새 책만 나와 있다')
    await p.locator('.rack button').nth(1).click(); assert.equal(await p.locator('.fly').count(), 2, '나오는 책과 들어가는 책'); await landed()
    assert.deepEqual(await out(), Array.from({ length: n }, (_, i) => i === 1)); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.now .cover .book')).visibility), 'visible')
    for (const k of [0, n - 1, 1, 0]) await p.locator('.rack button').nth(k).click({ force: true }); assert.ok(await p.locator('.fly').count() <= 2); await landed()
    assert.deepEqual(await out(), Array.from({ length: n }, (_, i) => i === 0)); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.now .cover .book')).visibility), 'visible')
    await p.locator('.rack button').nth(1).focus(); await p.keyboard.press('Enter'); assert.equal(await p.evaluate(() => document.activeElement.className), 'go', '글쇠로 뽑으면 읽기 단추로'); await landed()
    await p.emulateMedia({ reducedMotion: 'reduce' }); await p.locator('.rack button').nth(0).click(); assert.equal(await p.locator('.fly').count(), 0, '움직임을 줄인 기기'); await p.screenshot({ path: `${process.argv[2]}/책장.png` })
  }],
  '책장: 작품마다 다른 수묵화, 책이 쌓여도 한 화면': [PHONE, async (p) => {
    const many = async (r) => { const j = await (await r.fetch()).json(); await r.fulfill({ json: { ...j, books: Array(40).fill(j.books).flat().slice(0, 40) } }) }
    await p.goto(SITE); await p.waitForSelector('.scene.dry'); const seen = new Set(), n = await p.locator('.rack button').count()
    for (let i = 0; i < n; i++) { await p.locator('.rack button').nth(i).click(); await p.waitForSelector('.scene.dry'); seen.add(await p.locator('.scene').getAttribute('src')) } assert.equal(seen.size, n)
    await p.route(/books\/index\.json/, many); await p.reload(); await p.waitForSelector('.now'); assert.equal(await p.locator('.rack button').count(), 40)
    await p.locator('.rack button').last().click(); await p.waitForFunction(() => !document.querySelector('.fly')); assert.ok(await p.evaluate(() => document.querySelector('.rack').scrollLeft > 0 && document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth), '옆으로만 밀린다')
  }],
  '책장: 열 권이 넘으면 밀어서 본다, 읽던 책은 처음부터 보인다': [PHONE, async (p, ctx) => {
    const many = (r) => r.fetch().then((x) => x.json()).then((j) => r.fulfill({ json: { ...j, books: Array.from({ length: 14 }, (_, i) => ({ ...j.books[i % j.books.length], ...(i >= j.books.length && { id: '1999w' + (10 + i), cover: false, ink: false }) })) } })), rack = (q) => q.evaluate(() => { const r = document.querySelector('.rack'); return [r.scrollLeft, ['left', 'right'].map((c) => getComputedStyle(r.querySelector('.' + c)).visibility).join()] })
    await p.goto(SITE); await p.waitForSelector('.now'); assert.equal((await rack(p))[1], 'hidden,hidden', '다 보이면 화살표가 없다')
    await p.route(/books\/index\.json/, many); await p.reload(); await p.waitForSelector('.now'); assert.deepEqual(await rack(p), [0, 'hidden,visible'])
    const y = PHONE.viewport.height - 80, w = PHONE.viewport.width, cdp = await ctx.newCDPSession(p), touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] }), title = await text(p, '.now h2')
    await touch('touchStart', w - 12); for (let x = w - 24; x > 80; x -= 12) { await touch('touchMove', x); await p.waitForTimeout(16) } await touch('touchEnd'); await p.waitForTimeout(700)
    const [x, arrows] = await rack(p); assert.ok(x > 150, `화살표 위에서 밀어도 밀린다 ${x}`); assert.equal(arrows, 'visible,visible'); assert.equal(await text(p, '.now h2'), title, '밀다가 책이 뽑히지 않는다')
    await p.evaluate(() => localStorage.setItem('murim:pos:1999w21', JSON.stringify({ page: 5, pct: 9 }))); await p.reload(); await p.waitForSelector('.now')
    assert.ok(await p.evaluate(() => { const m = document.querySelector('.mark').getBoundingClientRect(); return m.left > 44 && m.right < innerWidth - 44 }), '읽던 책이 보인다')
    const c = await ctx.browser().newContext(PC), q = await c.newPage(); await q.route(/books\/index\.json/, many); await q.goto(SITE); await q.waitForSelector('.now'); const { width, height } = PC.viewport
    await q.mouse.click(width - 20, height - 90); await q.waitForFunction(() => { const r = document.querySelector('.rack'); return r.scrollLeft + r.clientWidth > r.scrollWidth - 2 }); await q.waitForFunction(() => getComputedStyle(document.querySelector('.right')).visibility === 'hidden')
    await q.mouse.click(20, height - 90); await q.waitForFunction(() => document.querySelector('.rack').scrollLeft < 2); await c.close()
  }],
  '책장: 느린 인터넷에서도 빈 표지가 날아 나오지 않는다': [PHONE, async (p) => {
    const small = new Set(); p.on('requestfinished', (r) => /small\.webp/.test(r.url()) && small.add(r.url()))
    await p.route(/(cover|ink|ink-s)\.webp/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue().catch(() => {}) })
    await p.goto(SITE); await p.waitForSelector('.scene.dry'); const n = await p.locator('.rack button').count(); if (n < 2) return '책이 한 권뿐이라 건너뜀'
    await p.waitForTimeout(600); assert.equal(small.size, n, '작은 표지를 미리 받아 둔다')
    await p.locator('.rack button').nth(1).click(); await p.waitForTimeout(300); const under = await p.evaluate(() => [...document.querySelectorAll('.fly .book > img:first-child')].map((i) => getComputedStyle(i).backgroundImage))
    assert.equal(under.length, 2); for (const u of under) assert.ok(small.has(u.slice(5, -2)), u); await p.screenshot({ path: `${process.argv[2]}/책장_느림.png` })
  }],
  '책장: 자유 배포와 허락 알림': [PHONE, async (p) => {
    await p.goto(SITE); await p.waitForSelector('.now'); assert.match(await text(p, '.foot'), /팔지 않습니다.*옮겨도 됩니다/); await p.click('.foot button'); assert.ok(await p.locator('#notice').isVisible())
    const t = await text(p, '.foot'); for (const w of ['돈을 받지 않습니다', '저작권을 주장하지 않습니다', '나누어도 됩니다', '허락을 받아']) assert.ok(t.includes(w), w)
  }],
  '글꼴: 줄인 글꼴에 빠진 글자가 없다': [PC, async (p) => {
    const extra = []; p.on('request', (r) => { if (/vendor\/.*woff2/.test(r.url())) extra.push(r.url()) })
    await p.goto(SITE); await p.waitForSelector('.now'); await open(p); for (let i = 0; i < 4; i++) await press(p, 'ArrowRight'); await p.waitForTimeout(500)
    assert.deepEqual(extra, [], 'python3 tools/fonts.py 를 다시 돌린다')
  }],
  '넘기기: 오른쪽, 왼쪽, 가운데 누르기': [PHONE, async (p) => {
    await open(p); const b = await p.locator('#view').boundingBox(), tap = async (x) => { await p.touchscreen.tap(b.x + b.width * x, b.y + b.height / 2); await calm(p) }
    await tap(0.9); await tap(0.9); await tap(0.9); assert.equal(await page(p), 4)
    await tap(0.5); assert.equal(await page(p), 4, '가운데는 그대로')
    await tap(0.1); assert.equal(await page(p), 3)
    await tap(0.1); await tap(0.1); await tap(0.1); await tap(0.1); assert.equal(await page(p), 1, '첫 쪽보다 앞으로 가지 않는다')
  }],
  '넘기기: 손가락으로 밀기': [PHONE, async (p, ctx) => {
    await open(p); const cdp = await ctx.newCDPSession(p)
    const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: 350 }] })
    const swipe = async (dx) => { const from = dx < 0 ? 340 : 50; await touch('touchStart', from); for (let i = 1; i <= 10; i++) { await touch('touchMove', from + (dx * i) / 10); await p.waitForTimeout(16) } await touch('touchEnd'); await calm(p) }
    await swipe(-280); assert.equal(await page(p), 2); await swipe(-280); assert.equal(await page(p), 3); await swipe(280); assert.equal(await page(p), 2)
  }],
  '넘기기: 화살표 단추와 글쇠': [PC, async (p) => {
    await open(p); assert.ok(await p.locator('#prev').isDisabled())
    await p.click('#next'); await calm(p); assert.equal(await page(p), 2); await p.click('#prev'); await calm(p); assert.equal(await page(p), 1)
    await p.locator('#view').focus()
    for (const [k, n] of [['ArrowRight', 2], [' ', 3], ['PageDown', 4], ['ArrowLeft', 3], ['PageUp', 2], ['Home', 1]]) { await press(p, k); assert.equal(await page(p), n, k) }
    await press(p, 'End'); assert.equal(await page(p), await total(p)); await p.click('#next'); await p.waitForSelector('.end'); await calm(p); assert.ok(await p.locator('#next').isDisabled())
  }],
  '넘기기: 마우스 바퀴': [PC, async (p) => {
    await open(p); await p.mouse.move(700, 450)
    for (const n of [2, 3]) { await p.mouse.wheel(0, 120); await calm(p); assert.equal(await page(p), n) }
    await p.mouse.wheel(0, -120); await calm(p); assert.equal(await page(p), 2)
  }],
  '넘기기: 마구 연타해도 어긋나지 않는다': [PC, async (p) => {
    await open(p); for (let i = 0; i < 15; i++) await p.keyboard.press('ArrowRight'); await calm(p); assert.equal(await page(p), Math.min(16, await total(p)))
    for (let i = 0; i < 40; i++) await p.keyboard.press('ArrowLeft'); await calm(p); assert.equal(await page(p), 1)
    const off = await p.evaluate(() => { const v = document.getElementById('view'); return v.scrollLeft % v.clientWidth }); assert.equal(off, 0)
  }],
  '넘기기: 글꼴이 늦게 와도 되돌아가지 않는다': [PC, async (p) => { // 새 글자가 나오면 글꼴 조각을 더 받고, 그때마다 쪽을 다시 짠다
    await open(p); const arrive = async (ms) => { await p.waitForTimeout(ms); await p.evaluate(() => document.fonts.dispatchEvent(new Event('loadingdone'))); await p.waitForTimeout(700); await calm(p) }
    let n = 1
    for (const ms of [0, 40, 120, 250, 400]) { await p.keyboard.press('ArrowRight'); await arrive(ms); assert.equal(await page(p), ++n, `넘기고 ${ms}ms 뒤`) }
    const names = await p.locator('#toc li button').allTextContents()
    for (const i of [7, 2]) { await p.click('button[popovertarget=toc]'); await p.locator('#toc li button').nth(i).click(); await arrive(0); assert.equal(await text(p, '#where'), names[i], '목차') }
    await p.click('#say'); await arrive(0); assert.equal(await text(p, '#where'), '평점')
    await p.click('.back'); await arrive(0); assert.equal(await text(p, '#where'), names[2], '읽던 곳으로')
  }],
  '글 고르기: 끌어서 고르는 중에는 넘어가지 않는다': [PC, async (p) => {
    await open(p); await press(p, 'ArrowRight'); const r = await p.locator('#flow p').nth(4).boundingBox(), at = await page(p)
    await p.mouse.move(r.x + 5, r.y + 12); await p.mouse.down(); await p.mouse.move(r.x + 120, r.y + 12, { steps: 5 }); await p.mouse.up(); await calm(p)
    assert.ok((await p.evaluate(() => String(getSelection()))).length > 0); assert.equal(await page(p), at)
  }],
  '목차: 열 장을 모두 눌러 본다': [PHONE, async (p) => {
    await open(p); const names = await p.locator('#toc li button').allTextContents(); assert.ok(names.length >= 10)
    for (const [i, name] of names.entries()) {
      await p.click('button[popovertarget=toc]'); await p.locator('#toc li button').nth(i).click(); await calm(p)
      assert.equal(await p.locator('#toc').isVisible(), false, '누르면 닫힌다'); assert.equal(await text(p, '#where'), name)
      const seen = await p.locator('.plate h2').nth(i).evaluate((e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth }); assert.ok(seen, `${i + 1}장 그림이 보인다`)
      await p.waitForFunction((n) => document.querySelectorAll('.plate:not(.front) > img')[n].naturalWidth, i) // 그림은 그 장에 가야 받는다
    }
    await p.click('button[popovertarget=toc]'); await p.screenshot({ path: `${out}/목차.png` }); await p.keyboard.press('Escape'); assert.equal(await p.locator('#toc').isVisible(), false)
    await p.click('button[popovertarget=toc]'); await p.touchscreen.tap(30, 600); assert.equal(await p.locator('#toc').isVisible(), false, '바깥을 누르면 닫힌다')
  }],
  '이어 읽기: 화면이 달라졌는데 쪽수만 우연히 같아도 읽던 문단으로': [PC, async (p) => {
    await p.goto(read); await ready(p); const pages = await total(p); await p.goto(SITE)
    await p.evaluate(([id, pages]) => localStorage.setItem('murim:pos:' + id, JSON.stringify({ p: 300, page: 2, pages, pct: 5, done: false, form: '1/1' })), [id, pages]); await p.goto(read); await ready(p)
    assert.ok(await p.evaluate(() => { const v = document.getElementById('view').getBoundingClientRect(); return [...document.querySelectorAll('#flow > *')[300].getClientRects()].some((r) => r.right > v.left && r.left < v.right) }))
  }],
  '보기: 글자를 가장 작게, 가장 크게 해도 잘리지 않고 자리가 남는다': [PHONE, async (p) => {
    await open(p); for (let i = 0; i < 8; i++) await press(p, 'ArrowRight')
    await p.click('button[popovertarget=look]')
    await p.check('[name=size][value="27"]'); await calm(p); assert.equal(await cut(p), 0); assert.ok(await kept(p))
    assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('flow')).fontSize), '27px'); await p.screenshot({ path: `${out}/글자_최대.png` })
    await p.check('[name=size][value="15"]'); await calm(p); assert.equal(await cut(p), 0); assert.ok(await kept(p))
    assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('flow')).fontSize), '15px')
    await p.reload(); await calm(p); assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('flow')).fontSize), '15px', '다시 열어도 그대로'); assert.ok(await kept(p))
  }],
  '보기: 어두운 바탕을 켜고 끄기, 다시 열어도 그대로': [PHONE, async (p) => {
    await open(p); await p.click('button[popovertarget=look]'); await p.check('#night'); await p.reload(); await leave(p)
    assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'night'); await p.screenshot({ path: `${out}/밤_표지.png` })
    await p.click('button[popovertarget=look]'); await p.uncheck('#night'); assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'hanji')
  }],
  '아래 막대: 누르면 그쯤으로, 끌면 어디인지 보이고 놓으면 간다': [PC, async (p) => {
    await open(p); const n = await total(p), b = await p.locator('#slide').boundingBox(), y = b.y + b.height / 2
    await p.mouse.click(b.x + b.width / 2, y); await calm(p); assert.ok(Math.abs(await page(p) - n / 2) <= 2, `가운데 ${await count(p)}`)
    await press(p, 'ArrowRight'); const at = await page(p); assert.ok(Math.abs(at - n / 2) <= 3, '누른 뒤에도 글쇠로 넘어간다')
    await p.mouse.move(b.x + b.width * at / n, y); await p.mouse.down(); await p.mouse.move(b.x + b.width * .8, y, { steps: 5 })
    assert.match(await text(p, '#tip'), /쪽$/); await p.screenshot({ path: `${out}/막대_끄는중.png` }); await p.mouse.up(); await calm(p)
    assert.ok(Math.abs(await page(p) - n * .8) <= 2); assert.equal(await p.locator('#tip').isVisible(), false)
    const was = await count(p); await p.reload(); await p.waitForFunction(() => document.getElementById('of')?.textContent); await calm(p); assert.equal(await count(p), was, '옮긴 자리를 기억한다')
  }],
  '아래 막대: 손가락으로 눌러 옮기기': [PHONE, async (p) => {
    await open(p); const n = await total(p), b = await p.locator('#slide').boundingBox(); assert.ok(b.height >= 44)
    await p.touchscreen.tap(b.x + b.width * .3, b.y + b.height / 2); await calm(p); assert.ok(Math.abs(await page(p) - n * .3) <= 4, await count(p)); await p.screenshot({ path: `${out}/막대_폰.png` })
  }],
  '쪽 번호: 적어서 옮기기, 넘치는 수와 엉뚱한 글': [PHONE, async (p) => {
    await open(p); const n = await total(p); const type = async (v) => { await p.fill('#num', v); await p.press('#num', 'Enter'); await calm(p) }
    await type('12'); assert.equal(await page(p), 12); await press(p, 'ArrowRight'); assert.equal(await page(p), 13, '적은 뒤에도 글쇠로 넘어간다')
    await type('9999'); assert.equal(await page(p), n); await type('0'); assert.equal(await page(p), n, '0 은 그대로'); await type('가나'); assert.equal(await page(p), n); await type('1'); assert.equal(await page(p), 1)
    await p.fill('#num', '7'); await p.locator('#num').blur(); await calm(p); assert.equal(await page(p), 7, '완료를 눌러 나가도 간다')
  }],
  '평점: 눌렀다가 읽던 곳으로 돌아오기, 다 읽은 뒤에도': [PHONE, async (p) => {
    await open(p); await p.fill('#num', '9'); await p.press('#num', 'Enter'); await calm(p)
    await p.click('#say'); await calm(p); assert.equal(await text(p, '#say'), '읽던 곳'); await p.screenshot({ path: `${out}/평점_돌아가기.png` })
    await p.click('#say'); await calm(p); assert.equal(await page(p), 9); assert.equal(await text(p, '#say'), '평점')
    await press(p, 'End'); await press(p, 'ArrowRight'); assert.equal(await text(p, '#where'), '평점')
    await p.fill('#num', '20'); await p.press('#num', 'Enter'); await calm(p); await p.click('#say'); await calm(p); await p.click('#say'); await calm(p); assert.equal(await page(p), 20, '끝까지 읽은 뒤 앞을 다시 보다가도 돌아온다')
  }],
  '이어 읽기: 새로고침, 책장, 갑자기 닫기': [PHONE, async (p, ctx) => {
    await open(p); for (let i = 0; i < 6; i++) await press(p, 'ArrowRight'); const at = await count(p)
    await p.reload(); await leave(p); assert.equal(await count(p), at)
    await p.goto(SITE); await p.waitForSelector('.now'); assert.match(await text(p, '.now .go'), /이어 읽기/)
    const q = await ctx.newPage(); await open(q); assert.equal(await count(q), at); await q.close()
  }],
  '이어 읽기: 책마다 따로': [PC, async (p) => {
    const other = await p.goto(SITE).then(() => p.waitForSelector('.now')).then(() => p.locator('.rack button').nth(1).click({ timeout: 2000 })).then(() => p.locator('.now .go').getAttribute('href')).catch(() => null); if (!other) return '책이 한 권뿐이라 건너뜀'
    await open(p); for (let i = 0; i < 4; i++) await press(p, 'ArrowRight'); await open(p, SITE + other); assert.equal(await page(p), 1); await open(p); assert.equal(await page(p), 5)
  }],
  '다 읽은 뒤: 다시 읽기는 처음부터': [PC, async (p) => {
    await open(p); await press(p, 'End'); await p.click('#next'); await p.waitForFunction(() => document.querySelector('.end h2')?.textContent.startsWith('끝까지'))
    await p.goto(SITE); await p.waitForSelector('.now'); assert.equal(await text(p, '.now .go'), '다시 읽기'); await p.click('.now .go'); await p.waitForFunction(() => document.getElementById('of')?.textContent); await calm(p); assert.equal(await page(p), 1)
  }],
  '평: 별을 안 고르면 못 남긴다, 고치기, 긴 글, 꺾쇠': [PHONE, async (p) => {
    await open(p); await p.click('#say'); await p.waitForSelector('form.review'); await p.click('form.review .go'); await p.waitForTimeout(500); assert.equal(await text(p, '.say'), '')
    for (const n of [1, 5, 3]) { await p.click(`label[for=s${n}]`); assert.ok(await p.locator('#s' + n).isChecked()) }
    const mark = 'ㄱ' + Date.now(); await p.fill('textarea', mark + '<script>alert(1)</script>' + '가'.repeat(600).slice(0, 440)); await p.fill('input[name=nick]', '붉은 얼굴'); await p.click('form.review .go'); await p.waitForFunction(() => document.querySelector('.say').textContent.includes('남겼습니다'))
    await p.waitForFunction((m) => document.querySelector('.reviews').textContent.includes(m), mark + '<script>') // 목록은 남긴 뒤에 다시 받아 온다
    await p.click('label[for=s5]'); await p.fill('textarea', mark + ' 고침'); await p.click('form.review .go'); await p.waitForFunction((m) => document.querySelector('.reviews').textContent.includes(m), mark + ' 고침')
    assert.equal((await text(p, '.reviews')).split(mark).length, 2, '한 사람 한 줄')
  }],
  '평: 글 칸에서 화살표를 눌러도 쪽이 안 넘어간다': [PC, async (p) => {
    await open(p); await p.click('#say'); await p.waitForSelector('form.review'); await calm(p); await p.click('textarea'); await p.keyboard.type('a b'); await press(p, 'ArrowLeft'); await press(p, 'ArrowLeft')
    assert.equal(await text(p, '#where'), '평점'); assert.equal(await p.inputValue('textarea'), 'a b')
  }],
  '평: 읽던 곳으로 돌아가기': [PC, async (p) => {
    await open(p); for (let i = 0; i < 5; i++) await press(p, 'ArrowRight'); const at = await count(p)
    await p.click('#say'); await p.waitForSelector('.bar .back'); await p.click('.bar .back'); await calm(p); assert.equal(await count(p), at)
    await p.click('#say'); await p.waitForSelector('.back'); await calm(p); await p.click('#prev'); await calm(p); assert.equal(await page(p), await total(p), '왼쪽 단추는 마지막 쪽으로')
  }],
  '후속작: 한 번만, 다시 열어도 눌린 채': [PHONE, async (p) => {
    await open(p); await p.click('#say'); await p.waitForFunction(() => /\d\/\d|쓰기로/.test(document.querySelector('.wish')?.textContent)); const n = () => text(p, '.wish').then((t) => Number(t.match(/(\d+)(\/|명이)/)[1])), before = await n()
    await p.click('.wish'); await p.waitForFunction((b) => Number(document.querySelector('.wish').textContent.match(/(\d+)(\/|명이)/)[1]) === b + 1, before); assert.ok(await p.locator('.wish').isDisabled())
    await p.reload(); await leave(p); await p.click('#say'); await p.waitForSelector('.wish'); assert.ok(await p.locator('.wish').isDisabled())
  }],
  '서버가 죽었을 때: 읽기는 되고 까닭을 알린다': [PC, async (p) => {
    await p.route('**/localhost:8798/**', (r) => r.abort()); await p.route('http://localhost:8798/**', (r) => r.abort())
    await p.goto(SITE); await p.waitForSelector('.now', { timeout: 8000 }); await open(p); await press(p, 'ArrowRight'); assert.equal(await page(p), 2)
    await p.click('#say'); await p.waitForSelector('form.review'); await p.click('label[for=s4]'); await p.click('form.review .go'); await p.waitForFunction(() => document.querySelector('.say').textContent.length > 0)
    const t = await text(p, '.say'); assert.match(t, /[가-힣]/, '우리말로 알린다: ' + t)
  }],
  '주소 옮기기: 책 폴더의 쪽지에 표지가 있고, 사람은 읽는 화면으로 간다': [PC, async (p) => {
    const url = `${SITE}books/${id}/`, html = await (await fetch(url)).text(), og = (k) => new RegExp(`<meta property="og:${k}" content="([^"]+)"`).exec(html)?.[1]
    await open(p); assert.equal(p.url(), url, '읽는 동안 주소가 책 폴더로 바뀌어 있다'); assert.ok((await p.title()).startsWith(og('title'))); assert.ok(og('url').endsWith(`/books/${id}/`) && og('image') === og('url') + 'card.jpg')
    assert.equal((await fetch(url + 'card.jpg')).headers.get('content-type'), 'image/jpeg'); await press(p, 'ArrowRight'); await press(p, 'ArrowRight'); await p.reload(); await ready(p); assert.equal(p.url(), url); assert.equal(await page(p), 3, '새로 고쳐도 읽던 쪽')
    await p.click('.bar a'); await p.waitForSelector('.now'); assert.equal(p.url(), SITE)
  }],
  '듣기: 지금 쪽부터 읽고, 쪽이 따라 넘어가고, 넘기면 소리도 간다': [PC, async (p) => {
    const spy = () => p.addInitScript(() => { const A = Audio; window.Audio = function () { return (window.sound = new A()) } }); await spy(); await open(p)
    if (!await p.waitForSelector('#play:not([hidden])', { timeout: 3000 }).catch(() => 0)) return '이 편에는 소리가 없음'
    const at = () => p.evaluate(() => { const v = document.getElementById('view').getBoundingClientRect(), e = document.querySelector('.lit'); return { t: sound.currentTime, on: !sound.paused, src: sound.src.split('/').pop().slice(0, 2), seen: [...e.getClientRects()].some((r) => r.right > v.left + 1 && r.left < v.right - 1), text: e.textContent.slice(0, 12) } })
    const sounding = async (was) => { await p.waitForFunction((was) => !sound.paused && !sound.seeking && sound.currentTime > was + .3, was); await calm(p); await p.waitForTimeout(600); await calm(p) }
    await p.click('#play'); await sounding(0); let s = await at(); assert.ok(s.src === '01' && s.seen, '표지에서 누르면 1장부터'); assert.equal(await text(p, '#play span'), '멈춤')
    await p.evaluate(async (id) => { const t = await (await fetch(`books/${id}/audio.json`)).json(); sound.currentTime = t.chapters[0].starts[1] - .4 }, id); await p.waitForFunction(() => document.querySelector('p.lit')); await calm(p); s = await at(); assert.ok(s.seen && s.on, '제목을 읽고 나면 글이 있는 쪽으로'); const from = await page(p)
    await press(p, 'ArrowRight'); await press(p, 'ArrowRight'); await sounding(s.t); const far = await at(); assert.equal(await page(p), from + 2); assert.ok(far.seen && far.t > s.t + 5, '넘긴 쪽부터 읽는다')
    await p.click('#play'); assert.equal((await at()).on, false); await p.waitForTimeout(700); assert.equal(await page(p), from + 2); await p.click('#play'); await sounding(far.t); assert.ok((await at()).t < far.t + 8, '멈췄던 곳부터')
    await p.click('button[popovertarget=toc]'); await p.locator('#toc button').nth(3).click(); await calm(p); await sounding(0); s = await at(); assert.ok(s.src === '04' && s.seen, '목차로 옮겨도 따라간다')
    await p.evaluate(() => { sound.currentTime = sound.duration - 1 }); await p.waitForFunction(() => sound.src.includes('/05.mp3') && sound.currentTime > .3); await calm(p); assert.ok((await at()).seen); assert.equal(await text(p, '#where'), await p.locator('#toc button').nth(4).textContent(), '장이 끝나면 다음 장으로')
    await p.click('label:has(#night)').catch(() => {}); await p.setViewportSize({ width: 420, height: 800 }); await calm(p); await sounding(0); assert.ok((await at()).seen, '화면이 바뀌어도 읽는 곳이 보인다')
    await p.click('#say'); await calm(p); assert.equal(await p.evaluate(() => sound.paused), true, '평점 쪽에서는 멈춘다'); await p.click('#play'); await sounding(0); assert.ok((await at()).seen && await p.locator('#say').textContent() === '평점')
    await p.click('button[popovertarget=toc]'); await p.locator('#toc button').last().click(); await calm(p); await press(p, 'End'); await sounding(0); await p.evaluate(() => { sound.currentTime = sound.duration - .5 }); await p.waitForFunction(() => document.getElementById('say').textContent === '읽던 곳'); await p.waitForSelector('.end h2'); assert.equal(await text(p, '.end h2'), '끝까지 읽으셨습니다', '끝까지 들으면 다 읽은 것')
  }],
  '듣기: 폰에서는 메뉴를 열어 누르고, 누르면 글만 남는다': [PHONE, async (p) => {
    await p.goto(read); await ready(p); if (!await p.waitForSelector('#play:not([hidden])', { timeout: 3000, state: 'attached' }).catch(() => 0)) return '이 편에는 소리가 없음'
    const v = p.viewportSize(); await p.touchscreen.tap(v.width / 2, v.height / 2); await calm(p); await p.tap('#play'); await gone(p); await p.waitForFunction(() => document.querySelector('.lit')); await p.waitForFunction(() => document.getElementById('num').value === '2')
    await p.touchscreen.tap(v.width / 2, v.height / 2); await calm(p); assert.equal(await text(p, '#play span'), '듣기', '누르면 멈추고 메뉴가 나온다')
    const over = await p.evaluate(() => { const [a, b] = [document.getElementById('play'), document.getElementById('slide')].map((e) => e.getBoundingClientRect()); return a.right > b.left || document.documentElement.scrollWidth > innerWidth }); assert.equal(over, false)
  }],
  '전체 화면: 막대가 나와도 글을 가리지 않는다': [PHONE, async (p) => {
    const lines = () => p.evaluate(() => { const v = document.getElementById('view').getBoundingClientRect(), top = document.querySelector('.bar').getBoundingClientRect().bottom, end = Math.min(...['.progress', '#rest'].map((s) => document.querySelector(s)).filter((e) => !e.hidden).map((e) => e.getBoundingClientRect().top)); const rs = [...document.querySelectorAll('#flow p, #flow img')].flatMap((e) => [...e.getClientRects()]).filter((r) => r.right > v.left + 1 && r.left < v.right - 1); return { n: rs.length, hid: rs.filter((r) => r.top < top - 1 || r.bottom > end + 1).length, k: +(v.width / document.getElementById('view').offsetWidth).toFixed(2), first: rs[0]?.width } })
    for (const [w, h] of [[390, 664], [360, 780], [844, 390], [820, 1180]]) {
      await p.goto('about:blank'); await p.setViewportSize({ width: w, height: h }); await p.goto(read); await ready(p); await p.evaluate(() => { document.getElementById('toast')?.remove() }); const mid = [w / 2, h / 2], pages = await total(p)
      for (let i = 0; i < 3; i++) { await p.touchscreen.tap(w * .92, h / 2); await calm(p) } const at = await count(p); assert.equal(await cut(p), 0)
      await p.touchscreen.tap(...mid); await p.waitForTimeout(350); let s = await lines(); assert.ok(s.n > 0 && s.hid === 0 && s.k < 1 && s.k > .6, `${w}x${h} ${JSON.stringify(s)}`); assert.equal(await count(p), at, '쪽은 그대로'); await p.screenshot({ path: `${out}/막대_${w}.png` })
      await press(p, 'ArrowRight'); assert.equal(await page(p), Number(at.split(' / ')[0]) + 1); assert.equal((await lines()).hid, 0); const r = await p.locator('#view').boundingBox(); await p.touchscreen.tap(r.x + r.width * .1, h / 2); await calm(p); await p.waitForTimeout(300); assert.equal(await count(p), at, '줄어든 화면에서 왼쪽을 누르면 앞 쪽'); assert.equal((await lines()).k, 1); assert.equal(await total(p), pages)
    }
  }],
  '듣기: 화면을 누르면 멈추고, 글을 누르면 그 문장부터': [PHONE, async (p) => {
    await p.addInitScript(() => { const A = Audio; window.Audio = function () { return (window.sound = new A()) } }); await p.goto(read); await ready(p); if (!await p.waitForSelector('#play:not([hidden])', { timeout: 3000, state: 'attached' }).catch(() => 0)) return '이 편에는 소리가 없음'
    const v = p.viewportSize(), tap = async (x, y) => { await p.touchscreen.tap(x, y); await p.waitForTimeout(350) }, state = () => p.evaluate(() => ({ on: !sound.paused, t: sound.currentTime, page: document.getElementById('num').value, bars: document.body.classList.contains('bars'), rest: !document.getElementById('rest').hidden }))
    await p.evaluate(() => { document.getElementById('toast')?.remove() }); for (let i = 0; i < 4; i++) { await tap(v.width * .92, v.height / 2); await calm(p) } await tap(v.width / 2, v.height / 2); await p.tap('#play'); await p.waitForFunction(() => sound.currentTime > 0 && !sound.paused && !sound.seeking); await p.waitForTimeout(500); const was = await state(); assert.ok(was.on && !was.bars && !was.rest)
    await tap(v.width * .92, v.height / 2); let s = await state(); assert.ok(!s.on && s.bars && s.rest, '오른쪽을 눌러도 멈추기만'); assert.equal(s.page, was.page); await p.screenshot({ path: `${out}/듣다멈춤.png` })
    const spot = await p.evaluate(async (id) => { // 이 쪽에 보이는 글 가운데 문장이 여럿인 문단의 두 번째 문장 속 글자
      const cuts = (await (await fetch(`books/${id}/audio.json`)).json()).chapters[0].cuts, all = [...document.querySelectorAll('#flow > *')], v = document.getElementById('view').getBoundingClientRect()
      for (const [n, o, t] of cuts) { const q = document.createRange(), node = all[n + 1].firstChild; q.setStart(node, o + 1); q.setEnd(node, o + 2); const r = q.getBoundingClientRect(); if (r.left > v.left && r.right < v.right) return { x: r.left + r.width / 2, y: r.top + r.height / 2, t } }
    }, id); assert.ok(spot); await tap(spot.x, spot.y); await p.waitForFunction(() => !sound.paused && !sound.seeking); s = await state(); assert.ok(s.on && !s.bars && !s.rest && s.t >= spot.t && s.t < spot.t + 2, JSON.stringify({ s, spot }))
    await tap(v.width / 2, v.height / 2); assert.equal((await state()).on, false); await p.tap('#play'); await p.waitForFunction((t) => !sound.paused && sound.currentTime > t, s.t); assert.ok((await state()).t < s.t + 5, '듣기를 누르면 멈춘 데서'); await tap(v.width / 2, v.height / 2); await p.tap('#quit'); await p.waitForTimeout(350); s = await state(); assert.ok(!s.on && !s.bars && !s.rest)
    await tap(v.width * .92, v.height / 2); await calm(p); assert.equal(await page(p), Number(s.page) + 1, '그만 들으면 다시 눌러서 넘긴다'); assert.equal((await state()).on, false); assert.equal(await p.locator('.lit').count(), 0)
  }],
  '새 편 알림: 켜고, 다시 와도 켜져 있고, 끈다': [PHONE, async (p) => {
    const sent = []; p.on('request', (r) => { if (r.url().includes('/push/')) sent.push([new URL(r.url()).pathname, JSON.parse(r.postData())]) })
    await p.addInitScript(() => { // 시험용 브라우저는 알림 회사에 닿지 못하니 그 자리만 흉내 낸다
      const on = () => ({ endpoint: 'http://localhost:8799/' + localStorage.getItem('bell'), unsubscribe: async () => { localStorage.removeItem('bell'); return true } })
      Notification.requestPermission = async () => localStorage.getItem('deny') ? 'denied' : 'granted'
      PushManager.prototype.subscribe = async (o) => { if (o.applicationServerKey.length !== 87) throw new Error('열쇠'); localStorage.setItem('bell', crypto.randomUUID()); return on() }
      PushManager.prototype.getSubscription = async () => localStorage.getItem('bell') ? on() : null
    })
    await p.goto(SITE); await p.waitForSelector('.now'); assert.equal(await text(p, '.bell'), '새 편 알림'); await p.evaluate(() => localStorage.setItem('deny', 1)); await p.tap('.bell'); assert.match(await text(p, '#toast'), /막혀 있습니다/); assert.equal(sent.length, 0)
    await p.evaluate(() => localStorage.removeItem('deny')); await p.tap('.bell'); await p.waitForSelector('.bell[aria-pressed=true]'); assert.match(await text(p, '#toast'), /알려 드리겠습니다/); assert.equal(sent[0][0], '/push/on'); assert.match(sent[0][1].seen, /^\d{4}w\d\d$/)
    await p.reload(); await p.waitForSelector('.bell[aria-pressed=true]'); await p.tap('.bell'); await p.waitForSelector('.bell[aria-pressed=false]'); await p.waitForFunction(() => document.getElementById('toast')?.textContent.includes('껐습니다')); assert.deepEqual(sent[1], ['/push/off', { endpoint: sent[0][1].endpoint }])
  }],
  '새 편 알림: 못 받는 브라우저에는 방법을 알려 준다': [PHONE, async (p) => {
    await p.addInitScript(() => { delete window.PushManager }); await p.goto(SITE); await p.waitForSelector('.now'); await p.tap('.bell'); assert.match(await text(p, '#toast'), /홈 화면에 추가/); await p.tap('#toast'); assert.equal(await p.locator('#toast').count(), 0)
  }],
  '새 편 알림: 네이버, 카카오톡 앱 안에서는 바깥 브라우저로 넘긴다': [PHONE, async (p, ctx) => {
    for (const [ua, want] of [['Mozilla/5.0 (Linux; Android 15; SM-S928N; wv) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36 NAVER(inapp; search; 2000; 12.9.1)', /^intent:\/\/[^#]+\/\?bell#Intent;scheme=https;package=com\.android\.chrome;end$/], ['Mozilla/5.0 (Linux; Android 15; SM-S928N; wv) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36 KAKAOTALK/25.9.0', /^kakaotalk:\/\/web\/openExternal\?url=http[^&]+%3Fbell$/]]) {
      const cdp = await ctx.newCDPSession(p), went = []; await cdp.send('Page.enable'); await cdp.send('Emulation.setUserAgentOverride', { userAgent: ua }); cdp.on('Page.frameRequestedNavigation', (e) => went.push(e.url))
      await p.goto(SITE); await p.waitForSelector('.now'); await p.tap('.bell'); await p.waitForTimeout(400); assert.match(went.at(-1) ?? '', want); assert.match(await text(p, '#toast'), /다른 브라우저로 열기/); await cdp.detach()
    }
    const q = await ctx.newPage(); await q.goto(SITE + '?bell'); await q.waitForSelector('#toast'); assert.match(await text(q, '#toast'), /한 번 더 눌러/); assert.equal(q.url(), SITE); assert.ok(await q.evaluate(() => document.activeElement.classList.contains('bell'))); await q.close()
  }],
  '책장: 다음 책이 꽂히는 날': [PHONE, async (p) => {
    let date; await p.route(/books\/index\.json/, async (r) => { const j = await (await r.fetch()).json(); j.books[0].date = date; await r.fulfill({ json: j }) })
    for (const [d, now, want] of [['2026-12-31', '2026-12-31T12:00+09:00', '내일 새 책'], ['2026-12-31', '2027-01-01T00:30+09:00', '오늘 새 책'], ['2027-01-02', '2027-01-02T09:00+09:00', '1월 9일 새 책'], ['2027-01-02', '2027-01-08T23:00+09:00', '내일 새 책'], ['2027-01-10', '2027-01-10T09:00+09:00', '1월 16일 새 책'], ['2027-01-09', '2027-01-17T09:00+09:00', '곧 새 책']]) {
      date = d; await p.clock.setFixedTime(new Date(now)); await p.goto(SITE); assert.equal(await text(p, '.rack .next'), want, `${d} ${now}`)
    }
  }],
  '친구에게 보내기: 폰은 공유 창, PC 는 주소 복사': [PHONE, async (p, ctx) => {
    await p.addInitScript(() => { navigator.share = async (d) => { window.gave = d } }); await open(p); await p.click('#say'); await p.click('.share')
    const d = await p.evaluate(() => window.gave); assert.equal(d.url, `${SITE}books/${id}/`); assert.ok((await p.title()).startsWith(d.title) && d.text.length > 10)
    const c = await ctx.browser().newContext({ ...PC, permissions: ['clipboard-read', 'clipboard-write'] }), q = await c.newPage(); await open(q); await q.click('#say'); await q.click('.share'); assert.match(await text(q, '#toast'), /복사했습니다/); assert.equal(await q.evaluate(() => navigator.clipboard.readText()), d.url); await c.close()
  }],
  '별점: 누르기만 해도 남고, 써 둔 평은 지워지지 않는다': [PHONE, async (p) => {
    const said = () => p.waitForFunction(() => document.querySelector('.say').textContent.includes('남겼습니다')), last = () => p.locator('.reviews li').first(), hush = () => p.evaluate(() => { document.querySelector('.say').textContent = '' })
    await open(p); await p.click('#say'); await p.waitForSelector('form.review'); const nick = '협' + Date.now() % 1e6
    await p.click('label[for=s4]'); await said(); assert.match(await text(p, '.say'), /별점을/); await hush()
    await p.fill('textarea', '재미있다'); await p.fill('input[name=nick]', nick); await p.click('form.review .go'); await said(); assert.match(await text(p, '.say'), /평을/); await p.waitForFunction((n) => document.querySelector('.reviews').textContent.includes(n), nick)
    await p.reload(); await leave(p); await p.click('#say'); await p.waitForSelector('form.review'); assert.equal(await p.inputValue('textarea'), '재미있다'); assert.equal(await p.inputValue('input[name=nick]'), nick)
    await p.fill('textarea', '쓰다 만'); await p.click('label[for=s2]'); await said(); await p.waitForFunction((n) => [...document.querySelectorAll('.reviews li')].some((l) => l.textContent.includes(n) && l.textContent.includes('★★☆') && l.textContent.includes('재미있다')), nick)
  }],
  '듣기: 빠르기를 기억하고, 30분 뒤에 멈춘다': [PC, async (p) => {
    await p.addInitScript(() => { const A = Audio, now = Date.now; window.skip = 0; Date.now = () => now() + window.skip; window.Audio = function () { return (window.sound = new A()) } }); await open(p)
    if (!await p.waitForSelector('#play:not([hidden])', { timeout: 3000 }).catch(() => 0)) return '이 편에는 소리가 없음'
    await p.click('button[popovertarget=look]'); await p.click('label:has([name=speed][value="1.5"])'); await p.screenshot({ path: `${out}/설정.png` }); await p.click('label:has(#doze)'); await p.keyboard.press('Escape'); await p.click('#play')
    await p.waitForFunction(() => sound.currentTime > .5); assert.equal(await p.evaluate(() => sound.playbackRate), 1.5); await p.evaluate(() => { window.skip = 29 * 60_000 }); await p.waitForTimeout(900); assert.equal(await p.evaluate(() => sound.paused), false)
    await p.evaluate(() => { window.skip = 31 * 60_000 }); await p.waitForFunction(() => sound.paused); assert.equal(await p.locator('#doze').isChecked(), false); await p.click('#play'); await p.waitForTimeout(900); assert.equal(await p.evaluate(() => sound.paused), false, '다시 누르면 이어서')
    await p.reload(); await ready(p); assert.ok(await p.locator('[name=speed][value="1.5"]').isChecked()); await p.click('#play'); await p.waitForFunction(() => sound.currentTime > .3); assert.equal(await p.evaluate(() => sound.playbackRate), 1.5)
  }],
  '지난 이야기: 한나절 뒤에 다시 펴면 한 번 나온다': [PHONE, async (p) => {
    await open(p); const parts = await p.evaluate(async (id) => (await (await fetch(`books/${id}/book.json`)).json()).chapters.map((c) => c.so_far), id); if (!parts[0]) return '이 편에는 지난 이야기가 없음'
    await p.click('button[popovertarget=toc]'); await p.locator('#toc button').nth(4).click(); await calm(p); await press(p, 'ArrowRight'); await p.reload(); await ready(p); assert.equal(await p.locator('.past').count(), 0, '바로 다시 열면 안 나온다'); const at = await count(p)
    await p.goto(SITE); await p.waitForSelector('.now'); await p.evaluate((k) => { const pos = JSON.parse(localStorage.getItem(k)); pos.at -= 7 * 3600_000; localStorage.setItem(k, JSON.stringify(pos)) }, 'murim:pos:' + id)
    await p.goto(read); await p.waitForSelector('.past[open]'); await ready(p); assert.equal((await text(p, '.past p')).replace(/[“”‘’'"]/g, ''), parts[3].replace(/['"]/g, ''), '5장을 읽던 사람에게는 4장까지'); await p.screenshot({ path: `${out}/지난이야기.png` })
    await p.keyboard.press('ArrowRight'); await calm(p); assert.equal(await count(p), at, '떠 있는 동안에는 쪽이 안 넘어간다'); await p.tap('.past .go'); await p.waitForSelector('.past', { state: 'detached' }); assert.equal(await count(p), at)
    await p.reload(); await ready(p); assert.equal(await p.locator('.past').count(), 0)
  }],
  '홈 화면 앱: 설명서와 아이콘이 맞는다': [PHONE, async (p, ctx) => {
    await p.goto(SITE); const cdp = await ctx.newCDPSession(p), m = await cdp.send('Page.getAppManifest'), { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
    assert.deepEqual(m.errors, []); assert.equal(JSON.parse(m.data).display, 'fullscreen'); assert.deepEqual(installabilityErrors.filter((e) => e.errorId !== 'in-incognito'), [])
  }],
  '서버 주소가 없을 때(배포 전): 알림만 나온다': [PC, async (p) => {
    await p.route('**/books/index.json', async (r) => { const d = await (await r.fetch()).json(); d.api = ''; await r.fulfill({ json: d }) })
    await p.goto(SITE); await p.waitForSelector('.now'); await open(p); await p.click('#say'); await p.waitForSelector('.end .free'); assert.equal(await p.locator('form.review').count(), 0)
  }],
  '저장이 막힌 브라우저: 그래도 읽힌다': [PC, async (p) => {
    await p.addInitScript(() => { for (const k of ['getItem', 'setItem']) Storage.prototype[k] = () => { throw new DOMException('막힘', 'SecurityError') } })
    await p.goto(SITE); await p.waitForSelector('.now'); await open(p); await press(p, 'ArrowRight'); assert.equal(await page(p), 2)
  }],
  '없는 책 주소: 책장으로 보낸다': [PC, async (p) => { await p.goto(SITE + 'read.html?b=1999w01'); await p.waitForSelector('.now'); await p.goto(SITE + 'read.html'); await p.waitForSelector('.now') }, true],
  '화면 여덟 가지: 모든 쪽에서 글이 잘리지 않는다': [PC, async (p) => {
    for (const [width, height] of [[320, 568], [360, 740], [412, 915], [844, 390], [768, 1024], [1024, 768], [1366, 768], [1920, 1080]]) {
      await p.setViewportSize({ width, height }); await p.goto(SITE); await p.waitForSelector('.now'); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width} 책장이 옆으로 넘침`); assert.ok(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight), `${width}x${height} 책장을 내려야 한다`)
      await open(p); const n = await total(p)
      const bad = await p.evaluate(async (n) => { const v = document.getElementById('view'), bad = []; for (let i = 0; i < n; i++) { v.scrollTo({ left: i * v.clientWidth, behavior: 'instant' }); const b = v.getBoundingClientRect(); for (const e of document.querySelectorAll('#flow p, .plate h2, .book .title')) for (const r of e.getClientRects()) if (r.right > b.left + 1 && r.left < b.right - 1 && (r.bottom > b.bottom + 1 || r.left < b.left - 1 || r.right > b.right + 1)) bad.push(`${i + 1}쪽 ${e.textContent.slice(0, 20)}`) } return bad }, n)
      assert.deepEqual(bad, [], `${width}x${height}`)
    }
  }],
  '전체 화면: 읽기를 누르면 바로, 가운데로 메뉴, 나가기, 뒤로': [PHONE, async (p) => {
    const at = () => p.evaluate(() => [Boolean(document.fullscreenElement), document.body.className]), tap = async (x) => { const v = p.viewportSize(); await p.touchscreen.tap(v.width * x, v.height / 2); await calm(p) }
    await p.goto(SITE); await p.waitForSelector('.now'); await p.tap('.now .go'); await ready(p); assert.ok(p.url().endsWith(`/books/${id}/`)); assert.deepEqual(await at(), [true, 'reader full']); await gone(p)
    await tap(0.9); await tap(0.9); await tap(0.1); assert.equal(await page(p), 2); assert.equal(await p.locator('#toast').count(), 0)
    await tap(0.5); assert.ok(await p.locator('.bar').isVisible() && await p.locator('.progress').isVisible()); assert.equal(await page(p), 2, '메뉴는 글 위에 떠서 쪽이 안 바뀐다'); await tap(0.5); assert.deepEqual(await at(), [true, 'reader full'])
    await tap(0.5); await p.tap('button[popovertarget=toc]'); await p.locator('#toc button').nth(4).tap(); await calm(p); const deep = await page(p); assert.ok(deep > 20); await gone(p)
    await tap(0.5); await p.tap('#say'); await calm(p); assert.equal(await text(p, '#say'), '읽던 곳'); assert.ok(await p.locator('#say').isVisible()); await p.tap('#say'); await calm(p); assert.equal(await page(p), deep); await gone(p)
    const was = await p.evaluate((id) => JSON.parse(localStorage.getItem('murim:pos:' + id)).p, id); await p.tap('#full'); await calm(p); assert.deepEqual(await at(), [false, 'reader']); assert.ok(await p.locator('.bar').isVisible()); assert.equal(await p.evaluate((id) => JSON.parse(localStorage.getItem('murim:pos:' + id)).p, id), was, '읽던 문단 그대로')
    await p.tap('#full'); await calm(p); assert.deepEqual(await at(), [true, 'reader full']); await p.evaluate(() => document.exitFullscreen()); await calm(p); assert.deepEqual(await at(), [false, 'reader'], '기기의 뒤로 단추로 풀어도 막대가 돌아온다')
    await p.goBack(); await p.waitForSelector('.now .go'); assert.match(await text(p, '.now .go'), /이어 읽기/); await p.tap('.now .go'); await ready(p); assert.deepEqual(await at(), [true, 'reader full'], '다시 들어오면 또 전체 화면')
  }],
  '전체 화면: 주소로 바로 오면 처음 누를 때': [PHONE, async (p) => {
    await p.goto(read); await ready(p); assert.equal(await p.evaluate(() => document.body.className), 'reader full'); await p.touchscreen.tap(350, 300); await calm(p); assert.ok(await p.evaluate(() => Boolean(document.fullscreenElement))); assert.equal(await page(p), 2)
    for (let i = 0; i < 4; i++) { await p.touchscreen.tap(350, 300); await calm(p) }
    const was = await count(p); assert.match(was, /^6 /); await p.reload(); await ready(p); assert.equal(await count(p), was, '다시 열어도 그 쪽')
  }],
  '전체 화면: 기능이 없는 아이폰은 막대만 걷는다': [PHONE, async (p) => {
    await p.addInitScript(() => Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => undefined })); await p.goto(SITE); await p.waitForSelector('.now'); await p.tap('.now .go'); await p.waitForURL(/books\/\d/); await ready(p)
    assert.equal(await p.evaluate(() => document.body.className), 'reader full'); await p.touchscreen.tap(350, 300); await calm(p); assert.equal(await page(p), 2); await p.tap('#full'); await calm(p); assert.ok(await p.locator('.bar').isVisible())
  }],
  '전체 화면: 화면 다섯 가지 모든 쪽에서 글이 단추에도 안 가린다': [PHONE, async (p) => {
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [820, 1180], [1180, 820]]) {
      await p.setViewportSize({ width, height }); await p.goto(read); await ready(p); const n = await total(p), bad = []
      const line = await p.evaluate(() => document.querySelector('#full span').getBoundingClientRect().bottom)
      for (let i = 0; i < n; i += 3) { await p.evaluate((i) => { const v = document.getElementById('view'); v.scrollTo({ left: i * v.clientWidth, behavior: 'instant' }) }, i); if (await cut(p)) bad.push(i + 1) }
      assert.deepEqual(bad, [], `${width}x${height}`); assert.ok(await p.evaluate((line) => document.getElementById('view').getBoundingClientRect().top + 4 >= line - 4, line), `${width}x${height} 나가기 단추가 글을 가림`)
    }
  }],
  '전체 화면: PC 에는 없다': [PC, async (p) => { await p.goto(read); await ready(p); assert.equal(await p.evaluate(() => document.body.className), 'reader'); assert.ok(!await p.locator('#full').isVisible()) }],
  '글쇠만으로: 탭으로 목차를 열고 고른다': [PC, async (p) => {
    await open(p); await p.locator('button[popovertarget=toc]').focus(); await p.keyboard.press('Enter'); assert.ok(await p.locator('#toc').isVisible()); let name; for (let i = 0; i < 4 && !name; i++) { await p.keyboard.press('Tab'); name = await p.evaluate(() => document.activeElement.closest('#toc button')?.textContent) }
    await p.keyboard.press('Tab'); name = await p.evaluate(() => document.activeElement.textContent); await p.keyboard.press('Enter'); await calm(p)
    assert.equal(await text(p, '#where'), name)
  }],
  '관리자: 틀린 비밀번호, 평 지우기': [PC, async (p, ctx, browser) => {
    const api = 'http://localhost:8798'; assert.equal((await fetch(api + '/admin', { headers: { authorization: 'Basic ' + btoa('x:wrong') } })).status, 401)
    await open(p); await p.click('#say'); await p.waitForSelector('form.review'); const mark = '지울 평 ' + Date.now(); await p.click('label[for=s1]'); await p.fill('textarea', mark); await p.click('form.review .go'); await p.waitForFunction(() => document.querySelector('.say').textContent.includes('남겼습니다'))
    const a = await (await browser.newContext({ httpCredentials: { username: 'x', password: KEY } })).newPage(); await a.goto(api + '/admin'); await a.locator('li', { hasText: mark }).locator('button').click(); await a.waitForURL(api + '/admin'); assert.equal(await a.locator('li', { hasText: mark }).count(), 0); await a.context().close()
  }],
}

;(async () => {
  const browser = await chromium.launch(); let bad = 0
  for (const [name, [opt, run, quiet]] of Object.entries(cases)) {
    if (only && !name.includes(only)) continue
    const ctx = await browser.newContext(opt), p = await ctx.newPage(), errors = []
    p.setDefaultTimeout(15000)
    p.on('pageerror', (e) => errors.push('오류 ' + e.message)); p.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`) })
    try {
      const skip = await run(p, ctx, browser)
      if (!quiet) assert.deepEqual(errors, [], '화면 오류')
      const broken = await p.evaluate(() => [...document.images].filter((i) => i.src && i.complete && !i.naturalWidth).map((i) => i.src)); assert.deepEqual(broken, [], '깨진 그림')
      console.log(skip ? '건너뜀' : '통과', name, skip ?? '')
    } catch (e) { bad++; console.log('실패', name, '\n   ', String(e.message).split('\n').slice(0, 6).join('\n    ')); await p.screenshot({ path: `${out}/실패_${bad}.png` }).catch(() => {}) }
    await ctx.close()
  }
  await browser.close(); console.log(bad ? `실패 ${bad}개` : '모두 통과'); process.exit(bad ? 1 : 0)
})()
