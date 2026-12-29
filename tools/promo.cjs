// 공지글에 붙일 사진 다섯 장(1920x1080). 사이트(localhost:8080)와 서버(worker/check.mjs 첫 줄)를 띄운 뒤
//   node tools/promo.cjs <그림 폴더> <작품번호>
// 화면은 모두 진짜 사이트를 눌러 가며 찍는다. 평은 지어내지 않는다(빈 서버로 찍는다).
const { mkdirSync } = require('node:fs')
const { chromium } = require('playwright')
const [out, id] = process.argv.slice(2)
const SITE = process.env.SITE ?? 'http://localhost:8080/'
const PC = [1440, 810], PAD = [820, 1093], PHONE = [390, 800]
mkdirSync(out, { recursive: true })

;(async () => {
  const browser = await chromium.launch()
  const calm = async (p) => { let was, now; const at = () => p.evaluate(() => document.getElementById('view')?.scrollLeft); now = await at(); do { was = now; await p.waitForTimeout(350); now = await at() } while (was !== now) }

  /** 새 브라우저로 열고 do 를 한 뒤 찍어 그림 주소로 돌려준다 */
  async function shot([width, height], url, act, scale = 2) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: width < 900, isMobile: width < 900 })
    const p = await ctx.newPage()
    await p.goto(SITE + url); await p.waitForFunction(() => document.getElementById('count')?.textContent || document.querySelector('.now')); await p.waitForTimeout(700); await calm(p)
    await act?.(p); await calm(p); await p.waitForTimeout(500)
    const png = await p.screenshot(); await ctx.close()
    return 'data:image/png;base64,' + png.toString('base64')
  }
  const book = `read.html?b=${id}`
  const chapter = (n, more = 0) => async (p) => {
    await p.click('[popovertarget=toc]'); await p.locator('#toc li button').nth(n - 1).click(); await calm(p)
    for (let i = 0; i < more; i++) { await p.locator('#view').focus(); await p.keyboard.press('ArrowRight'); await calm(p) }
  }
  const end = async (p) => { await p.click('#say'); await p.waitForSelector('.review'); await p.waitForTimeout(600) }

  const frame = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
  /** 한지 위에 한 줄 글과 화면들을 얹어 한 장으로. at: [그림, 종류, 왼쪽, 위, 너비, 아래 글] */
  async function sheet(name, head, sub, at) {
    await frame.unroute('**/promo'); await frame.route('**/promo', (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><meta charset="utf-8">
      <link rel="stylesheet" href="vendor/pretendard/pretendardvariable-dynamic-subset.css"><link rel="stylesheet" href="vendor/dokdo/400.css">
      <style>body{margin:0;width:1920px;height:1080px;overflow:hidden;position:relative;background:#f1e8d5 url(hanji.webp);color:#1d1513;word-break:keep-all}
      h1{position:absolute;left:96px;top:52px;margin:0;font:400 104px/1 'East Sea Dokdo';white-space:nowrap}h1 b{color:#b1261c;font-weight:400}
      p{position:absolute;left:100px;top:166px;margin:0;font:500 30px/1.4 'Pretendard Variable';color:#5a4a3f;white-space:nowrap}
      figure{position:absolute;margin:0}figure img{display:block;background:#1d1513;width:100%;box-sizing:border-box;border:12px solid #1d1513;box-shadow:0 26px 60px #1d151355}
      .pc img{border-radius:16px}.pad img{border-width:16px;border-radius:30px}.phone img{border-radius:42px}
      figcaption{margin-top:20px;text-align:center;font:600 28px/1.3 'Pretendard Variable'}</style>
      <h1>${head}</h1><p>${sub}</p>${at.map(([src, kind, x, y, w, cap]) => `<figure class="${kind}" style="left:${x}px;top:${y}px;width:${w}px"><img src="${src}">${cap ? `<figcaption>${cap}</figcaption>` : ''}</figure>`).join('')}` }))
    await frame.goto(SITE + 'promo'); await frame.evaluate(() => document.fonts.ready); await frame.waitForTimeout(400)
    await frame.screenshot({ path: `${out}/${name}.jpg`, quality: 88 }); console.log(name)
  }

  const home = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  await home.goto(SITE); await home.waitForSelector('.now'); await home.waitForTimeout(900)
  await home.screenshot({ path: `${out}/1_대표.jpg`, quality: 88 }); console.log('1_대표')

  await sheet('2_읽는화면', '책장 넘기듯 <b>한 시간</b>', '한지 바탕에 두 쪽 펼침. 누르거나 밀면 한 장씩 넘어갑니다', [
    [await shot(PC, book, chapter(1)), 'pc', 250, 240, 1420]])

  await sheet('3_어디서나', '폰, 패드, <b>컴퓨터</b>', '설치와 가입 없이 주소만 열면 됩니다', [
    [await shot(PC, book, chapter(3, 1)), 'pc', 90, 262, 1130], [await shot(PAD, book), 'pad', 1010, 330, 500], [await shot(PHONE, book, chapter(1, 1)), 'phone', 1500, 350, 330]])

  // 이어 읽기는 첫 화면에 정말로 뜨는 단추를 찍는다: 넷째 장까지 넘긴 뒤 책장으로
  const again = async (p) => { await chapter(4, 2)(p); await p.click('.bar a'); await p.waitForSelector('.now .go'); await p.locator('.now .go').evaluate((e) => scrollTo(0, e.getBoundingClientRect().bottom + scrollY - innerHeight + 60)) }
  const big = async (p) => { await chapter(1, 1)(p); await p.click('[popovertarget=look]'); for (let i = 0; i < 6; i++) await p.click('#bigger') }
  const night = async (p) => { await p.click('[popovertarget=look]'); await p.click('text=밤'); await p.keyboard.press('Escape'); await chapter(1, 1)(p) }
  const phones = [[again, '읽던 곳부터 이어 읽기'], [(p) => p.click('[popovertarget=toc]'), '목차에서 골라 읽기'], [big, '글자 크게'], [night, '밤에는 어둡게']]
  const four = []
  for (const [i, [act, cap]] of phones.entries()) four.push([await shot(PHONE, book, act), 'phone', 120 + i * 440, 246, 360, cap])
  await sheet('4_이어읽기', '창을 닫아도 <b>읽던 곳부터</b>', '같은 기기, 같은 브라우저에서 이어집니다', four)

  await sheet('5_평과후속작', '별점, 평, <b>후속작 내주세요</b>', '바라는 사람이 모이면 후속작을 씁니다. 다 읽지 않아도 남길 수 있습니다', [
    [await shot([1440, 830], book, async (p) => { await end(p); await p.locator('label[for=s5]').click() }), 'pc', 90, 262, 1270],
    [await shot(PHONE, book, end), 'phone', 1450, 246, 370]])
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
