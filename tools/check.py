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
assert weekly.this_week([book('2026w53', '2026-12-29')], day(2027, 1, 2)) == '2027w01', '같은 53주여도 새 편'
assert weekly.this_week([book('2027w01', '2027-01-02')], day(2027, 1, 2)) == '2027w01', '같은 날 다시 돌면 그 편'
assert weekly.this_week([book('2027w01', '2027-01-02')], day(2027, 1, 9)) == '2027w02'
g = draw.graph('p', 1, 'a')
assert all(v[0] in g for n in g.values() for v in n['inputs'].values() if isinstance(v, list)), '노드 연결'
print('파이프라인 점검 통과')
