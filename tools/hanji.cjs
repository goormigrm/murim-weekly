// 한지 결 무늬(이어 붙는 투명 타일) 만들기: node tools/hanji.cjs docs/hanji.webp
const { chromium } = require('playwright'); const fs = require('node:fs')
;(async () => {
  const b = await chromium.launch(); const p = await b.newPage()
  const url = await p.evaluate(() => {
    const N = 512, c = Object.assign(document.createElement('canvas'), { width: N, height: N }), g = c.getContext('2d')
    let s = 7; const r = (a = 1, z = 0) => { s = (s * 16807) % 2147483647; return z + (s / 2147483647) * (a - z) }
    const wrap = (f) => { for (const x of [-N, 0, N]) for (const y of [-N, 0, N]) { g.save(); g.translate(x, y); f(); g.restore() } }
    for (let i = 0; i < 46; i++) { // 두께가 고르지 않은 얼룩
      const x = r(N), y = r(N), R = r(170, 60), col = i % 2 ? '120,92,58' : '255,252,244', a = r(0.045, 0.02)
      wrap(() => { const q = g.createRadialGradient(x, y, 0, x, y, R); q.addColorStop(0, `rgba(${col},${a})`); q.addColorStop(1, `rgba(${col},0)`); g.fillStyle = q; g.fillRect(x - R, y - R, 2 * R, 2 * R) })
    }
    for (let y = 0; y < N; y += 4) { g.fillStyle = `rgba(110,84,52,${r(0.035, 0.01)})`; g.fillRect(0, y, N, 1) } // 발 자국
    for (let i = 0; i < 230; i++) { // 닥나무 섬유
      const x = r(N), y = r(N), L = r(190, 24), t = r(6.28), k = r(1.4, -1.4), w = r(1.3, 0.4), light = r() < 0.45
      const col = light ? `rgba(255,253,246,${r(0.32, 0.1)})` : `rgba(112,82,46,${r(0.095, 0.03)})`
      wrap(() => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y)
        g.quadraticCurveTo(x + Math.cos(t + k) * L * 0.5, y + Math.sin(t + k) * L * 0.5, x + Math.cos(t) * L, y + Math.sin(t) * L); g.stroke() })
    }
    for (let i = 0; i < 34; i++) { const x = r(N), y = r(N), w = r(3.4, 1), t = r(6.28), a = r(0.2, 0.06); wrap(() => { g.translate(x, y); g.rotate(t); g.fillStyle = `rgba(96,66,34,${a})`; g.fillRect(0, 0, w, 0.9) }) } // 껍질 티
    return c.toDataURL('image/webp', 0.5)
  })
  fs.writeFileSync(process.argv[2], Buffer.from(url.split(',')[1], 'base64')); await b.close()
})()
