// 정적 파일 창고는 "여기부터 여기까지만" 달라는 요청(Range)을 모른다. 그러면 아이폰은 소리를 안 틀고, 다른 브라우저는 앞질러 듣지 못한다.
export default {
  async fetch(req, env) {
    const want = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '')
    const r = await env.FILES.fetch(new Request(req.url, { method: req.method }))
    const headers = new Headers(r.headers)
    if (r.status !== 200) return new Response(null, { status: r.status })
    headers.set('accept-ranges', 'bytes')
    if (!want || !(want[1] || want[2]) || req.method !== 'GET') return new Response(r.body, { headers })
    const all = await r.arrayBuffer(), size = all.byteLength
    const from = want[1] ? Number(want[1]) : Math.max(0, size - Number(want[2]))
    const to = want[1] && want[2] ? Math.min(Number(want[2]), size - 1) : size - 1
    if (from > to) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
    headers.set('content-range', `bytes ${from}-${to}/${size}`)
    return new Response(all.slice(from, to + 1), { status: 206, headers })
  },
}
