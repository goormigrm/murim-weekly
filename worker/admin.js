// 관리자 화면. 숫자만 받아 HTML 글을 만든다(스크립트 없음)
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const num = (n) => Math.round(n ?? 0).toLocaleString('ko-KR')
const time = (s) => (s = Math.round((s ?? 0) / 60), s < 60 ? `${s}분` : `${Math.floor(s / 60)}시간 ${s % 60}분`)
const bar = (n, max, tip) => `<i class="bar" style="width:${max ? (n / max) * 100 : 0}%" title="${esc(tip)}"></i>`

/** keeper: 비밀번호로 들어온 사람. 지우기 단추가 보인다 */
export function page({ today, week, all, books, bells, days, reviews }, titles, keeper) {
  const name = (id) => esc(titles[id] ?? id)
  const tile = (label, s) => `<section class="tile"><h2>${label}</h2><p><b>${num(s.people)}</b>명</p><dl><dt>읽은 쪽</dt><dd>${num(s.turned)}쪽</dd><dt>읽은 시간</dt><dd>${time(s.secs)}</dd></dl></section>`
  const top = Math.max(...days.map((d) => d.people), 1)
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>주간강호 관리자</title><style>
:root { color-scheme: light; --ink: #1d1513; --soft: #6b5c52; --line: #dccdb2; --red: #b1261c }
* { box-sizing: border-box } body { margin: 0 auto; max-width: 1040px; padding: 26px 20px 60px; background: #f4ecdb; color: var(--ink); font: 16px/1.6 Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif; word-break: keep-all }
h1 { font-size: 1.5rem; margin: 0 0 18px } h2 { font-size: 1.15rem; margin: 40px 0 10px }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px }
.tile, .book { background: #fbf6ea; border: 1px solid var(--line); border-radius: 6px; padding: 16px 18px }
.tile h2 { margin: 0; font-size: .92rem; font-weight: 500; color: var(--soft) } .tile p { margin: 2px 0 8px } .tile b { font-size: 2.5rem; line-height: 1.15; margin-right: 3px }
dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 2px 14px; font-size: .92rem } dt { color: var(--soft) } dd { margin: 0; font-variant-numeric: tabular-nums }
.book { margin-bottom: 14px; display: grid; gap: 14px 40px } .book h3 { margin: 0 0 8px; font-size: 1.1rem } @media (min-width: 760px) { .book { grid-template-columns: 1fr 1fr } }
table { border-collapse: collapse; width: 100%; font-size: .92rem; font-variant-numeric: tabular-nums } caption { text-align: left; color: var(--soft); font-size: .88rem; padding-bottom: 4px }
th, td { text-align: left; font-weight: 400; padding: 5px 12px 5px 0; white-space: nowrap } thead th { color: var(--soft); border-bottom: 1px solid var(--line) } td:last-child { padding-right: 0 }
.w { width: 60% } .bar { display: block; height: 12px; background: var(--red); border-radius: 0 4px 4px 0 }
ul { list-style: none; margin: 0; padding: 0 } li { display: flex; gap: 14px; align-items: start; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid var(--line) } li p { margin: 2px 0 0; white-space: pre-line; overflow-wrap: anywhere } small { color: var(--soft) }
a { color: var(--red) } button { font: inherit; font-size: .9rem; min-height: 40px; padding: 0 14px; border: 1px solid var(--red); border-radius: 4px; background: none; color: var(--red); cursor: pointer }
</style><h1>주간강호 관리자</h1>
<div class="tiles">${tile('오늘 온 사람', today)}${tile('최근 7일에 온 사람', week)}${tile('지금까지 온 사람', all)}</div>
<p>새 편 알림을 켠 브라우저 <b>${num(bells)}</b>개</p>
<h2>책마다 얼마나 읽었나</h2>
${books.map((b) => { const most = Math.max(...b.reached, 1); return `<section class="book"><div><h3>${name(b.book)}</h3><dl>
<dt>책을 편 사람</dt><dd>${num(b.opened)}명</dd><dt>끝까지 읽은 사람</dt><dd>${num(b.done)}명</dd><dt>평균 진행</dt><dd>${num(b.pct)}%</dd>
<dt>한 사람이 읽은 쪽</dt><dd>평균 ${num(b.turned)}쪽</dd><dt>한 사람이 읽은 시간</dt><dd>평균 ${time(b.secs)}</dd>
<dt>별점</dt><dd>${b.n ? `${b.avg.toFixed(1)} (${num(b.n)}명)` : '아직 없음'}</dd><dt>후속작을 바란 사람</dt><dd>${num(b.votes)}명</dd></dl></div>
<table><caption>어디까지 읽었나 (사람 수)</caption>${b.reached.map((n, i) => { const at = i === 10 ? '끝까지' : `${i * 10}~${i * 10 + 9}%`; return `<tr><th scope="row">${at}</th><td class="w">${bar(n, most, `${at}: ${n}명`)}</td><td>${num(n)}</td></tr>` }).join('')}</table></section>` }).join('') || '<p>아직 책을 편 사람이 없습니다.</p>'}
<h2>날짜별 (최근 30일)</h2>
<table><thead><tr><th>날짜</th><th class="w">온 사람</th><th></th><th>읽은 쪽</th><th>읽은 시간</th></tr></thead>${days.map((d) => `<tr><td>${d.day}</td><td class="w">${bar(d.people, top, `${d.day}: ${d.people}명`)}</td><td>${num(d.people)}</td><td>${num(d.turned)}</td><td>${time(d.secs)}</td></tr>`).join('')}</table>
<h2>평 (${num(reviews.length)})</h2>${keeper ? '' : '<p><small><a href="/admin">평 지우기</a> (비밀번호가 있어야 합니다)</small></p>'}
<ul>${reviews.map((r) => `<li><div><b>${'★'.repeat(r.stars)}</b> ${esc(r.nick || '이름 없음')} <small>${name(r.book)}, ${r.day}</small><p>${esc(r.text)}</p></div>${keeper ? `<form method="post" action="/remove"><input type="hidden" name="id" value="${r.id}"><button>지우기</button></form>` : ''}</li>`).join('') || '<li>아직 없습니다.</li>'}</ul>
<h2>숫자 읽는 법</h2><p><small>사람은 브라우저로 셉니다. 한 사람이 폰과 PC로 읽으면 둘입니다.<br>한 쪽의 글자 수는 화면 크기에 따라 다릅니다. 폰은 쪽이 많고 PC는 적으니, 얼마나 읽었는지는 진행(%)으로 보는 편이 정확합니다.<br>읽은 쪽은 멈춰서 본 쪽입니다. 훑고 지나간 쪽은 빼고, 같은 쪽을 다시 봐도 한 번만 셉니다.<br>3분 넘게 쪽을 넘기지 않으면 자리를 비운 것으로 보고 시간을 세지 않습니다.</small></p></html>`
}
