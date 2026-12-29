// 수묵 산수 그리기: 투명 바탕에 먹만 남겨 한지 위에 스미게 한다. AI 그림이 없는 자리와 첫 화면에 쓴다.
//   node tools/ink.cjs docs/ink            -> hero.webp(가로, 철면수심), road.webp(가로, 이름 없는 검객), 0.webp ~ 7.webp(세로)
const { chromium } = require('playwright')
const fs = require('node:fs'), path = require('node:path')

/** 산은 [바닥 y, 높이, 잦기, 뾰족함, 먹의 짙기, 안개까지 길이, 씨]. 멀리서 가까이. 값은 그림 높이에 대한 비율 */
const SCENES = {
  cheolmyeon: { sun: [0.5, 0.56, 0.33, 0], night: 1.5, glow: 0.32, sky: 0.05, ridges: [[0.8, 0.26, 2, 3, 0.3, 0.3, 171], [0.95, 0.34, 1.6, 3.6, 0.5, 0.34, 177]], bust: [0.5, 0.605, 2.12] },
  face: { w: 1000, h: 1000, ridges: [], sky: 0, bust: [0.5, 0.42, 1.76], bleed: false },
  hero: { w: 2400, h: 1350, sun: [0.7, 0.3, 0.085, 1], ridges: [[0.62, 0.26, 2.2, 2.2, 0.2, 0.3, 11], [0.72, 0.42, 3.1, 3.4, 0.34, 0.34, 5], [0.86, 0.5, 2.1, 4.2, 0.55, 0.42, 23], [1.05, 0.42, 1.7, 3, 0.8, 0.5, 31]], clear: 0.42, birds: [0.56, 0.22], cliff: 'right', sit: 2.25 },
  road: { w: 2400, h: 1350, sun: [0.7, 0.3, 0.085, 1], ridges: [[0.62, 0.26, 2.2, 2.2, 0.2, 0.3, 11], [0.72, 0.42, 3.1, 3.4, 0.34, 0.34, 5], [0.86, 0.5, 2.1, 4.2, 0.55, 0.42, 23], [1.05, 0.42, 1.7, 3, 0.8, 0.5, 31]], clear: 0.42, birds: [0.56, 0.22], cliff: 'right', hero: 3.4 },
  0: { sun: [0.66, 0.24, 0.15, 1], ridges: [[0.6, 0.22, 1.6, 2, 0.2, 0.25, 3], [0.72, 0.36, 1.9, 3.6, 0.4, 0.3, 8], [0.88, 0.42, 1.5, 4, 0.62, 0.34, 14]], cliff: 'right', hero: 1.5, birds: [0.35, 0.3] },
  1: { sun: [0.3, 0.2, 0.1, 0], night: 1, ridges: [[0.5, 0.18, 1.5, 2.4, 0.22, 0.2, 41], [0.58, 0.26, 1.8, 3, 0.4, 0.16, 47]], water: 0.62, boat: [0.6, 0.76], pine: 'right' },
  2: { ridges: [[0.7, 0.3, 1.2, 2, 0.18, 0.3, 61]], sun: [0.7, 0.2, 0.12, 0], night: 0.8, bamboo: 1 },
  3: { ridges: [[0.5, 0.26, 2, 3, 0.18, 0.24, 71], [0.66, 0.46, 1.7, 4.6, 0.4, 0.36, 77], [0.95, 0.6, 1.3, 5, 0.7, 0.5, 83]], temple: [0.36, 0.52, 1.1], birds: [0.66, 0.2] },
  4: { snow: 1, sun: [0.5, 0.17, 0.08, 0], night: 1.3, ridges: [[0.5, 0.2, 1.8, 2, 0.24, 0.24, 91], [0.68, 0.28, 1.4, 2.4, 0.34, 0.28, 97]], walker: [0.52, 0.83], pine: 'left' },
  5: { rain: 1, ridges: [[0.52, 0.22, 1.6, 2.4, 0.3, 0.3, 101], [0.72, 0.3, 1.9, 3, 0.5, 0.3, 107]], water: 0.76, temple: [0.62, 0.68, 1.5] },
  6: { sun: [0.5, 0.36, 0.24, 1], ridges: [[0.78, 0.2, 1.5, 2, 0.4, 0.26, 121], [0.98, 0.3, 1.2, 2.6, 0.75, 0.4, 127]], birds: [0.42, 0.34], pine: 'left' },
  7: { sun: [0.72, 0.16, 0.09, 0], night: 1, ridges: [[0.56, 0.3, 2.3, 4, 0.24, 0.2, 131], [0.72, 0.5, 2, 5, 0.45, 0.3, 137], [1, 0.6, 1.4, 5.4, 0.72, 0.46, 149]], cliff: 'left', hero: 1.3 },
}

function paint(name, o) {
  const W = o.w ?? 1200, H = o.h ?? 1760
  // ---- 잡음 ----
  const P = new Uint8Array(512); let q = 1; for (const c of name) q = (q * 31 + c.charCodeAt(0)) % 997
  let s = q * 7919 + 13; const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647)
  const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]] }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255]
  const sm = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t, step = (a, b, x) => sm(Math.min(1, Math.max(0, (x - a) / (b - a))))
  const n2 = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), u = sm(x - X), v = sm(y - Y), h = (i, j) => P[(P[(X + i) & 255] + Y + j) & 511] / 255; return mix(mix(h(0, 0), h(1, 0), u), mix(h(0, 1), h(1, 1), u), v) }
  const fbm = (x, y, k = 4) => { let a = 0.5, r = 0, t = 0; for (let i = 0; i < k; i++) { r += a * n2(x, y); t += a; a *= 0.5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7 } return r / t }
  const R = W / H
  // ---- 산등성이: 바위 기둥처럼 솟는 봉우리 ----
  const tops = o.ridges.map(([y, amp, fr, sharp, , , sd]) => Float32Array.from({ length: W }, (_, i) => {
    const x = (i / W) * R * fr + sd * 3.7
    const base = Math.pow(1 - Math.abs(2 * fbm(x * 1.3, sd, 3) - 1), sharp * 0.8)
    const tower = step(0.4, 0.68, fbm(x * 2.6 + 40, sd * 2, 2)) * 0.55
    let k = Math.tanh(base * 0.8 + tower * base) * (0.86 + 0.28 * fbm(x * 5, sd + 7, 3)) + 0.09 * fbm(x * 13, sd, 4) + 0.03 * fbm(x * 60, sd, 2)
    if (o.clear) k *= step(o.clear - 0.3, o.clear + 0.22, i / W) * 0.82 + 0.18 // 글 놓을 자리는 산을 낮춘다
    return (y - amp * k) * H
  }))
  const img = new ImageData(W, H), D = img.data
  const sun = o.sun && { x: o.sun[0] * W, y: o.sun[1] * H, r: o.sun[2] * H * 0.62, red: o.sun[3] }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / H, v = y / H
    const grain = 0.8 + 0.4 * n2(x * 0.45, y * 0.45)
    let ink = 0, red = 0
    // 하늘: 옅은 붓 자국. 달은 칠하지 않고 둘레를 칠해 드러낸다
    const cloud = fbm(u * 2.2 + 3, v * 5 + q, 5)
    ink += (o.sky ?? 0.1) * step(0.42, 0.8, cloud) * (1 - v)
    if (sun) {
      const d = Math.hypot(x - sun.x, y - sun.y) + (fbm(u * 9, v * 9, 3) - 0.5) * sun.r * 0.09
      if (sun.red) red = (1 - step(sun.r * 0.965, sun.r * 1.02, d)) * (0.62 + 0.38 * fbm(u * 5, v * 14, 4)) * (1 - 0.5 * step(0.45, 0.75, fbm(u * 3 + 8, v * 11, 4)))
      if (o.night) { const out = step(sun.r * 0.97, sun.r * 1.04, d); ink = ink * out + out * o.night * 0.42 * Math.exp(-Math.max(0, d - sun.r) / (sun.r * (o.glow ?? 2.6))) * (0.55 + 0.7 * cloud) }
    }
    // 산: 가까운 것이 먼 것을 가리고, 아래로 갈수록 안개에 녹는다
    for (let k = 0; k < tops.length; k++) {
      const [, , , , dark, fade] = o.ridges[k], top = tops[k][x]
      const d = (y - top) / (fade * H)
      if (d < -0.02) continue
      const near = step(-1.2, 1.2, y - top + (n2(x * 0.3, y * 0.3) - 0.5) * 2)
      const slope = tops[k][Math.min(W - 1, x + 6)] - tops[k][Math.max(0, x - 6)]
      const wx = fbm(x * 0.011 + k, y * 0.012, 3) * 3, wy = fbm(x * 0.02, y * 0.016 + k * 5, 3) * 2.4
      const cut = fbm((x + slope * d * 9) * 0.024 + k * 9 + wx, y * 0.011 + d * 2 + wy, 5) // 도끼로 찍은 듯한 준법
      const fine = fbm(x * 0.09 + slope * d, y * 0.022, 3)
      const mist = 1 - step(0.25, 1, d + (fbm(u * 3.2 + k * 5, v * 7, 4) - 0.5) * 0.75)
      const body = dark * (0.28 + 0.95 * step(0.4, 0.66, cut) * (0.55 + 0.6 * fine)) * Math.exp(-d * 1.15)
      const edge = 0.62 * dark * Math.exp(-Math.max(0, y - top) / (3 + 5 * n2(x * 0.02, k))) * step(0.25, 0.6, n2(x * 0.03, k * 7) + 0.18)
      const snow = o.snow ? step(0.02, 0.2, d + (fine - 0.5) * 0.16) : 1
      ink = mix(ink, (body * snow + edge) * mist, near); red *= 1 - near
    }
    // 물: 가로로 끌린 옅은 결
    if (o.water && v > o.water) {
      const d = (v - o.water) / (1 - o.water), w = fbm(u * 4 + fbm(u * 3, v * 30, 2) * 3, v * 64 + fbm(u * 6, v * 9, 2) * 5, 4)
      ink = mix(ink, 0.3 * step(0.56, 0.72, w) * (0.35 + d) + 0.05, step(0, 0.05, d))
      if (sun && !sun.red && Math.abs(x - sun.x) < sun.r * (0.55 + d)) ink *= 0.35 + 0.65 * step(0.45, 0.6, n2(u * 9, v * 90))
    }
    ink = Math.min(1, ink * grain)
    // 가장자리로 갈수록 종이로 돌아간다
    const rim = Math.min(x, W - x) / W, tb = Math.min(y, (H - y) * 1.2) / H, ragged = (fbm(u * 7, v * 7, 4) - 0.5) * 0.11
    const keep = o.bleed === false ? 1 : step(0, 0.085, rim + ragged) * step(0, 0.075, tb + ragged)
    ink *= keep; red *= keep * grain
    const a = Math.min(1, ink + red), i = (y * W + x) * 4, t = Math.min(1, ink * 1.15), f = red / (ink + red + 1e-6)
    D[i] = mix(mix(92, 22, t), 196, f); D[i + 1] = mix(mix(82, 16, t), 40, f); D[i + 2] = mix(mix(80, 17, t), 32, f); D[i + 3] = a * 255
  }
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d')
  g.putImageData(img, 0, 0)

  // ---- 붓으로 얹는 것 ----
  const INK = (a) => `rgba(22,16,17,${a})`, RED = (a) => `rgba(196,40,32,${a})`
  const r = (a, b) => a + rnd() * (b - a)
  const star = (x, y, R) => { g.beginPath(); for (let i = 0; i < 10; i++) { const t = -Math.PI / 2 + (i * Math.PI) / 5 + 0.12, q = i % 2 ? R * 0.42 : R * (0.88 + 0.24 * ((i * 7) % 5) / 5); g.lineTo(x + Math.cos(t) * q, y + Math.sin(t) * q) } g.closePath() }
  const SKIN = [205, 62, 44], PAPER = '#f4ecdb'
  const stroke = (pts, w0, w1, a) => { // 눌렀다 빼는 붓: 굵기가 변하고 끝이 갈라진다
    for (let h = 0; h < 3; h++) { const ox = r(-w0, w0) * 0.12, oy = r(-w0, w0) * 0.12
      for (let i = 1; i < pts.length; i++) { const t = i / pts.length; g.strokeStyle = INK(a * (h ? 0.45 : 1)); g.lineWidth = Math.max(0.5, mix(w0, w1, t) * r(0.82, 1.1)); g.lineCap = 'round'; g.beginPath(); g.moveTo(pts[i - 1][0] + ox, pts[i - 1][1] + oy); g.lineTo(pts[i][0] + ox, pts[i][1] + oy); g.stroke() } }
  }
  const curve = (x0, y0, x1, y1, x2, y2, n = 26) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, m = 1 - t; return [m * m * x0 + 2 * m * t * x1 + t * t * x2 + r(-1, 1), m * m * y0 + 2 * m * t * y1 + t * t * y2 + r(-1, 1)] })
  const needles = (x, y, R, a) => { for (let i = 0; i < 34; i++) { const t = -Math.PI * r(0.02, 0.98), l = R * r(0.75, 1.05); g.strokeStyle = INK(a * r(0.5, 1)); g.lineWidth = r(0.9, 1.9); g.beginPath(); g.moveTo(x + r(-3, 3), y); g.quadraticCurveTo(x + Math.cos(t) * l * 0.5, y + Math.sin(t) * l * 0.42, x + Math.cos(t) * l, y + Math.sin(t) * l * 0.8); g.stroke() } }
  const branch = (x, y, ang, len, w, depth, k) => {
    const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len, bend = r(-0.35, 0.35) * len
    const pts = curve(x, y, (x + x2) / 2 - Math.sin(ang) * bend, (y + y2) / 2 + Math.cos(ang) * bend, x2, y2, 18)
    stroke(pts, w, w * 0.62, 0.86)
    if (depth) for (const m of [0.55, 0.8, 1]) { const [a, b] = pts[Math.min(18, Math.round(m * 18))]; branch(a, b, ang + r(-0.95, 0.95), len * r(0.42, 0.62), w * 0.5, depth - 1, k) }
    if (depth < 2) for (let i = 0; i < 3; i++) { const [a, b] = pts[Math.floor(r(6, 18))]; needles(a, b, k * r(0.75, 1.2), 0.8) }
  }
  if (o.pine) { const L = o.pine === 'left', x = L ? W * 0.03 : W * 0.97; branch(x, H * 0.36, L ? 0.12 : Math.PI - 0.12, W * 0.33, 26, 2, 46) }

  if (o.cliff) { // 앞쪽 벼랑
    const L = o.cliff === 'left', X = (t) => (L ? t * W : W - t * W), y0 = H * (W > H ? 0.68 : 0.74), len = W > H ? 0.3 : 0.5
    g.save(); g.beginPath(); g.moveTo(X(-0.02), y0 - H * 0.03)
    const lip = []; for (let i = 0; i <= 60; i++) { const t = i / 60; lip.push([X(t * len), y0 - H * 0.03 * (1 - t) + (fbm(t * 9, 3, 4) - 0.5) * H * 0.028]) }
    lip.forEach(([a, b]) => g.lineTo(a, b))
    for (let i = 0; i <= 60; i++) { const t = i / 60; g.lineTo(X(len * (1 - 0.05 * Math.sqrt(t) - 0.42 * t * t) - 0.02 * Math.sin(t * 13) * (1 - t) - 0.035 * fbm(t * 14, 5, 4)), y0 + t * H * 0.36) }
    g.lineTo(X(-0.02), H); g.closePath(); g.clip()
    const E = g.createLinearGradient(0, y0 - H * 0.05, 0, y0 + H * 0.36); E.addColorStop(0, '#000'); E.addColorStop(0.7, '#000'); E.addColorStop(1, 'rgba(0,0,0,0)'); g.globalCompositeOperation = 'destination-out'; g.fillStyle = E; g.fillRect(0, y0 - H * 0.1, W, H); g.globalCompositeOperation = 'source-over'
    const G = g.createLinearGradient(0, y0 - H * 0.05, 0, y0 + H * 0.3); G.addColorStop(0, INK(0.95)); G.addColorStop(0.4, INK(0.72)); G.addColorStop(1, INK(0)); g.fillStyle = G; g.fillRect(0, y0 - H * 0.1, W, H * 0.5)
    g.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 420; i++) { const a = X(r(0, len)), b = y0 + r(H * 0.012, H * 0.3); g.strokeStyle = `rgba(0,0,0,${r(0.04, 0.32)})`; g.lineWidth = r(0.8, 4); g.beginPath(); g.moveTo(a, b); g.lineTo(a + r(-9, 9) + (L ? -1 : 1) * 14, b + r(16, 80)); g.stroke() }
    g.restore()
    for (let i = 0; i < 90; i++) { const [a, b] = lip[Math.floor(r(0, 60))]; g.strokeStyle = INK(r(0.4, 0.9)); g.lineWidth = r(0.8, 2); g.beginPath(); g.moveTo(a, b + 3); g.quadraticCurveTo(a + r(-6, 6), b - r(6, 14), a + r(4, 20) * (L ? 1 : -1), b - r(8, 26)); g.stroke() } // 풀
    const [a, b] = lip[50]; if (o.hero) man(a, b + 4, o.hero * H / 1000, L ? 1 : -1); if (o.sit) sit(lip[50][0], lip[50][1] + 2, o.sit * H / 1000)
  }
  /** 삿갓 쓴 무사의 뒷모습. 발끝이 (x, y), f 는 바라보는 쪽, 옷자락은 반대로 날린다 */
  function man(x, y, k, f) {
    g.save(); g.translate(x, y); g.scale(k * f, k)
    g.fillStyle = INK(0.96)
    g.beginPath(); g.moveTo(-8, -83); g.bezierCurveTo(-15, -76, -15, -58, -13, -46) // 어깨, 등
    g.bezierCurveTo(-26, -34, -44, -30, -66, -33); g.bezierCurveTo(-54, -25, -50, -23, -44, -21); g.bezierCurveTo(-52, -17, -58, -15, -70, -14) // 날리는 자락
    g.bezierCurveTo(-46, -4, -26, -4, -14, -1); g.lineTo(9, -1); g.bezierCurveTo(12, -18, 13, -34, 11, -48); g.bezierCurveTo(14, -58, 13, -76, 7, -83); g.closePath(); g.fill()
    g.fillRect(-7, -3, 6, 5); g.fillRect(3, -3, 6, 5)
    g.beginPath(); g.ellipse(0, -89, 5.5, 7.5, 0, 0, 7); g.fill()
    g.beginPath(); g.moveTo(-23, -88); g.bezierCurveTo(-12, -96, -5, -104, 0, -107); g.bezierCurveTo(5, -104, 12, -96, 23, -88); g.bezierCurveTo(10, -91, -10, -91, -23, -88); g.fill() // 삿갓
    g.strokeStyle = INK(0.96); g.lineCap = 'round'; g.lineWidth = 3; g.beginPath(); g.moveTo(12, -56); g.lineTo(-38, -44); g.stroke(); g.lineWidth = 1.6; g.beginPath(); g.moveTo(10, -61); g.lineTo(13, -50); g.stroke() // 허리의 검
    g.fillStyle = RED(0.95); g.beginPath(); g.moveTo(-7, -83); g.bezierCurveTo(-24, -92, -38, -78, -62, -88); g.bezierCurveTo(-50, -80, -42, -74, -26, -78); g.bezierCurveTo(-34, -72, -44, -70, -54, -70); g.bezierCurveTo(-34, -64, -18, -72, -6, -77); g.closePath(); g.fill() // 붉은 목도리
    g.restore()
  }
  /** 붓글씨처럼 굵기가 변하는 선. d 는 SVG 길, w 는 가장 굵은 곳 */
  function line(d, w, color = INK(0.94), taper = 0.25) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', d)
    const L = el.getTotalLength(), n = Math.max(6, Math.ceil(L / 1.1)), z = r(0, 99)
    g.fillStyle = color
    for (let i = 0; i <= n; i++) { const t = i / n, q = el.getPointAtLength(t * L), e = Math.min(1, taper + (1 - taper) * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.06)) * 1.15); const k = (w / 2) * e * (0.82 + 0.36 * n2(t * L * 0.06 + z, 3)); g.beginPath(); g.arc(q.x + (n2(t * L * 0.05 + z, 9) - 0.5) * 1.6, q.y + (n2(t * L * 0.05, z) - 0.5) * 1.6, Math.max(0.3, k), 0, 7); g.fill() }
  }
  /** 물감이 고인 듯한 면: 결이 얼룩지고 가장자리가 짙다 */
  function wash(d, [cr, cg, cb], lo = 0.72, dark = 0.3) {
    const c2 = Object.assign(document.createElement('canvas'), { width: W, height: H }), a = c2.getContext('2d'), m = g.getTransform()
    a.setTransform(m); a.fillStyle = '#000'; a.fill(new Path2D(d))
    const c3 = Object.assign(document.createElement('canvas'), { width: W, height: H }), b = c3.getContext('2d'); b.filter = `blur(${5 * m.a}px)`; b.drawImage(c2, 0, 0)
    const A = a.getImageData(0, 0, W, H), B = b.getImageData(0, 0, W, H).data, D = A.data
    for (let i = 3; i < D.length; i += 4) if (D[i]) { const x = ((i >> 2) % W), y = Math.floor((i >> 2) / W), n = fbm(x * 0.008, y * 0.008 + 5, 4), e = step(0.55, 1, 1 - B[i] / 255 + 0.45), sh = 1 - dark * (e * 0.8 + step(0.5, 0.75, n) * 0.5); D[i - 3] = cr * sh; D[i - 2] = cg * sh; D[i - 1] = cb * sh; D[i] *= mix(lo, 1, step(0.3, 0.7, n) * 0.7 + e * 0.3) * (0.93 + 0.14 * n2(x * 0.6, y * 0.6)) }
    a.putImageData(A, 0, 0); g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(c2, 0, 0); g.restore()
  }
  /** 철면수심 앞모습(가슴까지). 국수 그릇을 들고 검을 멨다. (x, y) 는 얼굴 한가운데 */
  function bust(x, y, k) {
    g.save(); g.translate(x, y); g.scale(k, k)
    // 등에 멘 검
    g.save(); g.rotate(0.62); g.fillStyle = INK(0.95); g.fillRect(118, -172, 15, 74); g.fillStyle = '#b98a35'; g.fillRect(104, -100, 43, 10); g.fillRect(116, -180, 19, 9); g.fillStyle = INK(0.9); g.fillRect(117, -90, 17, 120)
    g.strokeStyle = 'rgba(244,236,219,.35)'; g.lineWidth = 1.4; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(118, -164 + i * 11); g.lineTo(133, -156 + i * 11); g.stroke() } g.restore()
    line('M 196 -72 C 214 -50 200 -30 216 -4', 5, RED(0.95)); line('M 198 -70 C 224 -56 220 -30 236 -14', 4, RED(0.9)); line('M 197 -71 C 200 -46 190 -28 196 -2', 3.5, RED(0.9))
    // 몸
    const robe = 'M -62 104 C -120 118 -176 140 -196 208 C -206 246 -212 300 -216 430 L 216 430 C 212 300 206 246 196 208 C 176 140 120 118 62 104 Z'
    wash(robe, [30, 24, 26], 0.9, 0.35)
    g.fillStyle = PAPER; g.fill(new Path2D('M -44 100 L 2 200 L 46 100 Z')) // 속깃
    g.fillStyle = INK(0.97); g.fill(new Path2D('M -70 100 C -58 150 -30 200 8 240 L 26 214 C -4 184 -22 146 -30 104 Z M 70 100 C 58 156 20 214 -30 262 L -60 236 C -10 196 20 150 30 104 Z'))
    for (const d of ['M -150 160 C -136 200 -140 250 -152 300', 'M 152 164 C 138 204 144 250 150 304', 'M -112 140 C -90 180 -84 214 -88 262', 'M 112 146 C 96 182 92 214 96 256']) line(d, 3, 'rgba(244,236,219,.22)')
    // 귀, 얼굴
    wash('M -92 -30 C -128 -52 -150 -20 -138 14 C -131 36 -112 44 -98 32 Z M 92 -30 C 128 -52 150 -20 138 14 C 131 36 112 44 98 32 Z', SKIN, 0.88, 0.36)
    const face = 'M -90 -72 C -102 -34 -98 -4 -106 26 C -126 58 -118 106 -76 126 C -42 144 42 144 76 126 C 118 106 126 58 106 26 C 98 -4 102 -34 90 -72 C 60 -96 -60 -96 -90 -72 Z'
    g.fillStyle = PAPER; g.fill(new Path2D(face)); wash(face, SKIN, 0.86, 0.34)
    for (const f of [-1, 1]) { const G = g.createRadialGradient(f * 78, 66, 4, f * 78, 66, 36); G.addColorStop(0, 'rgba(165,28,22,.5)'); G.addColorStop(1, 'rgba(165,28,22,0)'); g.fillStyle = G; g.fillRect(f * 78 - 36, 30, 72, 72) } // 볼
    // 잿빛 옆머리
    wash('M -97 -66 L -106 -16 C -98 -8 -92 -14 -90 -24 L -78 -74 Z M 97 -66 L 106 -16 C 98 -8 92 -14 90 -24 L 78 -74 Z', [150, 146, 142], 0.9, 0.3)
    for (let i = 0; i < 5; i++) for (const f of [-1, 1]) line(`M ${f * (99 - i * 1.4)} ${-58 + i * 9} L ${f * (86 - i * 0.6)} ${-62 + i * 9}`, 1.6, INK(0.55))
    // 머리: 뻗친 가닥
    const hair = 'M -100 -46 C -112 -62 -122 -74 -140 -84 C -122 -86 -110 -88 -100 -88 C -112 -108 -122 -124 -130 -146 C -108 -134 -92 -124 -78 -114 C -84 -140 -86 -160 -88 -186 C -70 -168 -54 -150 -42 -134 C -36 -160 -30 -182 -16 -210 C -8 -184 0 -160 6 -138 C 18 -160 30 -180 50 -200 C 50 -174 50 -150 52 -128 C 70 -144 86 -158 108 -170 C 102 -146 94 -124 86 -108 C 102 -114 122 -120 142 -124 C 130 -106 114 -92 102 -82 C 114 -80 126 -76 138 -68 C 122 -64 108 -58 99 -46 L 84 -72 C 76 -62 72 -56 66 -46 C 62 -60 56 -66 48 -72 C 40 -58 32 -50 22 -42 C 20 -56 14 -64 6 -70 C -4 -58 -14 -50 -26 -44 C -26 -58 -32 -66 -40 -72 C -48 -60 -56 -54 -68 -46 C -68 -60 -74 -68 -82 -74 Z'
    wash(hair, [24, 18, 19], 0.95, 0.4)
    for (const d of ['M -118 -132 C -100 -112 -88 -100 -72 -84', 'M -82 -170 C -70 -140 -62 -118 -50 -92', 'M -18 -196 C -20 -170 -22 -150 -26 -132', 'M 44 -188 C 34 -160 30 -136 28 -100', 'M 98 -158 C 80 -134 70 -112 62 -88', 'M 128 -118 C 106 -104 92 -92 80 -78']) line(d, 2.6, 'rgba(244,236,219,.28)', 0.1)
    star(2, -104, 21); g.fillStyle = PAPER; g.fill()
    // 눈썹, 눈
    for (const f of [-1, 1]) {
      const q = (d) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${a * f} ${b}`)
      line(q('M 12 -20 C 28 -36 50 -46 82 -30'), 11, INK(0.96), 0.3)
      g.fillStyle = PAPER; g.fill(new Path2D(q('M 14 2 C 30 -6 54 -6 70 4 C 58 17 28 17 14 2 Z')))
      g.save(); g.clip(new Path2D(q('M 14 2 C 30 -6 54 -6 70 4 C 58 17 28 17 14 2 Z'))); g.fillStyle = INK(0.97); g.beginPath(); g.arc(f * 41 + 5, 1, 8.5, 0, 7); g.fill(); g.fillStyle = PAPER; g.beginPath(); g.arc(f * 41 + 8, 1.5, 2, 0, 7); g.fill(); g.restore()
      wash(q('M 10 0 C 26 -18 58 -18 75 2 C 56 -4 30 -4 10 0 Z'), [172, 42, 30], 0.9, 0.2) // 무거운 눈꺼풀
      line(q('M 8 2 C 28 -8 56 -8 77 4'), 6, INK(0.96), 0.35); line(q('M 20 10 C 34 18 52 18 66 10'), 2.4, INK(0.75)); line(q('M 22 21 C 36 28 52 27 64 20'), 1.8, INK(0.4))
      line(q('M 30 44 C 50 56 54 78 42 94'), 3.4, INK(0.8)); line(q('M 100 58 C 86 68 82 88 92 106'), 3, INK(0.6))
      line(q('M 108 -14 C 124 -26 136 -8 126 10 C 122 18 114 18 110 12'), 2.8, INK(0.72))
      line(q('M 6 30 C 10 38 14 40 20 40 C 32 40 32 26 24 22'), 3.6, INK(0.9)) // 콧방울
      line(q('M 92 -30 C 128 -52 150 -20 138 14 C 131 36 112 44 98 32'), 5, INK(0.95))
    }
    line('M -5 -26 C -7 -18 -6 -12 -9 -4', 2.6, INK(0.7)); line('M 6 -27 C 8 -19 6 -12 10 -5', 2.6, INK(0.7)); line('M -6 34 C -2 38 2 38 6 34', 2.6, INK(0.8))
    // 쑥 내민 입
    wash('M -25 74 C -18 58 -6 58 0 64 C 6 58 18 58 25 74 C 20 92 -20 92 -25 74 Z', [150, 28, 24], 0.95, 0.3)
    line('M -26 74 C -18 57 -6 58 0 64 C 6 58 18 57 26 74', 4.4, INK(0.95)); line('M -24 76 C -16 92 16 92 24 76', 4, INK(0.95)); line('M -20 75 C -8 71 8 71 20 75', 4, INK(0.97)); line('M -13 101 C -5 105 6 105 14 100', 2.6, INK(0.6))
    line('M -90 -66 C -101 -34 -98 -4 -106 26 C -126 58 -118 106 -76 126 C -42 144 42 144 76 126 C 118 106 126 58 106 26 C 98 -4 101 -34 90 -66', 6.5, INK(0.96), 0.45)
    // 국수 그릇과 손
    const by = 236
    g.fillStyle = PAPER; g.beginPath(); g.ellipse(0, by, 84, 19, 0, 0, 7); g.fill(); wash(`M -80 ${by} C -80 ${by - 23} 80 ${by - 23} 80 ${by} C 80 ${by + 22} -80 ${by + 22} -80 ${by} Z`, [206, 52, 30], 0.92, 0.2)
    for (let i = 0; i < 15; i++) { const a = r(-64, 40), b = by + r(-8, 9); line(`M ${a} ${b} C ${a + 10} ${b - r(4, 12)} ${a + 22} ${b + r(2, 9)} ${a + r(28, 44)} ${b - r(-3, 5)}`, 3.6, 'rgba(247,226,170,.95)', 0.6) }
    for (const [a, b, c] of [[-34, -6, 0.3], [18, 4, -0.4], [40, -7, 0.2]]) { g.save(); g.translate(a, by + b); g.rotate(c); g.fillStyle = '#6b3a2a'; g.beginPath(); g.ellipse(0, 0, 17, 6, 0, 0, 7); g.fill(); g.fillStyle = '#e9cfae'; g.beginPath(); g.ellipse(0, -2, 12, 2, 0, 0, 7); g.fill(); g.restore() } // 차돌
    for (const [a, b] of [[-8, 7], [30, -9], [-54, 3], [2, -11]]) { g.fillStyle = '#5b7a3a'; g.beginPath(); g.ellipse(a, by + b, 6, 2.4, 0.5, 0, 7); g.fill() }
    wash(`M -86 ${by} C -80 ${by + 62} -44 ${by + 88} 0 ${by + 90} C 44 ${by + 88} 80 ${by + 62} 86 ${by} C 70 ${by + 26} -70 ${by + 26} -86 ${by} Z`, [32, 25, 26], 0.96, 0.3)
    line(`M -86 ${by + 1} C -70 ${by + 27} 70 ${by + 27} 86 ${by + 1}`, 4.5, '#c39339', 0.7); line(`M -76 ${by + 40} C -50 ${by + 64} 50 ${by + 64} 76 ${by + 40}`, 2, 'rgba(195,147,57,.8)', 0.5)
    for (const f of [-1, 1]) {
      const q = (d) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${a * f} ${b}`)
      wash(q('M 192 236 C 160 236 128 252 106 268 L 116 312 C 150 316 186 318 212 326 Z'), [34, 27, 29], 0.94, 0.3)
      const hand = q('M 118 268 C 100 256 84 254 74 262 C 62 268 60 280 70 284 C 58 290 60 302 72 304 C 66 312 74 320 86 318 C 100 320 114 314 122 308 Z')
      g.fillStyle = PAPER; g.fill(new Path2D(hand)); wash(hand, SKIN, 0.9, 0.3); line(hand.replace(' Z', ''), 4, INK(0.95)); line(q('M 72 284 C 82 282 90 283 96 286'), 2.6, INK(0.8)); line(q('M 73 304 C 82 301 90 301 96 303'), 2.6, INK(0.8))
      line(q('M 104 266 C 110 282 112 300 116 314'), 4, INK(0.95))
    }
    g.save(); g.translate(52, by - 4); g.rotate(-0.95); g.fillStyle = '#7d1f17'; g.fillRect(-10, -3, 118, 4.6); g.rotate(0.07); g.fillRect(-10, 7, 118, 4.6); g.restore() // 젓가락
    g.restore()
  }

  /** 벼랑 끝에 걸터앉아 국수를 먹는 철면수심. 왼쪽을 본다. (x, y) 는 앉은 자리 */
  function sit(x, y, k) {
    g.save(); g.translate(x, y); g.scale(k, k)
    g.fillStyle = INK(0.96)
    g.fill(new Path2D('M 74 14 L 77 -92 L 82 -92 L 82 14 Z M 69 -92 L 90 -92 L 90 -87 L 69 -87 Z M 76 -114 L 83 -114 L 83 -92 L 76 -92 Z')) // 꽂아 둔 검
    line('M 80 -112 C 92 -106 90 -94 100 -88', 2.6, RED(0.95)); line('M 80 -112 C 96 -112 98 -100 108 -98', 2, RED(0.9))
    g.fillStyle = INK(0.97)
    g.fill(new Path2D('M -10 -62 C -26 -56 -34 -34 -36 -16 C -50 -18 -60 -14 -62 -6 C -64 10 -66 26 -72 38 L -58 40 C -54 26 -50 14 -46 6 L -20 6 L 34 6 C 56 6 84 12 112 4 C 98 2 88 -4 82 -10 C 70 -14 60 -22 48 -36 C 40 -52 30 -60 16 -64 Z')) // 몸, 늘어뜨린 다리, 자락
    g.fill(new Path2D('M -34 4 C -40 18 -44 30 -52 44 L -38 45 C -32 32 -26 20 -20 6 Z'))
    for (const d of ['M 10 -52 C 22 -36 26 -18 24 0', 'M 28 -44 C 40 -28 52 -14 70 -4', 'M -22 -40 C -24 -26 -22 -12 -26 0']) line(d, 1.3, 'rgba(244,236,219,.3)')
    // 얼굴(옆모습), 귀
    const face = new Path2D('M 10 -106 L -17 -104 C -23 -98 -20 -93 -26 -87 C -29 -83 -23 -82 -22 -80 C -30 -79 -30 -73 -23 -72 C -24 -62 -14 -56 0 -57 L 16 -60 L 20 -92 Z')
    g.fillStyle = PAPER; g.fill(face); g.fillStyle = 'rgb(200,56,40)'; g.fill(face)
    g.fillStyle = 'rgba(140,24,18,.35)'; g.fill(new Path2D('M 20 -92 L 16 -60 L 0 -57 C -8 -57 -12 -58 -16 -61 C 2 -62 8 -76 8 -92 Z'))
    g.fillStyle = 'rgb(150,146,142)'; g.fill(new Path2D('M -4 -104 L 14 -104 L 19 -84 L 12 -78 L 6 -92 L -2 -94 Z'))
    g.fillStyle = INK(0.97); g.fill(new Path2D('M -18 -101 C -24 -106 -30 -109 -36 -109 C -30 -114 -26 -115 -22 -115 C -26 -122 -28 -128 -28 -136 C -20 -131 -15 -127 -11 -123 C -10 -132 -8 -139 -3 -146 C 0 -138 2 -132 4 -126 C 9 -133 14 -138 22 -142 C 21 -134 20 -128 19 -122 C 26 -125 32 -127 40 -127 C 35 -121 30 -116 26 -112 C 32 -111 37 -108 42 -104 C 35 -102 29 -101 25 -99 C 29 -94 31 -90 31 -84 C 26 -87 21 -88 18 -90 C 16 -98 10 -103 0 -103 Z'))
    star(-4, -117, 6); g.fillStyle = PAPER; g.fill()
    g.fillStyle = 'rgb(206,66,48)'; g.beginPath(); g.ellipse(5, -84, 6, 8.5, 0.15, 0, 7); g.fill(); g.strokeStyle = INK(0.85); g.lineWidth = 1.5; g.stroke()
    line('M -20 -95 C -15 -98 -10 -98 -5 -95', 2.6); line('M -18 -89 C -14 -91 -10 -91 -7 -89', 1.8)
    // 목도리
    g.fillStyle = RED(0.97); g.fill(new Path2D('M -14 -61 C -4 -54 12 -56 20 -63 C 34 -72 50 -60 78 -74 C 66 -58 52 -54 40 -54 C 54 -48 64 -50 72 -50 C 54 -40 34 -46 20 -54 C 8 -48 -8 -50 -16 -56 Z'))
    // 팔, 그릇, 젓가락, 국수
    g.fillStyle = INK(0.97); g.fill(new Path2D('M -8 -54 C -20 -46 -34 -42 -46 -42 L -44 -32 C -28 -30 -10 -34 2 -42 Z'))
    g.fillStyle = 'rgb(200,56,40)'; g.beginPath(); g.ellipse(-48, -39, 6, 5, 0, 0, 7); g.fill()
    for (let i = 0; i < 5; i++) line(`M ${-46 - i * 2} -52 C ${-45 - i * 2} -60 ${-38 - i} -70 ${-27 - i * 0.4} ${-75 + i * 0.6}`, 1.5, 'rgba(226,196,130,.98)', 0.8)
    g.fillStyle = INK(0.97); g.fill(new Path2D('M -66 -52 C -65 -40 -58 -36 -50 -36 C -42 -36 -35 -40 -34 -52 Z')); g.fillStyle = '#c39339'; g.fillRect(-67, -53.5, 34, 2.2)
    g.strokeStyle = '#7d1f17'; g.lineWidth = 1.7; g.beginPath(); g.moveTo(-50, -66); g.lineTo(-14, -48); g.moveTo(-49, -63); g.lineTo(-14, -45); g.stroke()
    // 김
    for (const [d, w] of [['M -52 -58 C -66 -76 -44 -88 -56 -108 C -66 -124 -48 -136 -56 -154', 5], ['M -60 -58 C -76 -72 -60 -90 -72 -104 C -82 -118 -70 -130 -76 -142', 4], ['M -44 -62 C -52 -78 -36 -94 -44 -116', 3]]) line(d, w, INK(0.1), 0.1)
    g.restore()
  }
  if (o.bust) bust(o.bust[0] * W, o.bust[1] * H, o.bust[2])
  if (o.walker) man(o.walker[0] * W, o.walker[1] * H, 1.15 * H / 1000, 1)
  if (o.boat) {
    const x = o.boat[0] * W, y = o.boat[1] * H, k = H / 1000
    g.save(); g.translate(x, y); g.scale(k, k); g.fillStyle = INK(0.92)
    g.beginPath(); g.moveTo(-120, -14); g.bezierCurveTo(-70, 10, 60, 12, 128, -20); g.bezierCurveTo(70, -4, -60, -4, -120, -14); g.fill()
    g.beginPath(); g.moveTo(-30, -4); g.bezierCurveTo(-26, -34, 26, -36, 34, -5); g.fill()
    g.lineWidth = 2; g.strokeStyle = INK(0.85); g.beginPath(); g.moveTo(96, -96); g.lineTo(74, 34); g.stroke()
    g.restore(); man(x + 78 * k, y - 8 * k, 0.62 * k, 1)
    for (let i = 0; i < 26; i++) { g.strokeStyle = INK(r(0.1, 0.35)); g.lineWidth = r(1, 3); const a = x + r(-190, 190), b = y + r(10, 60); g.beginPath(); g.moveTo(a, b); g.lineTo(a + r(30, 130), b + r(-1, 1)); g.stroke() }
  }
  if (o.temple) { // 안개 속 누각
    const [tx, ty, k] = o.temple; g.save(); g.translate(tx * W, ty * H); g.scale(k * H / 1000, k * H / 1000); g.fillStyle = INK(0.9)
    for (const [y, w] of [[0, 78], [-46, 60], [-86, 42]]) {
      g.beginPath(); g.moveTo(-w - 24, y - 12); g.bezierCurveTo(-w - 4, y - 8, -w * 0.5, y - 20, -w * 0.32, y - 32); g.lineTo(w * 0.32, y - 32); g.bezierCurveTo(w * 0.5, y - 20, w + 4, y - 8, w + 24, y - 12); g.bezierCurveTo(w, y, -w, y, -w - 24, y - 12); g.fill()
      for (let i = -3; i <= 3; i++) g.fillRect((i * w) / 3.6 - 1.6, y - 4, 3.2, 26)
      g.fillStyle = INK(0.35); g.fillRect(-w * 0.8, y + 2, w * 1.6, 20); g.fillStyle = RED(0.8); g.fillRect(-4, y + 4, 8, 15); g.fillStyle = INK(0.9)
    }
    g.fillRect(-1.5, -136, 3, 22); g.restore()
  }
  if (o.bamboo) for (const [x, w, a] of [[0.1, 30, 0.35], [0.9, 26, 0.3], [0.2, 40, 0.9], [0.8, 34, 0.8], [0.055, 48, 0.95], [0.96, 44, 0.95]]) {
    let y = H * 1.0, bx = x * W; const lean = r(-0.03, 0.03)
    while (y > -40) { const L = r(170, 240), nx = bx + lean * L; const G = g.createLinearGradient(bx - w / 2, 0, bx + w / 2, 0); G.addColorStop(0, INK(a)); G.addColorStop(0.45, INK(a * 0.45)); G.addColorStop(1, INK(a * 0.85)); g.fillStyle = G
      g.beginPath(); g.moveTo(bx - w / 2, y - 5); g.lineTo(nx - w / 2, y - L + 5); g.lineTo(nx + w / 2, y - L + 5); g.lineTo(bx + w / 2, y - 5); g.fill(); stroke([[nx - w * 0.6, y - L], [nx, y - L + 3], [nx + w * 0.6, y - L]], 4, 3, a)
      if (rnd() < 0.75) for (let i = 0; i < 9; i++) { const t = r(0.15, 1.25) + (x > 0.5 ? Math.PI - 1.4 : 0), l = r(80, 190), sx = nx + r(-20, 20) + (x > 0.5 ? -1 : 1) * r(0, 130), sy = y - L + r(-10, 60), ex = sx + Math.cos(t) * l, ey = sy + Math.sin(t) * l; g.fillStyle = INK(a * r(0.4, 0.95)); g.beginPath(); g.moveTo(sx, sy); g.quadraticCurveTo((sx + ex) / 2 - Math.sin(t) * 12, (sy + ey) / 2 + Math.cos(t) * 12, ex, ey); g.quadraticCurveTo((sx + ex) / 2 + Math.sin(t) * 12, (sy + ey) / 2 - Math.cos(t) * 12, sx, sy); g.fill() }
      y -= L; bx = nx }
  }
  if (o.birds) for (let i = 0; i < 7; i++) { const x = (o.birds[0] + r(-0.1, 0.1)) * W, y = (o.birds[1] + r(-0.05, 0.05)) * H, k = r(7, 15) * H / 1500; g.strokeStyle = INK(0.8); g.lineWidth = 2.2; g.lineCap = 'round'; g.beginPath(); g.moveTo(x - k, y - k * 0.5); g.quadraticCurveTo(x - k * 0.4, y - k * 0.6, x, y); g.quadraticCurveTo(x + k * 0.5, y - k * 0.8, x + k * 1.1, y - k * 0.35); g.stroke() }
  if (o.rain) for (let i = 0; i < 620; i++) { const x = r(0.06, 0.96) * W, y = r(0.05, 0.9) * H, l = r(30, 120); g.strokeStyle = INK(r(0.05, 0.24)); g.lineWidth = r(0.7, 1.7); g.beginPath(); g.moveTo(x, y); g.lineTo(x - l * 0.2, y + l); g.stroke() }
  if (o.snow) { g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 520; i++) { g.fillStyle = `rgba(0,0,0,${r(0.4, 1)})`; g.beginPath(); g.arc(r(0, W), r(0, H * 0.95), r(1.2, 5), 0, 7); g.fill() } g.globalCompositeOperation = 'source-over' }
  // 투명도를 열여섯 단계로 묶으면 파일이 절반 아래로 준다. 먹의 거친 결이 계단을 가려 준다
  const out = Object.assign(document.createElement('canvas'), { width: Math.round(W * (o.out ?? 0.75)), height: Math.round(H * (o.out ?? 0.75)) }), z = out.getContext('2d')
  z.imageSmoothingQuality = 'high'; z.drawImage(c, 0, 0, out.width, out.height)
  const last = z.getImageData(0, 0, out.width, out.height), px = last.data
  for (let i = 3; i < px.length; i += 4) px[i] = px[i] < 6 ? 0 : Math.min(255, Math.round((px[i] + (rnd() - 0.5) * 7) / 17) * 17)
  z.putImageData(last, 0, 0)
  return out.toDataURL('image/webp', 0.76)
}

;(async () => {
  const out = process.argv[2], only = process.argv.slice(3)
  fs.mkdirSync(out, { recursive: true })
  const b = await chromium.launch(), p = await b.newPage()
  for (const [name, o] of Object.entries(SCENES)) {
    if (only.length && !only.includes(name)) continue
    const url = await p.evaluate(`(${paint})(${JSON.stringify(name)}, ${JSON.stringify(o)})`)
    const buf = Buffer.from(url.split(',')[1], 'base64')
    fs.writeFileSync(path.join(out, name + '.webp'), buf)
    console.log(name, Math.round(buf.length / 1024) + 'KB')
  }
  await b.close()
})()
