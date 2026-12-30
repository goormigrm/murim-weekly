#!/usr/bin/env python3
"""파이프라인의 순수 함수 점검 (Claude, 그림 없이 몇 초): python3 tools/check.py"""
import sys
sys.dont_write_bytecode = True
import draw, weekly

chs = ['가나 가나 다라', '마바']
edits = [{'ch': 1, 'old': '가나', 'new': 'x'}, {'ch': 1, 'old': '다라', 'new': '사'}, {'ch': 9, 'old': '마', 'new': 'x'}]
assert weekly.apply_edits(chs, edits) == 1 and chs[0] == '가나 가나 사', '두 군데 맞는 고침은 넣지 않는다'
assert weekly.clean('# 1장 제목\n첫 문단\n---\n**둘째** 문단\n\n셋째') == '첫 문단\n\n* * *\n\n둘째 문단\n\n셋째'
bad = ' '.join(weekly.faults(['가' * 3600] * 9 + ['독고구검 test']))
assert '독고구검' in bad and 'test' in bad and '10장' in bad, bad
assert weekly.faults(['가' * 4000] * 10) == []
assert weekly.sequel_due({'api': '', 'books': []}) is None
day, book = weekly.datetime.date, lambda id, d: {'id': id, 'date': d}
assert weekly.this_week([], day(2026, 12, 29)) == '2026w53'
assert weekly.this_week([book('2026w53', '2026-12-29')], day(2026, 12, 30)) == '2026w54', '이벤트 기간은 날마다 새 편'
assert weekly.this_week([book('2026w57', '2027-01-02')], day(2027, 1, 2)) == '2026w57', '같은 날 다시 돌면 그 편'
assert weekly.this_week([book('2026w57', '2027-01-02')], day(2027, 1, 9)) == '2027w01', '이벤트 뒤에는 토요일마다'
assert weekly.this_week([book('2027w01', '2027-01-09')], day(2027, 1, 16)) == '2027w02'
real, asked = weekly.ask, []
def fake(prompt, system, schema=None, tools=''):
    if schema is weekly.HARD:
        asked.append('')
        if len(asked) == 1:
            return {'spots': []}
        return {'spots': [{'quote': '그는 셌다.', 'why': '', 'took': '', 'level': 3}, {'quote': '눈이 왔다.', 'why': '', 'took': '', 'level': 1}]}
    asked.append(prompt)
    return {'edits': [{'ch': 1, 'old': '그는 셌다.', 'new': '그는 소리가 날 때까지 셌다.'}, {'ch': 1, 'old': '눈이 왔다.', 'new': '눈이\n왔다.'}, {'ch': 2, 'old': '끝.', 'new': '끝!'}]}
weekly.ask = fake
out = weekly.plain(['그는 셌다. 눈이 왔다. 끝.'], {'chapters': [{'title': '가'}]}, '')
weekly.ask = lambda *a, **k: {'edits': [{'ch': 1, 'old': '소림의 도사', 'new': '소림의 승려', 'why': '소림은 불가'}, {'ch': 1, 'old': '밤이었다.', 'new': '밤\n이었다.', 'why': ''}]}
assert weekly.canon(['소림의 도사가 왔다. 밤이었다.'], {'chapters': [{'title': '가'}]}, '') == ['소림의 승려가 왔다. 밤이었다.']
assert weekly.agree(['소림의 도사가 왔다. 밤이었다.'], {'chapters': [{'title': '가'}]}, '') == ['소림의 승려가 왔다. 밤이었다.']
weekly.ask = real
assert out == ['그는 소리가 날 때까지 셌다. 눈이 왔다. 끝.'], '문단을 늘리는 고침, 다른 장의 고침은 넣지 않는다'
assert '"눈이 왔다."' not in asked[-1], '조금 걸린 문장은 고치지 않는다'
g = draw.graph('p', 1, 'a')
assert all(v[0] in g for n in g.values() for v in n['inputs'].values() if isinstance(v, list)), '노드 연결'
print('파이프라인 점검 통과')
