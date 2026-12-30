"""주소를 옮겨 붙였을 때 뜨는 미리보기: 책마다 그림 한 장(card.jpg)과 그 그림을 알려 주는 쪽지(index.html)를 만든다.

카페나 카톡은 화면을 돌려 보지 않고 받은 글만 읽으므로, 책마다 따로 놓인 쪽지가 있어야 그 책의 표지가 뜬다. 사람이 열면 바로 읽는 화면으로 넘어간다.
weekly.py 가 발행할 때 부른다. 혼자 돌려도 된다. 그림은 .venv 의 Pillow 로 만든다: pip --python .venv/bin/python install pillow
"""
import html, json, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS, FONT, PY = ROOT / 'docs', ROOT / 'build/fonts', ROOT / '.venv/bin/python'
SITE = 'https://goormigrm.github.io/murim-weekly/'
W, H = 1200, 630


def note(b):
    e = lambda t: html.escape(t, quote=True)
    url = f'{SITE}books/{b["id"]}/'
    go = f'../../read.html?b={b["id"]}'
    return f'''<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>{e(b["title"])} | 주간강호</title>
<meta name="description" content="{e(b["blurb"])}">
<meta property="og:type" content="book">
<meta property="og:site_name" content="주간강호">
<meta property="og:title" content="{e(b["title"])}">
<meta property="og:description" content="{e(b["blurb"])}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{url}card.jpg">
<meta property="og:image:width" content="{W}">
<meta property="og:image:height" content="{H}">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace('{go}')</script>
</head>
<body><a href="{go}">{e(b["title"])} 읽기</a></body>
</html>
'''


def draw(out, title, sub, art, side, room):
    """한지 바탕 왼쪽에 붓글씨 제목, 오른쪽에 그림. side: 그림의 너비, room: 제목의 너비"""
    from PIL import Image, ImageDraw, ImageFont
    paper = Image.open(DOCS / 'hanji.webp').convert('RGBA')
    im = Image.new('RGBA', (W, H), '#f1e8d5')
    for x in range(0, W, paper.width):
        for y in range(0, H, paper.height):
            im.alpha_composite(paper, (x, y))
    pic = Image.open(art).convert('RGBA')
    k = max(side / pic.width, H / pic.height)
    pic = pic.resize((round(pic.width * k), round(pic.height * k)), Image.LANCZOS)
    x, y = (pic.width - side) // 2, round((pic.height - H) * .72)  # 표지는 위쪽이 비어 있다
    pic = pic.crop((x, y, x + side, y + H))
    fade = Image.linear_gradient('L').rotate(90).resize((side // 4, H))  # 왼쪽 가장자리를 종이에 스미게
    mask = Image.new('L', (side, H), 255)
    mask.paste(fade, (0, 0))
    a = Image.composite(pic.getchannel('A'), Image.new('L', (side, H), 0), mask)
    pic.putalpha(a)
    im.alpha_composite(pic, (W - side, 0))
    d = ImageDraw.Draw(im)
    for size in range(230, 60, -6):  # 낱말을 끊지 않고 세 줄 안에 드는 가장 큰 크기
        f, lines = ImageFont.truetype(FONT / 'EastSeaDokdo-Regular.ttf', size), []
        for w in title.split():
            if lines and f.getlength(lines[-1] + ' ' + w) <= room:
                lines[-1] += ' ' + w
            else:
                lines.append(w)
        if len(lines) <= 3 and max(map(f.getlength, lines)) <= room and len(lines) * size * .8 < 400:
            break
    top = (H - 60 - len(lines) * size * .8) / 2
    for i, l in enumerate(lines):
        d.text((70, top + i * size * .8), l, '#1d1513', f, anchor='lt')
    s = ImageFont.truetype(FONT / 'GowunBatang-Bold.ttf', 34)
    d.text((74, top + len(lines) * size * .8 + 44), sub, '#b1261c', s, anchor='lt')
    im.convert('RGB').save(out, quality=88)


def build():
    if not PY.exists():
        return print('미리보기 그림을 건너뜀: .venv 가 없음')
    if Path(sys.prefix).resolve() != (ROOT / '.venv').resolve():  # Pillow 는 .venv 에만 있다
        return subprocess.run([PY, __file__], check=True)
    for b in json.loads((DOCS / 'books/index.json').read_text())['books']:
        d = DOCS / 'books' / b['id']
        (d / 'index.html').write_text(note(b))
        if b.get('cover') and not (d / 'card.jpg').exists():
            draw(d / 'card.jpg', b['title'], '주간강호 · AI 무협 소설', d / 'cover.webp', 520, 610)
    if not (DOCS / 'card.jpg').exists():
        draw(DOCS / 'card.jpg', '주간강호', '매주 토요일, 한 시간 AI 무협 한 편', DOCS / 'ink/road.webp', 1120, 560)


if __name__ == '__main__':
    build()
