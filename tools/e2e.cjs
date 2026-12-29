// 화면 시험: 사이트(localhost:8080)와 서버(worker/check.mjs 첫 줄)를 띄운 뒤 node tools/e2e.cjs <그림 폴더> <작품번호>
const assert = require('node:assert/strict')
const { chromium, devices } = require('playwright')
const [out, id] = process.argv.slice(2)
const SITE = process.env.SITE ?? 'http://localhost:8080/'
const views = {
  phone: { ...devices['iPhone 13'], defaultBrowserType: undefined },
  pad: { viewport: { width: 820, height: 1180 }, hasTouch: true },
  padwide: { viewport: { width: 1180, height: 820 }, hasTouch: true },
  pc: { viewport: { width: 1440, height: 900 } },
}
const count = (p) => p.evaluate(() => document.getElementById('num').value + ' / ' + document.getElementById('of').textContent)
/** 이어 읽기를 누르고, 전체 화면이면 막대가 보이게 나온다 */
const enter = async (p) => {
  await p.click('.now .go'); await p.waitForFunction(() => document.getElementById('of')?.textContent); await calm(p)
  if (await p.locator('body.full').count()) { await p.click('#full'); await calm(p) }
}
/** 넘기기가 멈출 때까지 (PC 가 바쁘면 오래 걸린다) */
const calm = async (p) => {
  let was, now = await p.evaluate(() => document.getElementById('view')?.scrollLeft)
  do { was = now; await p.waitForTimeout(350); now = await p.evaluate(() => document.getElementById('view')?.scrollLeft) } while (was !== now)
}

;(async () => {
  const browser = await chromium.launch()
  const api = 'http://localhost:8798'
  const admin = await (await browser.newContext({ httpCredentials: { username: 'x', password: 'test-key-0123456789' }, viewport: { width: 1100, height: 1000 } })).newPage()
  const counted = async () => { await admin.goto(api + '/admin'); return Number((await admin.locator('.tile').last().textContent()).match(/읽은 쪽([\d,]+)쪽/)[1].replace(/,/g, '')) }
  const first = await counted()
  for (const [name, opt] of Object.entries(views)) {
    const ctx = await browser.newContext(opt)
    const errors = []
    ctx.on('weberror', (e) => errors.push(String(e.error())))
    let p = await ctx.newPage()
    const shot = (n) => p.screenshot({ path: `${out}/${name}_${n}.png` })
    await p.goto(SITE); await p.waitForSelector('.now'); await calm(p); await shot('1_책장')
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, name + ' 책장이 옆으로 넘침')
    await p.click('.now .go'); await p.waitForFunction(() => document.getElementById('of')?.textContent); await calm(p); await shot('2_장그림')
    if (await p.locator('body.full').count()) { await p.click('#full'); await calm(p) }
    // 넘기기: 글쇠, 오른쪽 누르기
    await p.keyboard.press('ArrowRight'); await calm(p)
    const box = await p.locator('#view').boundingBox()
    await p.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2); await calm(p); await shot('3_본문')
    assert.match(await count(p), /^3 \//, name + ' 두 번 넘기면 3쪽')
    // 글이 쪽 밖으로 잘리지 않는다
    const cut = await p.evaluate(() => {
      const v = document.getElementById('view').getBoundingClientRect()
      return [...document.querySelectorAll('#flow p')].flatMap((e) => [...e.getClientRects()]).filter((r) => r.right > v.left && r.left < v.right && (r.bottom > v.bottom + 1 || r.left < v.left || r.right > v.right)).length
    })
    assert.equal(cut, 0, name + ' 글이 잘림')
    // 브라우저를 닫았다 열어도 그 자리
    for (let i = 0; i < 9; i++) { await p.keyboard.press('ArrowRight'); await calm(p) }
    const before = await count(p)
    if (name !== 'phone') await p.goto('about:blank') // 폰은 앱이 갑자기 죽는 경우로 본다(읽은 자리는 남고, 읽은 양은 그만큼 못 센다)
    await p.close(); p = await ctx.newPage()
    await p.goto(SITE); await p.waitForSelector('.now')
    assert.match(await p.locator('.now .go').textContent(), /이어 읽기 \d+%/)
    await enter(p)
    assert.equal(await count(p), before, name + ' 이어 읽기 자리')
    // 글자를 키워도, 화면을 돌려도 읽던 문단이 보인다
    const seen = () => p.evaluate((id) => { const pos = JSON.parse(localStorage.getItem('murim:pos:' + id)); const e = document.querySelectorAll('#flow > *')[pos.p]; const v = document.getElementById('view').getBoundingClientRect(); return [pos.p, [...e.getClientRects()].some((r) => r.right > v.left && r.left < v.right)] }, id)
    const [para] = await seen()
    await p.click('button[popovertarget=look]'); await p.check('[name=size][value="22"]'); await calm(p); await shot('4_글자')
    let s = await seen(); assert.ok(s[1] && Math.abs(s[0] - para) <= 1, `${name} 글자를 키운 뒤 자리 ${para} -> ${s}`)
    await p.check('#night'); await p.keyboard.press('Escape')
    const { width, height } = p.viewportSize()
    await p.setViewportSize({ width: height, height: width }); await calm(p); await calm(p); await shot('5_돌림_밤')
    s = await seen(); assert.ok(s[1] && Math.abs(s[0] - para) <= 2, `${name} 돌린 뒤 자리 ${para} -> ${s}`)
    await p.setViewportSize({ width, height }); await calm(p)
    // 다 안 읽어도 평 쪽으로 갈 수 있고, 다녀와도 읽던 곳이 그대로다
    const here = await count(p)
    await p.click('#say'); await p.waitForSelector('form.review'); await calm(p); await shot('6_평_읽는중')
    await p.click('#say'); await calm(p)
    assert.equal(await count(p), here, name + ' 평 쪽에 다녀온 뒤 자리')
    await p.click('#say'); await calm(p); await p.goto(SITE); await p.waitForSelector('.now')
    assert.match(await p.locator('.now .go').textContent(), /이어 읽기/, '평 쪽에서 닫아도 읽던 책이다')
    await enter(p)
    assert.equal(await count(p), here, name + ' 평 쪽에서 닫은 뒤 이어 읽기')
    // 마지막 쪽에서 넘기면 끝
    await p.locator('#view').focus(); await p.keyboard.press('End'); await calm(p)
    const total = Number((await count(p)).split('/')[1])
    await p.keyboard.press('ArrowRight'); await p.waitForFunction(() => document.querySelector('.end h2')?.textContent.startsWith('끝까지')); await calm(p)
    await p.click('label[for=s4]'); await p.fill('textarea', `${name} 재미있었다 <b>굵게</b>`); await p.click('form.review .go')
    await p.waitForFunction(() => document.querySelector('.say').textContent.includes('남겼습니다'))
    await p.click('.wish'); await p.waitForFunction(() => document.querySelector('.wish').disabled); await calm(p)
    assert.match(await p.locator('.reviews').textContent(), new RegExp(name + ' 재미있었다 <b>'))
    await shot('7_평')
    await p.goto(SITE); await p.waitForSelector('.now'); assert.equal(await p.locator('.now .go').textContent(), '다시 읽기')
    assert.deepEqual(errors, [], name)
    console.log(name, '통과', before, '전체', total)
    await ctx.close()
  }
  // 읽은 것이 관리자 화면에 잡힌다
  const more = (await counted()) - first
  await admin.screenshot({ path: `${out}/관리자.png`, fullPage: true })
  assert.ok(more >= 36 && more <= 120, `관리자 화면의 읽은 쪽이 ${more} 늘었다`)
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
