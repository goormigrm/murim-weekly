// 여는 데 걸리는 시간. 사이트(localhost:8080)를 띄운 뒤 node tools/speed.cjs <작품번호> (SITE 로 주소를 바꾼다)
// 휴대폰 회선을 흉내 낸다: 왕복 120ms, 초당 1MB. 서버는 0.8초 걸리는 것으로 흉내 내고, 진짜 접속 수는 건드리지 않는다
const { chromium, devices } = require('playwright')
const SITE = process.env.SITE ?? 'http://localhost:8080/', id = process.argv[2]
;(async () => {
  const b = await chromium.launch()
  for (const u of ['', `read.html?b=${id}`]) {
    const c = await b.newContext({ ...devices['iPhone 13'], defaultBrowserType: undefined }), p = await c.newPage()
    await p.route(/workers\.dev|:8798/, async (r) => { await new Promise((ok) => setTimeout(ok, 800)); await r.fulfill({ json: {}, headers: { 'access-control-allow-origin': '*' } }).catch(() => {}) })
    const cdp = await c.newCDPSession(p)
    await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 120, downloadThroughput: 1e6, uploadThroughput: 5e5 })
    const got = []; let bytes = 0
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength }); p.on('request', (r) => got.push(r.url()))
    const t = Date.now(), since = () => ((Date.now() - t) / 1000).toFixed(1) + '초'
    await p.goto(SITE + u, { waitUntil: 'commit' })
    await p.waitForFunction(() => document.querySelector('.now') || document.getElementById('count')?.textContent); const text = since()
    await p.waitForFunction(() => { const i = document.querySelector('.book img'); return i?.complete && i.naturalWidth }); const cover = since()
    await p.waitForFunction(() => document.fonts.status === 'loaded'); await p.waitForLoadState('networkidle'); const all = String(((Date.now() - t) / 1000 - 0.5).toFixed(1)) + '초'
    const font = got.filter((x) => /woff2/.test(x)), by = (re) => font.filter((x) => re.test(x)).length
    console.log(u ? '책   ' : '책장 ', `글 ${text}, 표지 ${cover}, 다 받음 ${all}, ${Math.round(bytes / 1024)}KB, 요청 ${got.length} (글꼴 ${font.length}: 본문 ${by(/gowun|text/)}, 붓 ${by(/dokdo|brush/)}, 단추 ${by(/pretendard|ui/)}, 그림 ${got.filter((x) => /webp/.test(x)).length})`)
    await c.close()
  }
  await b.close()
})()
