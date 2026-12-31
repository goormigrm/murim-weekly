#!/usr/bin/env python3
"""한 주에 한 편: 기획 → 집필 → 비평 → 다시 쓰기 → 교정 → 막힌 문장 풀기 → 앞뒤 대조 → 그림 → 소리 → 발행 → 새 편 알림.

  weekly.py [작품번호]            끝까지 (번호를 안 주면 이번 주, 예: 2027w01)
  weekly.py [작품번호] --text     글까지만 만들어 build/ 에 둠 (--push 와 같이 쓰면 그림 없이 바로 냄)
  weekly.py [작품번호] --ready    글, 그림, 소리까지 만들어 build/ 에 두고 사이트에는 안 놓음 (미리 써 두기)
  weekly.py [작품번호] --push     발행까지 하고 GitHub 에 올림 (타이머가 쓰는 것. 미리 써 둔 편이면 올리기만 한다)

단계마다 build/<번호>/ 에 저장하고, 다시 돌리면 끝난 단계는 건너뛴다. 어떤 단계를 다시 하려면 그 파일을 지운다.
글을 쓰는 Claude 는 도구를 모두 끄고 부른다(글만 돌려받음). 표준 라이브러리만 쓴다.
"""
import concurrent.futures, datetime, fcntl, json, os, random, re, shutil, subprocess, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'docs/books'
BRIEFS = ROOT / 'briefs'  # <작품번호>.md 가 있으면 그 편은 그 주문대로 쓴다. '> ' 줄은 책에 붙는 알림
CLAUDE = os.path.expanduser('~/.local/bin/claude')
MODEL = 'opus'  # 별칭이라 늘 최신 Opus
CHAPTERS = 10
CH_MIN, CH_MAX = 3400, 4900  # 공백 포함 글자
TOTAL_MIN, TOTAL_MAX = 36000, 47000  # 분당 600자로 60~78분
BANNED = '구음진경 구양신공 항룡십팔장 타구봉법 칠상권 두전성이 독고구검 벽사검법 규화보전 동방불패 홍칠공 일월신교 천마신교 소이비도 초류향 매화검존 화산귀환'.split()

ROLE = '''너는 한국어 무협 판타지 소설을 쓰는 작가다. 신무협의 문장과 추리소설의 얼개를 함께 익혔고, 독자가 내준 한 시간을 귀하게 여긴다.
아래는 네가 늘 곁에 두는 자료집이다. 시대와 세력과 무공의 사실, 피할 것, 집필 원칙이 들어 있다. 자료를 자랑하지 말고 이야기 밑에 깔아라.
'''


def log(*a):
    print(datetime.datetime.now().strftime('%H:%M:%S'), *a, flush=True)


def ask(prompt, system, schema=None, tools=''):
    """Claude 를 한 번 부른다. 앞 대화는 기억하지 못하므로 필요한 것은 모두 prompt 에 넣는다."""
    cmd = [CLAUDE, '-p', '--model', MODEL, '--effort', 'high', '--tools', tools, '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence',
           '--system-prompt', system, '--output-format', 'json']
    if schema:
        cmd += ['--json-schema', json.dumps(schema, ensure_ascii=False)]
    env = {k: v for k, v in os.environ.items() if not k.startswith('ANTHROPIC_')}  # 구독으로만 돈다
    for left in (2, 1, 0):  # 기획 한 번에 12분도 걸린다. 40분이 넘으면 끊고 다시 부른다
        try:
            r = subprocess.run(cmd, input=prompt, capture_output=True, text=True, timeout=2400, env=env, cwd=BUILD)
            d = json.loads(r.stdout)
            d = d[-1] if isinstance(d, list) else d
            if not d.get('is_error') and (not schema or 'structured_output' in d):
                break
            why = str(d.get('result'))[:800]
        except subprocess.TimeoutExpired:
            why = '40분 동안 답이 없음'
        except ValueError:
            why = f'응답을 읽을 수 없음 (코드 {r.returncode}): {(r.stdout + r.stderr)[-800:]}'
        log('Claude 실패:', why)
        if not left:
            sys.exit(1)
    with open(BUILD / 'usage.jsonl', 'a') as f:
        f.write(json.dumps({'cost': d.get('total_cost_usd'), 'usage': d.get('usage')}) + '\n')
    return d['structured_output'] if schema else d['result'].strip()


def step(name, fn):
    """결과를 build 에 남기고, 이미 있으면 그것을 쓴다."""
    p = BUILD / name
    if not p.exists():
        log('시작', name)
        v = fn()
        tmp = p.with_suffix('.tmp')
        tmp.write_text(v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, indent=1))
        tmp.rename(p)
        log('끝', name)
    s = p.read_text()
    return s if name.endswith('.txt') else json.loads(s)


def obj(**props):
    return {'type': 'object', 'properties': props, 'required': list(props), 'additionalProperties': False}


def arr(items, **kw):
    return {'type': 'array', 'items': items, **kw}


S, I = {'type': 'string'}, {'type': 'integer'}

CONCEPT = obj(title=S, one_line=S, hook=S, premise=S, hero=S, secret=S, twist=S, martial_answer=S, fantasy_rule=S, theme=S, why_new=S)
CONCEPTS = obj(concepts=arr(CONCEPT, minItems=3))
CHOICE = obj(pick=I, reason=S, demands=arr(S))
PLAN = obj(
    title=S, logline=S, blurb=S, tags=arr(S), accent=S, theme=S, fantasy_rule=S, narration=S, art_style_en=S,
    characters=arr(obj(name=S, role=S, want=S, need=S, shame=S, skill=S, voice=S, look_ko=S, look_en=S)),
    places=arr(obj(name=S, detail=S)),
    clues=arr(obj(what=S, planted=arr(I), paid=I, meaning_before=S, meaning_after=S)),
    chapters=arr(obj(n=I, title=S, purpose=S, beats=arr(S), ending=S), minItems=CHAPTERS, maxItems=CHAPTERS),
    peril=arr(S, minItems=CHAPTERS, maxItems=CHAPTERS), next_door=S, ending=S)
HOLES = obj(holes=arr(obj(ch=I, severity=I, issue=S, fix=S)), strongest=S, weakest=S)
REVIEW = obj(
    scores=obj(hook=I, murim=I, clear=I, peril=I, logic=I, people=I, fights=I, prose=I, ending=I, next=I, worth_an_hour=I),
    guessed_twist_in_chapter=I, best_moment=S,
    problems=arr(obj(ch=I, severity=I, quote=S, issue=S, fix=S)),
    rewrite=arr(obj(ch=I, instruction=S)))
EDITS = obj(edits=arr(obj(ch=I, old=S, new=S)))
CANON = obj(edits=arr(obj(ch=I, old=S, new=S, why=S)))
AGREE = obj(facts=arr(S), edits=arr(obj(ch=I, old=S, new=S, why=S)))
HARD = obj(spots=arr(obj(quote=S, why=S, took=S, level=I)))
SO_FAR = obj(parts=arr(S, minItems=CHAPTERS - 1, maxItems=CHAPTERS - 1))
ART = obj(cover_en=S, ink_en=S, chapters=arr(obj(n=I, scene_en=S, alt_ko=S), minItems=CHAPTERS, maxItems=CHAPTERS), cover_alt_ko=S, with_sheet=arr(S))


def shelf():
    f = BOOKS / 'index.json'
    return json.loads(f.read_text()) if f.exists() else {'sequelAt': 10, 'api': '', 'books': []}


def brief_of(book):
    f = BRIEFS / f'{book}.md'
    return f.read_text() if f.exists() else ''


def full(chs, plan):
    return '\n\n'.join(f'[{i + 1}장 {plan["chapters"][i]["title"]}]\n{t}' for i, t in enumerate(chs))


def sequel_due(idx):
    """후속작을 바라는 사람이 정한 수를 넘은 책 가운데 가장 많은 것 (이미 후속작이 있으면 뺀다)"""
    if not idx['api']:
        return None
    req = urllib.request.Request(idx['api'] + '/stats', headers={'User-Agent': 'murim-weekly'})
    stats = json.load(urllib.request.urlopen(req, timeout=20))
    due = [(stats.get(b['id'], {}).get('votes', 0), b['id']) for b in idx['books'] if not b.get('sequel')]
    votes, book = max(due, default=(0, None))
    return book if votes >= idx['sequelAt'] else None


def clean(t):
    """집필 응답에서 군더더기(제목 줄, 마크다운)를 떼고 문단 사이를 빈 줄 하나로"""
    t = re.sub(r'^\s*(#+ .*|\[?\d+장.*)\n', '', t.strip())
    t = re.sub(r'\*\*(.+?)\*\*', r'\1', t)
    t = re.sub(r'^\s*(\* ?\* ?\*|-{3,}|◇+|※+)\s*$', '* * *', t, flags=re.M)
    return '\n\n'.join(p.strip() for p in re.split(r'\n\s*\n|\n', t) if p.strip())


def apply_edits(chs, edits):
    """딱 한 군데에만 맞는 고침만 넣는다. 넣은 수를 돌려준다."""
    n = 0
    for e in edits:
        i = e['ch'] - 1
        if 0 <= i < len(chs) and e['old'] and e['old'] != e['new'] and chs[i].count(e['old']) == 1:
            chs[i] = chs[i].replace(e['old'], e['new'])
            n += 1
    return n


def faults(chs):
    """내보내면 안 되는 것. 빈 목록이면 통과."""
    bad = []
    text = '\n'.join(chs)
    if not TOTAL_MIN <= len(text) <= TOTAL_MAX:
        bad.append(f'전체 {len(text)}자 (기준 {TOTAL_MIN}~{TOTAL_MAX})')
    bad += [f'{i + 1}장 {len(t)}자' for i, t in enumerate(chs) if len(t) < CH_MIN - 400]
    bad += [f'남의 작품 고유명: {w}' for w in BANNED if w in text]
    bad += [f'영문/기호: {m!r}' for m in sorted(set(re.findall(r'[A-Za-z]{2,}|#|`|\*\*|�', text)))]
    return bad


# ---------------------------------------------------------------- 글

def write_text(book, idx):
    brief = '\n\n' + '\n'.join(l for l in brief_of(book).splitlines() if not l.startswith('> '))
    lore = ROLE + '\n\n'.join(p.read_text() for p in sorted((ROOT / 'lore').glob('*.md'))) + brief
    style = '\n\n'.join((ROOT / f'lore/{f}.md').read_text() for f in ('06_집필_원칙', '07_문체', '08_긴장과_다음_편'))
    editor = '너는 무협 단행본을 이십 년 만든 편집장이다. 닳은 이야기를 한눈에 알아보고, 칭찬에 인색하며, 고칠 곳을 정확히 짚는다.'
    done = '\n'.join(f'- {b["title"]}: {b["logline"]}' for b in idx['books']) or '- 아직 없음'
    prev_id = step('00_mode.json', lambda: {'sequel_of': sequel_due(idx)})['sequel_of']
    prev = ''
    if prev_id:
        b = json.loads((BOOKS / prev_id / 'book.json').read_text())
        prev = f'\n\n이번 작품은 독자들이 바란 후속작이다. 앞 작품 "{b["title"]}" 전문:\n' + '\n\n'.join(c['title'] + '\n' + '\n\n'.join(c['text']) for c in b['chapters'])
        prev += '\n\n후속작은 앞 작품을 안 읽어도 따라올 수 있어야 하고, 앞 작품의 결말을 헛되게 만들지 않으며, 같은 재미를 되풀이하지 않고 물음을 한 겹 더 깊게 한다.\n'

    def concepts():
        seeds = re.findall(r'^\d+\. (.+)$', (ROOT / 'lore/05_소재_창고.md').read_text(), re.M)
        start = '자료집 맨 끝에 붙은 "이번 편의 주문"을 여덟 개 모두 따른다. 같은 주인공이라도 여덟 개는 서로 다른 이야기여야 한다.' if brief.strip() else f'''이번 주에 떠올려 볼 씨앗: {' / '.join(random.sample(seeds, 5))}
씨앗은 그대로 쓰지 말고 섞거나 뒤집어라. 여덟 개 가운데 적어도 넷은 씨앗과 상관없는 새 발상이어야 한다.'''
        return ask(f'''이번 주에 낼 무협 판타지 한 편의 기획을 여덟 개 내라. 서로 소재, 사건, 반전의 틀, 온도(서늘함, 익살, 애틋함, 숨 가쁨)가 모두 달라야 한다.
{start}
one_line 은 "누가, 무슨 힘 하나로, 누구를 지키려고, 누구와 싸우는가"를 한 줄로(자료집 9번). 이 줄에 규칙이나 물건 설명이 끼어야 하면 그 기획은 버린다. 여덟 개 모두 영물, 비경, 무공처럼 무협 판타지다운 것이 한가운데 있어야 하고, 음식, 노름, 재판, 장사 같은 소품이 줄거리를 떠맡으면 안 된다. 이름난 문파와 세가는 자료집 10번 "정설" 그대로 두고, 새로움은 소재와 인물에서 찾는다. hook 은 서점에서 책을 집게 만드는 한 문장. twist 는 이미 본 것의 뜻이 바뀌는 반전. martial_answer 는 마지막 대결의 이치가 주제와 어떻게 같은 것인지. why_new 는 비슷한 기존 무협과 무엇이 다른지.
이미 낸 작품(겹치면 안 됨):
{done}{prev}''', lore, CONCEPTS)

    cs = step('10_concepts.json', concepts)['concepts']
    listing = '\n\n'.join(f'[{i}]\n' + '\n'.join(f'{k}: {v}' for k, v in c.items()) for i, c in enumerate(cs))
    choice = step('11_choice.json', lambda: ask(f'''기획 {len(cs)}개 가운데 이번 주에 낼 단 하나를 골라라. 독자가 한 시간 동안 놓지 못할 것, 다음 날 남에게 이야기해 줄 것이 기준이다.
"어디서 본 듯하다"면 떨어뜨려라. 무협을 좋아하는 사람의 기대를 채우면서 배신하는 것을 골라라. 한 시간 분량에 담기지 않을 만큼 큰 이야기도 떨어뜨려라. one_line 만 읽고 무협을 처음 보는 사람도 알아듣지 못하면, 큰 싸움이 네 번 그려지지 않으면, 물건 하나나 말장난 하나에 기댄 이야기면 떨어뜨려라.
{brief}
pick 은 번호, demands 는 이 기획이 걸작이 되려면 반드시 풀어야 할 것 다섯 개 이상(논리의 구멍, 뻔한 부분, 약한 인물).
{listing}''', editor, CHOICE))
    concept = cs[choice['pick']]

    good = ROOT / 'build/본보기.json'  # 사람이 손본 설계 하나. 있으면 짜임의 수준을 맞추는 본보기로 보여 준다
    model = f'''

아래는 잘된 설계의 본보기다. 규칙이 몇 개인지, beats 가 얼마나 구체적인 행동과 대사인지, 웃음과 위험이 어떻게 갈마드는지, 앞에서 심은 말이 끝에서 어떻게 뒤집히는지를 본받아라. 소재, 인물, 장면, 대사, 결말의 꼴은 하나도 닮으면 안 된다.
{good.read_text()}''' if good.exists() else ''
    draft = step('20_plan_draft.json', lambda: ask(f'''이 기획을 {CHAPTERS}장짜리 완결 소설로 설계하라.
{json.dumps(concept, ensure_ascii=False)}
편집장이 풀라고 한 것:
{chr(10).join('- ' + d for d in choice['demands'])}{prev}

지킬 것
- 인물은 다섯에서 일곱, 첫째가 주인공. voice 에는 그 사람만의 말버릇, 낱말, 하지 않는 말을 적는다.
- clues 는 셋에서 다섯. 큰 비밀은 하나이고 단서는 모두 그 하나를 가리킨다. meaning_before 는 처음 볼 때의 뜻, meaning_after 는 나중에 바뀐 뜻.
- chapters 의 beats 는 장마다 넷에서 여섯. 누가 무엇을 하고 무엇이 달라지는지. 장 제목은 답을 흘리지 않는 구체적인 사물이나 말.
- blurb 는 첫 화면에 표지와 나란히 놓이는 글(짧은 문장 네 개, 폰에서 한 문장이 한 줄에 들어가게 문장마다 스물다섯 자 안팎, 누가 무엇을 잃게 생겼는지로 시작해 물음으로 끝남, 반전을 흘리지 않음). logline 은 한 문장(60자 안팎, 반전을 흘리지 않음). tags 는 세 개.
- accent 는 이 작품의 색(#rrggbb, 흰 글자를 올려도 읽히는 어두운 색).
- art_style_en 은 이 작품만의 색을 영어 한 문장으로(주된 색 두셋과 빛의 느낌만). 모든 그림에 붙으니 장소, 날씨, 때는 적지 않는다(사막이라고 적으면 눈 덮인 산 그림에도 모래가 섞인다). 먹선에 채색을 올린 무협 단행본 표지라는 바탕 화풍은 정해져 있으니 쓰지 않는다. look_en 은 인물의 나이, 얼굴과 눈빛, 머리, 옷 모양과 색, 지닌 물건을 영어 한 문장으로(모든 그림에 똑같이 넣을 문구). 늠름하고 멋있게, 한눈에 기억되게 적는다. 옷은 명나라 옷 이름과 생김새로(cross-collared Ming-dynasty robe, wide cloth sash, cloth leg wraps 처럼) 적어 현대 옷이 되지 않게 하고, 검은 one slender straight double-edged Chinese jian with a small crossguard, plain scabbard at the waist 처럼 한 자루만 적는다.
- narration 은 시점, 시제, 문장의 온도.
- peril 은 장마다 한 줄씩 열 줄: 그 장이 끝났을 때 무엇을 잃었고 위험이 어디까지 커졌는지. 앞 장과 같은 크기면 안 된다. chapters 의 ending 은 그 장의 마지막 세 줄에서 벌어지는 일(자료집 8번 "장 끝").
- next_door 는 마지막 장면에서 열리는 더 큰 물음, 그것을 앞에서 심은 장 둘 이상, 마지막 한 줄.{model}''', lore, PLAN))
    def harden():
        """제 설계의 흠은 제 눈에 안 보인다. 자료집을 모르는 편집장이 두 번 흠을 잡고 그때마다 고친다"""
        p = draft
        for r in (1, 2):
            found = step(f'20_holes{r}.json', lambda: ask(f'''아래는 한 시간짜리 무협 판타지의 설계다. 자랑은 단순하고 크다는 것이어야 한다. 새 설정을 보태자고 하지 마라.
이대로 썼을 때 독자가 "말이 안 된다"고 할 구멍(누가 왜 그렇게 하는지, 더 쉬운 길을 왜 안 가는지, 시간과 거리, 나이와 햇수, 부상, 누가 무엇을 언제 알았는지, 규칙과 어긋나는 곳, 결말 직전에 새로 나오는 규칙), 무협을 오래 읽은 독자가 아는 문파와 세가의 설정(자리, 갈래, 무공, 호칭)이나 지리와 다른 곳, 반전이 미리 들통나는 곳, 지루하거나 뻔한 곳, 웃음과 감동이 안 살 곳, 적이 약하거나 멍청한 곳, 서로 닮은 싸움, 마지막 줄을 읽고도 다음이 궁금하지 않은 까닭을 중요한 순서로 열두 개까지 짚어라. severity 는 1~5. fix 는 있는 것을 빼거나 바꾸는 한 줄로.
{json.dumps(p, ensure_ascii=False)}''', editor, HOLES))
            log(f'설계 흠 {r}회', [h['severity'] for h in found['holes']], found['weakest'][:80])
            p = step(f'20_plan{r}.json', lambda: ask(f'''아래 설계를 편집장이 읽고 흠을 짚었다. 흠마다 고쳐라. 고칠 때는 새 설정을 보태지 말고 있는 것을 빼거나 합치거나 바꾼다. 한 곳을 고치면 그것에 기댄 다른 장, 단서, 규칙, peril 도 함께 맞춘다. 편집장이 "가장 센 곳"이라 한 것은 지킨다. 한 번 읽어서 따라올 수 없게 얽힌 곳은 줄인다(자료집 8번 "얽히되 길을 잃지 않게").
고친 설계 전체를 같은 형식으로 낸다.
흠: {json.dumps(found, ensure_ascii=False)}

설계: {json.dumps(p, ensure_ascii=False)}''', lore, PLAN))
        return p

    plan = step('21_plan.json', harden)

    def write(i):
        done = [(BUILD / f'30_ch{k + 1:02}.txt').read_text() for k in range(i)]
        order = f'''설계:
{json.dumps(plan, ensure_ascii=False)}{prev}

{'지금까지 쓴 글:' + chr(10) + full(done, plan) if done else '이제 첫 장이다.'}

이어서 {i + 1}장 "{plan['chapters'][i]['title']}"을 써라. 이 장만 쓴다. 공백 포함 3,800~4,400자.
본문만 낸다. 장 제목, 머리말, 설명, 마크다운을 붙이지 않는다. 문단은 빈 줄로 나누고, 장면이 바뀌면 "* * *" 한 줄을 둔다. 줄표(—)는 쓰지 않는다.
설계의 beats 는 뼈대일 뿐이다. 쓰다가 더 살아 있는 길이 보이면 단서와 결말을 지키는 안에서 그리로 가라. 요약하지 말고 장면으로 써라.
문체는 자료집 7번을 따른다. 우리말 어순이 자연스러운지, 대사의 어미가 신분과 사이에 맞는지 소리 내어 읽듯 확인하며 써라.'''
        t = clean(ask(order, lore))
        if len(t) < CH_MIN:
            t = clean(ask(f'{order}\n\n앞서 쓴 이 장의 원고가 {len(t)}자로 짧다. 가장 중요한 장면을 더 살려 4,000자 안팎으로 이 장 전체를 다시 내라. 군더더기로 늘리지 마라.\n{t}', lore))
        log(f'{i + 1}장 {len(t)}자')
        return t

    chs = [step(f'30_ch{i + 1:02}.txt', lambda i=i: write(i)) for i in range(CHAPTERS)]

    best = 0
    for r in (1, 2, 3):
        rv = step(f'4{r}_review.json', lambda: ask(f'''아래 무협 소설을 처음부터 끝까지 읽어라. 너는 무협을 수백 권 읽은 까다로운 독자이자 편집장이다. 설계도는 보지 못했다.
점수는 1~10. 7은 "읽을 만하다", 9는 "남에게 권한다". 후하게 주지 마라. murim 은 무협 판타지를 읽으러 온 사람이 바라던 것(영물, 무공, 강호, 의리, 큰 싸움)이 한가운데 있는지다. 음식이나 물건 하나, 같은 농담이 이야기를 차지하면 5 아래다. clear 는 되짚지 않고 한 번 읽어서 누가 무엇을 왜 하는지 다 따라올 수 있는지, peril 은 위험과 시련이 장마다 커져 손에 땀이 나는지, next 는 다 읽고 다음 편을 당장 보고 싶은지다.
problems: 같은 소재나 농담이 되풀이돼 물리는 곳, 길을 잃은 곳(누구인지, 왜인지, 규칙이 무엇인지 되짚어야 했던 곳), 앞뒤가 안 맞는 곳(시간, 거리, 부상, 물건의 위치, 누가 무엇을 아는지), 널리 알려진 문파와 세가의 설정(자리, 갈래, 무공, 호칭)이나 명나라 살림, 지리와 다른 곳, 지루한 곳, 억지, 설명이 넘치는 곳, 모두 같은 목소리로 말하는 곳, 어순이 어색하거나 번역투인 문장, 무협지의 말맛이 나지 않는 대사, 기계가 쓴 티가 나는 문장 버릇. severity 3은 독자가 책을 덮을 흠, 2는 거슬림, 1은 다듬기. quote 는 본문 그대로.
rewrite: 통째로 다시 써야 할 장만 적고, 무엇을 살리고 무엇을 바꿀지 구체적으로 지시하라. hook, murim, clear, peril, fights, ending, next 가운데 8 아래인 것이 있으면 그 점수를 끌어내린 장을 반드시 적어라. 모두 8 이상이면 비워도 된다.

{full(chs, plan)}''', editor + '\n\n' + style, REVIEW))
        log(f'비평 {r}회', rv['scores'], '다시 쓸 장', [x['ch'] for x in rv['rewrite']])
        if sum(rv['scores'].values()) > best:  # 고칠수록 나빠지기도 한다. 점수가 가장 높았던 원고로 낸다
            best, keep, left = sum(rv['scores'].values()), chs, rv['problems']
        if r == 3 or min(rv['scores'].values()) >= (9 if r == 1 else 8) and not rv['rewrite']:
            break
        chs = step(f'4{r}_text.json', lambda: revise(chs, rv, plan, lore, r))
    chs = keep

    def polish():
        out, n, total = revise(chs, {'rewrite': [], 'problems': left}, plan, lore, '마지막'), 0, 0  # 고른 원고에 남은 흠은 그 자리만 고친다
        for i in range(CHAPTERS):  # 한 장씩 봐야 놓치지 않는다
            e = ask(f'''교정자로서 무협 소설의 {i + 1}장을 소리 내어 읽듯 한 문장씩 살펴 고칠 곳을 찾아라.
- 어순이 어색한 문장, 꾸미는 말이 엉뚱한 곳에 붙은 문장, 주어와 서술어가 안 맞는 문장, 번역투
- 신분과 사이에 맞지 않는 대사 어미, 한 사람이 같은 상대에게 어미를 섞어 쓴 곳, 어긋난 호칭
- 맞춤법, 띄어쓰기, 조사, 가까운 곳에서 되풀이된 낱말과 문장 끝, 시대에 맞지 않는 말, 줄표, 영문
이야기는 바꾸지 않는다. ch 는 모두 {i + 1}. old 는 본문에서 그대로 옮기되 이 장에 한 번만 나오는 길이로 하고, new 는 고친 글. 고칠 것이 없으면 비운다.
인물과 말투: {json.dumps([{k: c[k] for k in ('name', 'role', 'voice')} for c in plan['characters']], ensure_ascii=False)}

{out[i]}''', editor + '\n\n' + style, EDITS)['edits']
            n, total = n + apply_edits(out, e), total + len(e)
        log(f'교정 {n}/{total}곳')
        return out

    chs = step('50_text.json', lambda: agree(step('49_plain.json', lambda: plain(step('49_canon.json', lambda: canon(step('49_polish.json', polish), plan, lore)), plan, lore)), plan, lore))
    bad = faults(chs)
    if bad:
        sys.exit('글 점검에 걸림 (build 의 50_text.json 을 고치거나 지우고 다시): ' + '; '.join(bad))
    art = step('60_art.json', lambda: ask(f'''이 소설의 표지와 장마다 한 장씩, 삽화를 그릴 지시문을 영어로 써라. 이미지 생성 모델에 그대로 넣는다.
- 장 그림은 그 장을 펼치자마자 보인다. 그 장의 분위기와 궁금증을 돋우되 뒤에 나올 일을 알려 주지 않는다.
- 한 그림에 인물은 많아야 둘. 인물이 나오면 정해 둔 겉모습 문구(look_en)를 그대로 넣는다. 표지와 장 그림 대여섯 장은 인물이 화면의 절반을 넘게 크게 나와 얼굴과 눈빛이 보이게 한다. 늠름하고 멋있게, 가만히 선 사람보다 막 움직이는 한순간. 나머지는 뒷모습, 실루엣, 풍경 속의 작은 사람. 주인공만 그리지 말고 맞수와 곁사람도 한 번씩 크게 그린다.
- 칼을 든 사람은 곧은 양날 검 한 자루를 한 손에 들고 칼집은 허리에 있다고 적는다.
- 낱말을 늘어놓지 말고 이어지는 문장으로 쓴다. 누가 무엇을 하는지 -> 어디인지 -> 눈에 띄는 사물 하나 -> 빛이 어디서 오는지 순서로 네댓 문장.
- 표지는 무협 단행본 표지처럼. 주인공 한 사람의 가장 센 자세(뒤에서 비치는 빛, 바람에 날리는 옷자락과 머리), 멀리 산이나 누각. 이 이야기에만 있는 사물 하나를 반드시 곁에 둔다.
- ink_en 은 사이트 첫 화면 오른쪽에 크게 깔리는 가로 수묵화 한 폭. 이 이야기에만 있는 풍경 하나와 큰 것 하나(짐승, 고목, 문, 배 따위)를 산수화처럼 두세 문장으로. 사람은 넣어도 한둘, 콩알만 한 먹 그림자로만. 색, 얼굴, 옷차림, 화풍은 적지 않는다. 뒤에 나올 일은 알려 주지 않는다.
- 위쪽 3분의 1은 붓글씨 제목이 놓일 자리다. 안개나 빈 하늘로 비운다. 표지는 위쪽 절반이 아무것도 없는 하늘이고 사람은 머리끝까지 아래쪽 절반에 있다고 첫 문장과 끝 문장에 두 번 적는다. 달이나 해가 제목 자리에 오지 않게 한다.
- 모델이 자주 틀리는 것: 노인은 젊게 나오니 나이를 대여섯 살 올려 적고 깊은 주름과 홀쭉한 볼을 적는다. 탈, 짐승, 괴물은 온몸을 그리면 사람 몸에 짐승 머리가 붙으니 머리나 한 부분만 화면 끝에서 크게 들어오게 한다. 허물, 뼈, 빈 갑옷은 산 것처럼 나오니 찢긴 끝과 텅 빈 속을 적는다. 붉게 물든 손은 피투성이가 되니 살갗 밑에 어리는 빛이라고 적는다. 장갑을 이로 벗는 것처럼 손과 얼굴이 겹치는 동작은 쓰지 않는다.
- 구도(가까이/멀리, 위에서/아래에서), 때, 날씨를 장마다 다르게 한다. 열 장이 서로 다른 구도여야 한다.
- 글자, 간판, 편지, 현판, 손 클로즈업, 피와 잔혹한 모습은 넣지 않는다. 세로 그림이다. 중국 명나라 풍의 옷과 건물이다. 일본풍이 되지 않게 한다.
- 모델이 요즘 물건으로 잘못 그리기 쉬운 것은 생김새를 적는다(찻잔은 손잡이 없는 작은 사발, 등잔은 기름 접시, 칼은 곧은 양날 검).
- with_sheet 에는 사람이 주인공(characters 의 첫째) 하나뿐인 그림의 이름을 모두 적는다: "cover", "01" ~ "10". 이 그림들은 주인공 인물표를 보고 그린다. 다른 사람이 함께 나오는 그림을 넣으면 둘 다 주인공 얼굴이 되니 뺀다.
- 화풍 문구는 내가 뒤에 붙이니 쓰지 않는다. alt_ko 는 앞을 못 보는 독자를 위한 한 문장 설명.
설계: {json.dumps({k: plan[k] for k in ('title', 'theme', 'characters', 'places')}, ensure_ascii=False)}

{full(chs, plan)}''', lore, ART))
    try:  # 없어도 읽을 수 있다
        step('55_so_far.json', lambda: so_far(chs, plan))
    except (Exception, SystemExit) as e:
        log('지난 이야기 없이 냄:', e)
    return plan, chs, art, prev_id


def so_far(chs, plan):
    """읽다 만 책을 며칠 만에 다시 편 사람에게 보여 줄 '지난 이야기'. n 번째는 n장까지 읽은 사람의 것"""
    rules = f'''- 두세 문장, 90자에서 140자. 지금 누가 어디서 무엇을 하려는지와 그렇게 된 까닭. 그 장 끝에서 벌어진 일이 반드시 들어간다.
- 그 장까지 드러난 것만 적는다. 뒤에 밝혀지는 것을 말하거나 내비치지 않는다. 본문이 숨겨 둔 것은 숨긴 채로 둔다.
- 본문의 이름과 호칭을 그대로 쓴다. 처음 읽어도 뜻이 바로 들어오는 짧은 문장, 지난 일로 적는다(-했다). 본문이 "나" 로 말하는 이야기면 여기서도 "나" 로 적는다. 물음, 감탄, 광고 문구로 부풀리지 않는다.'''
    text = full(chs, plan)
    first = ask(f'''아래 소설을 읽다가 며칠 만에 다시 편 독자에게 보여 줄 "지난 이야기" 를 쓴다. parts 는 {CHAPTERS - 1}개이고 n 번째는 n장까지 읽은 사람의 것이다.
{rules}

{text}''', '너는 연재 소설의 지난 이야기를 쓰는 편집자다. 본문에 있는 것만 적는다.', SO_FAR)['parts']
    return ask(f'''아래 "지난 이야기" 를 본문과 대조해, 본문과 다른 곳(누가, 어디서, 몇, 언제)과 뒤 장의 일을 앞질러 말하거나 내비친 곳을 고쳐 {CHAPTERS - 1}개를 모두 다시 내라. 맞는 것은 그대로 둔다.
{rules}

지난 이야기: {json.dumps(first, ensure_ascii=False)}

{text}''', '너는 사실 확인만 하는 꼼꼼한 교열자다. 본문을 한 장씩 짚어 가며 견준다.', SO_FAR)['parts']


def revise(chs, rv, plan, lore, r):
    """비평에서 다시 쓰라고 한 장은 통째로, 나머지 흠은 그 자리만 고친다."""
    out = list(chs)
    for x in rv['rewrite']:
        i = x['ch'] - 1
        notes = '\n'.join(f'- ({p["severity"]}) "{p["quote"]}": {p["issue"]} -> {p["fix"]}' for p in rv['problems'] if p['ch'] == x['ch'])
        t = clean(ask(f'''네가 쓴 소설에서 {x['ch']}장을 다시 쓴다. 까다로운 독자가 이렇게 말했다.
{x['instruction']}
{notes}

설계: {json.dumps(plan, ensure_ascii=False)}

지금 원고:
{full(out, plan)}

{x['ch']}장 전체를 새로 써라. 공백 포함 3,800~4,500자. 앞뒤 장과 이어지는 사실(누가 무엇을 알고 어디를 다쳤는지)을 지켜라. 본문만, 제목 없이, 줄표 없이 낸다.''', lore))
        if len(t) >= CH_MIN:
            out[i] = t
            log(f'다시 쓴 {x["ch"]}장 {len(t)}자')
    redone = {x['ch'] for x in rv['rewrite']}
    rest = [p for p in rv['problems'] if p['ch'] not in redone]
    if rest:
        e = ask(f'''아래 흠들을 원고에서 고쳐라. 문장이나 문단 단위로 바꿔 끼운다. old 는 본문 그대로(그 장에 한 번만 나오는 길이), new 는 고친 글. 한 흠을 고치려면 여러 곳을 바꿔야 할 수도 있다. 고치다가 다른 곳과 어긋나지 않게 하라.
{json.dumps(rest, ensure_ascii=False)}

{full(out, plan)}''', lore, EDITS)['edits']
        log(f'{r}회 고침 {apply_edits(out, e)}/{len(e)}곳')
    return out


def canon(chs, plan, lore):
    """무협을 오래 읽은 독자는 이름난 문파의 정보가 틀리면 책을 덮는다. 정설과 다른 곳만 짚어 그 자리를 고친다"""
    e = ask(f'''너는 무협을 삼십 년 읽었고 설정이 틀리면 그 자리에서 알아채는 독자다. 아래 소설에서 널리 알려진 것과 다른 곳을 빠짐없이 찾아 고쳐라.
- 자료집 10번 "정설"과 어긋난 문파와 세가: 자리, 불가와 도가, 무공의 갈래와 이름, 우두머리와 자리의 호칭, 옷과 머리, 혼인과 대물림. 남의 작품에서만 쓰는 고유한 이름
- 무공의 상식: 내공, 경공, 점혈, 독과 해독, 배분의 앞뒤가 틀린 곳
- 명나라 살림과 땅: 그때 없던 물건과 먹을거리, 벼슬과 돈의 쓰임, 성과 성 사이의 거리와 방향, 시각과 절기
이 작품이 일부러 비틀고 까닭을 글 안에서 밝힌 것, 지어낸 작은 문파와 물건은 그냥 둔다. 확실하지 않은 것은 짚지 않는다. 줄거리와 문체는 바꾸지 않는다.
old 는 본문 그대로, 그 장에 한 번만 나오는 길이로, 한 문단 안에서만. new 는 고친 글이고 줄바꿈을 넣지 않는다. why 는 무엇이 왜 틀렸는지 한 줄. 틀린 곳이 없으면 비운다.

{full(chs, plan)}''', lore, CANON)['edits']
    out = list(chs)
    log(f'정설과 다른 곳 고침 {apply_edits(out, [x for x in e if chr(10) not in x["old"] + x["new"]])}/{len(e)}곳', [x['why'] for x in e])
    return out


def agree(chs, plan, lore):
    """고친 글을 끝으로 한 번 더 통독한다. 장마다 따로 고치면 앞 장의 날짜, 물건, 아는 것과 어긋나도 모른다. 한 번에 다 보라고 하면 놓치므로 둘로 나눠 읽힌다"""
    looks = ("때와 수: 며칠째 어느 때인지와 남은 날, 날씨가 바뀐 날, 나이와 햇수, 사람 수, 누가 언제 들어오고 나갔는지. '오늘', '그날', '며칠 만에', '처음' 이 정말 그날이고 그만큼이고 처음인지 하나씩 센다",
             "물건과 몸과 앎: 물건마다 지금 누구 손에 어디 있는지 장면마다 따라간다(품에 안은 책을 다른 사람이 딴 데서 꺼내 펴지 않는지, 빈손이던 사람이 들고 있지 않은지). 누가 어디를 다쳤고 그 몸으로 되는 일인지, 누가 무엇을 언제 어떻게 알았는지, 이야기의 규칙대로 되는지, 앞에 나온 사실로 나올 수 있는 짐작인지")
    one = lambda look: ask(f'''아래 소설을 처음부터 끝까지 장면마다 멈춰 가며 읽고 앞뒤가 맞지 않는 곳을 찾아 고쳐라. 이번에는 이것만 본다.
{look}
facts 에는 장면 차례대로 위의 것이 바뀔 때마다 한 줄씩, 본문 글귀를 짧게 따서 적는다. 새로 적는 줄이 앞의 줄과 다르면 그것이 고칠 곳이다.
어긋나 보이는데 괜찮다고 넘기려면 그 까닭이 본문에 적혀 있어야 한다. 적혀 있지 않으면 고친다. 인물의 거짓말, 잘못 아는 것, 뒤에서 까닭이 밝혀지는 단서만 그냥 둔다.
고치는 길은 가장 짧게. 어긋난 둘 가운데 다른 장에 덜 걸리는 쪽을 바꾸고, 그것을 되받는 문장이 다른 장에 있으면 함께 고친다. 줄거리와 문체는 바꾸지 않는다.
old 는 본문 그대로, 그 장에 한 번만 나오는 길이로, 한 문단 안에서만. new 는 고친 글이고 줄바꿈을 넣지 않는다. why 는 몇 장의 무엇과 어긋나는지 한 줄. 없으면 비운다.

{full(chs, plan)}''', lore, AGREE)['edits']
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        e = sum(pool.map(one, looks), [])
    out = list(chs)
    log(f'앞뒤 안 맞는 곳 고침 {apply_edits(out, [x for x in e if chr(10) not in x["old"] + x["new"]])}/{len(e)}곳', [x['why'] for x in e])
    return out


def plain(chs, plan, lore, which=None):
    """쓴 사람 눈에는 빠진 말이 안 보인다. 내용을 모르는 독자가 막힌 문장을 짚고, 전문을 아는 글쓴이가 그 문장의 뜻을 채운다"""
    reader = '너는 무협지를 어쩌다 읽는 평범한 직장인이다. 지하철에서 폰으로 읽고 되짚어 읽지 않는다. 문장의 멋에는 점수를 주지 않고, 무슨 말인지 바로 안 들어오면 거기서 멈춘다.'

    def one(i):
        hunt = lambda: ask(f'''소설의 {i + 1}장을 한 문장씩 읽으며, 한 번에 뜻이 들어오지 않는 곳을 빠짐없이 짚어라. 네 독해력을 탓하지 말고 문장을 탓하라.
다른 독자가 실제로 막힌 두 곳: "저는 조금 더 바랍니다. 여든일곱 분 앞에 무릎을 꿇으시는 것."(문장이 끊겨 무엇을 바란다는 말인지, 여든일곱이 누구인지 모름) / "고드름 하나가 떨어져 나갔다. 그는 버릇대로 셌다. 열을 넘겨도 부딪는 소리가 올라오지 않았다."(무엇을 왜 세는지, 무엇이 어디에 부딪는지 없음)
- 명사나 "~는 것"으로 끊겨 앞말과 어떻게 이어지는지 모를 문장, 하다 만 듯한 대사
- 누가 했는지, 무엇을, 왜 했는지가 빠진 문장, 누구 말인지 모를 대사
- "그", "그것", "거기"가 무엇인지, 숫자가 무엇의 숫자인지 모를 곳
- 돌려 말해서 속뜻을 짐작해야 하는 대사, 뜻을 가리는 비유, 어려운 낱말, 앞뒤 문장이 갑자기 건너뛰는 곳, 몸의 자세나 자리가 그려지지 않는 싸움
quote 는 본문 그대로, why 는 무엇이 빠졌거나 헷갈리는지, took 은 네가 짐작한 뜻. 문장은 알아듣겠는데 까닭이 뒤에 밝혀질 비밀인 곳은 짚지 않는다. 잘 읽히는 문장도 짚지 않는다.
level 3 은 무슨 말인지 모르겠다, 2 는 되짚어 읽거나 짐작하고서야 알았다, 1 은 알아들었지만 조금 걸렸다.
{"여기까지 읽었다:" + chr(10) + full(chs[:i], plan) if i else "이제 첫 장이다."}

짚을 장:
{chs[i]}''', reader, HARD)['spots']
        spots = [x for x in hunt() or hunt() or hunt() if x['level'] > 1]  # 한 곳도 못 짚었다면 안 읽은 것이다
        e = ask(f'''네가 쓴 소설의 {i + 1}장을 읽던 독자가 아래 문장에서 막혔다. 곳마다 한 번 읽으면 뜻이 들어오게 고쳐라.
- 빠진 주어, 목적어, 까닭을 채우고 끊긴 문장을 잇는다. 뜻은 전문에서 확인하고 지어내지 않는다. took 이 네 뜻과 다르면 그만큼 문장이 틀린 것이다.
- 설명을 덧대지 말고 그 문장을 바로 세운다. 빠진 말 한두 마디를 넣어 풀리면 그것으로 끝낸다. 길이는 원래의 한 배 반을 넘기지 않는다. 앞뒤 문장이 이미 하는 말을 되풀이하지 않는다.
- 대사는 사람이 입으로 하는 말로 짧게 둔다. 아이 말은 아이 말로, 급한 말은 급한 말로. 인물의 말투와 어미, 장면의 긴장을 지키고, 뒤에서 밝혀질 비밀은 흘리지 않는다.
- 짚은 곳이라도 앞뒤를 읽으면 뜻이 뚜렷한 문장이면 그냥 둔다.
- ch 는 모두 {i + 1}. old 는 본문 그대로, 그 장에 한 번만 나오는 길이로, 한 문단 안에서만. new 에 줄바꿈을 넣지 않는다. 서로 겹치는 old 를 내지 않는다.
막힌 곳: {json.dumps(spots, ensure_ascii=False)}

전문:
{full(chs, plan)}''', lore, EDITS)['edits'] if spots else []
        return [x for x in e if x['ch'] == i + 1 and '\n' not in x['old'] + x['new']]

    out = list(chs)
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        edits = sum(pool.map(one, which or range(len(chs))), [])
    log(f'막힌 문장 고침 {apply_edits(out, edits)}/{len(edits)}곳')
    return out


# ---------------------------------------------------------------- 발행

def publish(book, plan, chs, art, prev_id):
    d = BOOKS / book
    d.mkdir(parents=True, exist_ok=True)
    for f in (BUILD / 'webp').glob('*.webp'):
        shutil.copy(f, d)
    has = lambda n: (d / n).exists()
    n = sum(map(len, chs))
    meta = {'id': book, 'title': plan['title'], 'logline': plan['logline'], 'blurb': plan['blurb'], 'tags': plan['tags'][:3], 'accent': plan['accent'],
            'chars': n, 'minutes': round(n / 600), 'date': datetime.date.today().isoformat(), 'cover': has('cover.webp'), 'ink': has('ink.webp'), 'coverAlt': art['cover_alt_ko']}
    if prev_id:
        meta['prequel'] = prev_id
    if meta['cover']:  # 서가에 꽂히는 작은 표지
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', d / 'cover.webp', '-vf', 'scale=240:-2', '-c:v', 'libwebp', '-quality', '60', d / 'small.webp'], check=True)
    note = ' '.join(l[2:] for l in brief_of(book).splitlines() if l.startswith('> '))
    if note:
        meta['note'] = note
    if has('audio.json'):
        meta['audio'] = True
    chapters = [{'title': plan['chapters'][i]['title'], 'image': f'{i + 1:02}.webp' if has(f'{i + 1:02}.webp') else None,
                 'alt': art['chapters'][i]['alt_ko'], 'text': t.split('\n\n')} for i, t in enumerate(chs)]
    past = BUILD / '55_so_far.json'
    for c, p in zip(chapters, json.loads(past.read_text()) if past.exists() else []):
        c['so_far'] = p
    (d / 'book.json').write_text(json.dumps({**meta, 'chapters': chapters}, ensure_ascii=False, indent=1))
    idx = shelf()
    old = next((b for b in idx['books'] if b['id'] == book), {})
    meta['date'] = old.get('date', meta['date'])
    if 'sequel' in old:
        meta['sequel'] = old['sequel']
    idx['books'] = [meta] + [b for b in idx['books'] if b['id'] != book]
    idx['books'].sort(key=lambda b: b['id'], reverse=True)
    for b in idx['books']:
        if b['id'] == prev_id:
            b['sequel'] = book
    (BOOKS / 'index.json').write_text(json.dumps(idx, ensure_ascii=False, indent=1))
    import card, fonts
    fonts.build()
    card.build()
    log('발행 준비', book, meta['title'], f'{n}자 {meta["minutes"]}분, 그림', sum(1 for c in chapters if c['image']) + meta['cover'])


# 오픈 이벤트(2026-12-30 ~ 2027-01-02)는 날마다 한 편. 2026년은 53주까지라 54부터는 겹치지 않는다
EVENT = {'2026-12-30': '2026w54', '2026-12-31': '2026w55', '2027-01-01': '2026w56', '2027-01-02': '2026w57'}


def this_week(books, today):
    """이번에 낼 작품번호. 이벤트 날이면 그날 것. 나온 지 나흘이 안 된 편이 있으면 그 편을 이어서 한다(늦게 된 그림 넣기). 이번 주 번호를 이미 썼으면 다음 번호"""
    if today.isoformat() in EVENT:
        return EVENT[today.isoformat()]
    if books and (today - datetime.date.fromisoformat(books[0]['date'])).days < 4:
        return books[0]['id']
    week = lambda d: '{0}w{1:02}'.format(*d.isocalendar())
    return week(today) if week(today) not in [b['id'] for b in books] else week(today + datetime.timedelta(7))


def main():
    global BUILD
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    push, late = '--push' in sys.argv, None
    book = args[0] if args else this_week(shelf()['books'], datetime.date.today())
    if not re.fullmatch(r'\d{4}w\d{2}', book):
        sys.exit('작품번호는 2027w01 꼴')
    BUILD = ROOT / 'build' / book
    BUILD.mkdir(parents=True, exist_ok=True)
    lock = open(BUILD / 'lock', 'w')  # 미리 쓰는 중에 타이머가 깨어나면 끝날 때까지 기다렸다가 이어 간다
    fcntl.flock(lock, fcntl.LOCK_EX)
    plan, chs, art, prev_id = write_text(book, shelf())
    if '--text' not in sys.argv:
        import draw
        try:
            draw.draw(BUILD, BUILD / 'webp', plan, art, ask)
        except (Exception, SystemExit) as e:  # 아침 8시까지는 한 시간마다 다시 해 보고, 그래도 안 되면 수묵화로 먼저 낸다
            if not push or datetime.datetime.now().hour < 8:
                raise
            late = e
            log('그림 없이 먼저 냄:', e)
        try:  # 소리는 없어도 읽을 수 있으니 기다리지 않는다. 안 되면 먼저 내고 한 시간 뒤 덧붙인다
            import voice
            voice.make(BUILD, plan['title'], [c['title'] for c in plan['chapters']], chs, log)
            if '--ready' not in sys.argv:
                voice.put(book, BUILD)
        except (Exception, SystemExit) as e:
            late = late or e
            log('소리 없이 먼저 냄:', e)
    if '--ready' in sys.argv or '--text' in sys.argv and not push:  # 책장에 넣는 것은 낼 때만. 미리 쓴 편이 책장 목록에 섞여 나가지 않게
        return log('준비 끝', book, plan['title'])
    publish(book, plan, chs, art, prev_id)
    if push:
        git = lambda *a: subprocess.run(['git', '-C', str(ROOT), *a], check=True)
        git('add', 'docs/books', 'docs/fonts')
        if subprocess.run(['git', '-C', str(ROOT), 'diff', '--cached', '--quiet']).returncode:
            git('commit', '-qm', f'{book} {plan["title"]}')
        git('push', '-q')
        log('올림')  # 새 편 알림은 서버(worker)가 아침에 스스로 보낸다
    if late:
        sys.exit('그림이나 소리는 한 시간 뒤 다시')


if __name__ == '__main__':
    main()
