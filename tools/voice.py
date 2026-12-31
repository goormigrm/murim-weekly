"""듣기: 장마다 낭독을 만들어 소리 서버(Cloudflare, 무료)에 올린다. 그래픽카드 서버의 Qwen3-TTS 1.7B(Apache 2.0)를 쓴다.

읽는 이의 목소리는 AI 가 지어낸 tools/voice.wav 하나로 늘 같다. 만드는 일은 voice_gpu.py 가 하고, 받아쓰기와 많이 다른 문단은 다시 만든다.
소리 파일은 저장소에 넣지 않는다(한 편 약 38MB). build/site-audio 에 모아 audio/ 의 설정으로 올린다. 아직 안 나온 편은 그 폴더에 넣지 않는다.
혼자 돌리기: python3 tools/voice.py <작품번호> [--put]   (--put 이 없으면 만들기만 한다)
"""
import hashlib, json, os, re, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / 'build/site-audio'
LINE = '눈이 그친 산길에 발자국 하나가 남아 있었다. 노인은 검을 내려놓고 오래도록 그 자리를 보았다.'  # voice.wav 가 읽은 글
CARDS = 5  # 열 장을 두 장씩


def hangul(n):
    """1 -> 일, 12 -> 십이"""
    d = '영일이삼사오육칠팔구'
    return ('' if n < 20 else d[n // 10]) + ('십' if n > 9 else '') + (d[n % 10] if n % 10 else '')


def script(title, names, chs):
    """장마다 읽을 문단들. 첫 줄은 제목이고, 나머지는 책의 문단과 하나씩 짝이 맞는다"""
    out = [[f'{hangul(i + 1)} 장. {n}.', *(re.sub(r'\s+', ' ', p) for p in t.split('\n\n'))] for i, (n, t) in enumerate(zip(names, chs))]
    out[0][0] = f'{title}. {out[0][0]}'
    return out


def cuts(mp3, starts, secs, paras):
    """문장마다 읽기 시작하는 때: [문단, 그 문단의 몇 번째 글자, 초]. 문단의 첫 문장은 starts 에 있으니 뺀다.
    쉼은 문장 사이가 길고(0.5~1초) 낱말 사이가 짧다(0.15초). 글자 수로 어림한 길이에 맞으면서 긴 쉼을 고른다. 못 찾은 문장은 적지 않는다"""
    said = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', mp3, '-af', 'silencedetect=n=-38dB:d=0.12', '-f', 'null', '-'], capture_output=True, text=True, check=True).stderr
    hush = [(float(e), float(d)) for e, d in re.findall(r'silence_end: ([\d.]+) \| silence_duration: ([\d.]+)', said)]
    out = []
    for n, p in enumerate(paras):
        marks = [m.end() for m in re.finditer(r'[.?!…]["”’\']*\s+', p)]
        if not n or not marks:
            continue
        a, b = starts[n], [*starts, secs][n + 1] - .55  # 문단 뒤의 쉼은 뺀다
        gaps = [(e, d) for e, d in hush if a + .3 < e < b]
        size = [len(re.sub(r'\W', '', p[i:j])) for i, j in zip([0, *marks], [*marks, len(p)])]
        pace = (b - a - .7 * len(marks)) / max(sum(size), 1)
        miss = lambda i, j, t: .8 * abs(t - pace * sum(size[i:j]) - .7) + .6 * (j - i - 1)  # i 번째 문장부터 j 번째 앞까지를 t 초에 읽었다면
        best = {(0, a): (0, [])}  # (문장, 시작한 때): (모자람, 고른 것)
        for j in range(1, len(marks) + 1):
            for e, d in gaps:
                now = min(((c + miss(i, j, e - t) - 1.5 * min(d, .8), got) for (i, t), (c, got) in best.items() if i < j and t < e), key=lambda x: x[0])
                best[j, e] = (now[0], now[1] + [[n, marks[j - 1], round(e - .08, 2)]])
        out += min(((c + miss(i, len(size), b - t + .7), got) for (i, t), (c, got) in best.items()), key=lambda x: x[0])[1]
    return out


def make(build, title, names, chs, log=print):
    """build/audio/NN.mp3 와 audio.json 을 만든다. 글이 그대로면 다시 만들지 않는다"""
    job = {'line': LINE, 'chapters': script(title, names, chs)}
    v = hashlib.sha256(json.dumps(job, ensure_ascii=False).encode() + (ROOT / 'tools/voice.wav').read_bytes()).hexdigest()[:8]
    out = build / 'audio'
    done = out / 'audio.json'
    if done.exists() and json.loads(done.read_text())['v'] == v:
        return done
    host, _, path = (ROOT / '.gpu').read_text().strip().partition(':')
    name = f'{build.name}-{v}'
    out.mkdir(exist_ok=True)
    (out / 'job.json').write_text(json.dumps(job, ensure_ascii=False))
    ssh = lambda cmd: subprocess.run(['ssh', '-o', 'BatchMode=yes', host, cmd], check=True, stdout=subprocess.PIPE, text=True).stdout
    copy = lambda *a: subprocess.run(['scp', '-q', '-o', 'BatchMode=yes', *map(str, a)], check=True)
    ssh(f'mkdir -p {path}/tts/job/{name}')
    copy(ROOT / 'tools/voice_gpu.py', f'{host}:{path}/tts/')
    copy(out / 'job.json', f'{host}:{path}/tts/job/{name}/')
    copy(ROOT / 'tools/voice.wav', f'{host}:{path}/tts/job/{name}/ref.wav')
    log('소리 만드는 중', name)
    log(ssh(f'{path}/tts/voice.sh {name} {CARDS}').strip().replace('\n', ' / '))
    copy(f'{host}:{path}/tts/job/{name}/??.mp3', f'{host}:{path}/tts/job/{name}/??.json', out)
    info = [json.loads((out / f'{i + 1:02}.json').read_text()) for i in range(len(chs))]
    for i, c in enumerate(info):
        assert len(c['starts']) == len(job['chapters'][i]), f'{i + 1}장 문단 수가 다름'
    rough = sorted(((o, i + 1, t, h) for i, c in enumerate(info) for o, t, h in zip(c['off'], job['chapters'][i], c['heard'])), reverse=True)
    (out / 'rough.txt').write_text('\n'.join(f'{o:.2f} {n}장 | {t} | {h}' for o, n, t, h in rough if o > .08))
    done.write_text(json.dumps({'v': v, 'chapters': [{'secs': c['secs'], 'starts': c['starts'], 'cuts': cuts(out / f'{i + 1:02}.mp3', c['starts'], c['secs'], ['', *chs[i].split('\n\n')])} for i, c in enumerate(info)]}, separators=(',', ':')))
    log(f'소리 {sum(c["secs"] for c in info) / 60:.0f}분, 받아쓰기와 꽤 다른 문단 {sum(o > .25 for o, *_ in rough)}/{len(rough)}')
    ssh(f'rm -r {path}/tts/job/{name}')
    return done


def put(book, build):
    """소리 서버에 올리고 책 폴더에 문단마다의 시각표를 놓는다"""
    books = [b['id'] for b in json.loads((ROOT / 'docs/books/index.json').read_text())['books'] if b.get('audio') and b['id'] != book]
    if lost := [b for b in books if not (SITE / b / '01.mp3').exists()]:  # 올리는 것은 폴더째 바꾸는 일이라, 빠진 채 올리면 지난 편 소리가 사라진다
        raise RuntimeError(f'{SITE} 에 지난 편 소리가 없음: {lost}')
    (SITE / book).mkdir(exist_ok=True)
    for f in (build / 'audio').glob('??.mp3'):
        shutil.copyfile(f, SITE / book / f.name)
    (SITE / '_headers').write_text('/*\n  Cache-Control: public, max-age=31536000, immutable\n  X-Robots-Tag: noindex\n')
    env = {**os.environ, 'PATH': f'{Path.home()}/work/node/bin:{os.environ["PATH"]}'}
    subprocess.run(['npx', '--yes', 'wrangler', 'deploy'], cwd=ROOT / 'audio', env=env, check=True, stdout=subprocess.DEVNULL)
    (ROOT / 'docs/books' / book).mkdir(exist_ok=True)
    shutil.copyfile(build / 'audio/audio.json', ROOT / 'docs/books' / book / 'audio.json')


def main():
    book = sys.argv[1]
    build = ROOT / 'build' / book
    plan = json.loads((build / '21_plan.json').read_text())
    make(build, plan['title'], [c['title'] for c in plan['chapters']], json.loads((build / '50_text.json').read_text()))
    if '--put' in sys.argv:
        put(book, build)


if __name__ == '__main__':
    main()
