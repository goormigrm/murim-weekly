"""글꼴 줄이기: 화면에 나오는 글자만 담은 작은 글꼴을 만든다 (발행할 때 weekly.py 가 부른다. 혼자 돌려도 된다)

책 하나를 열 때 글꼴 조각 69개, 1.3MB 를 받던 것이 파일 셋으로 준다(본문, 붓글씨, 단추). 여기 없는 글자(독자의 평)는 docs/vendor 의 조각이 맡는다.
처음 한 번: python3 -m venv --without-pip .venv && pip --python .venv/bin/python install fonttools brotli
"""
import json, re, subprocess, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS, FULL, PY = ROOT / 'docs', ROOT / 'build/fonts', ROOT / '.venv/bin/python'
FONTS = {  # 이름: (화면에서 부르는 이름, 굵기, 온전한 글꼴). 모두 OFL
    'text': ('Gowun Batang', '400', 'https://raw.githubusercontent.com/google/fonts/main/ofl/gowunbatang/GowunBatang-Regular.ttf'),
    'bold': ('Gowun Batang', '700', 'https://raw.githubusercontent.com/google/fonts/main/ofl/gowunbatang/GowunBatang-Bold.ttf'),
    'brush': ('East Sea Dokdo', '400', 'https://raw.githubusercontent.com/google/fonts/main/ofl/eastseadokdo/EastSeaDokdo-Regular.ttf'),
    'ui': ('Pretendard Variable', '45 920', 'https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/woff2/PretendardVariable.woff2'),
}
ASCII = ''.join(map(chr, range(32, 127)))


def subset(folder, sets):
    """sets: {이름: 글자들} -> folder/<이름>.woff2 와 그것을 부르는 fonts.css"""
    css = ''
    for name, chars in sets.items():
        family, weight, url = FONTS[name]
        src = FULL / url.rsplit('/', 1)[1]
        if not src.exists():
            FULL.mkdir(parents=True, exist_ok=True)
            src.write_bytes(urllib.request.urlopen(url, timeout=120).read())
        points = sorted({ord(c) for c in chars if c > '\x1f'})
        (FULL / 'chars.txt').write_text(','.join(f'{c:X}' for c in points))
        folder.mkdir(parents=True, exist_ok=True)
        subprocess.run([PY, '-m', 'fontTools.subset', src, f'--unicodes-file={FULL / "chars.txt"}', '--flavor=woff2', '--no-hinting', f'--output-file={folder / (name + ".woff2")}'], check=True)
        css += (f"@font-face {{ font-family: '{family}'; font-weight: {weight}; font-display: swap; src: url({name}.woff2) format('woff2'); "
                f"unicode-range: {','.join(f'U+{c:X}' for c in points)} }}\n")
    (folder / 'fonts.css').write_text(css)


def build():
    if not PY.exists():
        return print('글꼴 줄이기를 건너뜀: .venv 가 없음 (느릴 뿐 화면은 같다)')
    books = json.loads((DOCS / 'books/index.json').read_text())['books']
    code = ''.join((DOCS / f).read_text() for f in ('index.html', 'read.html', 'library.js', 'reader.js', 'shared.js'))
    heads = ''.join(re.findall(r"el\('h2[^\n]*|<h1>[^\n]*", code))
    titles = ''.join(b['title'] for b in books)
    full = {b['id']: json.loads((DOCS / f'books/{b["id"]}/book.json').read_text()) for b in books}
    subset(DOCS / 'fonts', {
        'text': ASCII + ''.join(b['blurb'] + b.get('note', '') + b['logline'] for b in books) + ''.join(re.findall(r"'(?:펼쳐|뽑아)[^']*'", code)) + '월일 내일 오늘 곧 새 책' + '“”‘’…',
        'bold': ASCII + titles + (DOCS / 'index.html').read_text() + ''.join(re.findall(r"el\('h3[^\n]*", code)),
        'brush': titles + heads + '0123456789',
        'ui': ASCII + code + titles + ''.join(b.get('note', '') for b in books) + ''.join(c['title'] for d in full.values() for c in d['chapters'])})
    for id, d in full.items():
        body = [p for c in d['chapters'] for p in c['text']]
        subset(DOCS / 'books' / id, {
            'text': ASCII + ''.join(body) + ''.join(c['alt'] + c.get('so_far', '') for c in d['chapters']) + d['coverAlt'] + '“”‘’＊…',  # 그림이 뜨기 전에 설명 글이 잠깐 보인다
            'brush': d['title'] + heads + '0123456789' + ''.join(c['title'] for c in d['chapters']) + ''.join(''.join(c['text'])[:2] for c in d['chapters']) + '“‘'})


if __name__ == '__main__':
    sys.exit(build())
