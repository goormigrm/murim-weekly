"""표지 1장 + 장 그림 10장 + 첫 화면에 깔리는 수묵화 1장. 그래픽카드 서버의 ComfyUI(FLUX.2 klein 4B, Apache 2.0)로 그린다.

그림마다 네 장을 그리고, Claude 가 직접 보고 하나를 고른다. 넷 다 못 쓰면 지시문을 고쳐 한 번 더 그린다.
서버는 .gpu 한 줄(<ssh 이름>:<폴더>)에 적는다. 그 폴더의 comfy.sh 가 노는 카드에만 띄우고, 노는 카드가 없으면 그림을 미룬다.
"""
import itertools, json, shutil, subprocess, sys, time, urllib.request, uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
W, H, TRIES, CARDS = 832, 1216, 4, 4
# 먹선에 채색을 올린 무협 단행본 표지. 위쪽은 비워 둔다(붓글씨 제목 자리)
STYLE = ('Style: cover art of a premium wuxia fantasy novel, painted by a master illustrator. Elegant expressive ink linework with painterly watercolor and ink washes, finely detailed flowing hair, silk and armor, '
         'heroic poses, dramatic cinematic rim light, dynamic wind, deep atmospheric perspective, rich but restrained palette. Realistic adult human proportions, handsome and striking faces with intense eyes, never cartoonish, never chibi, never big-headed. '
         'Not a photograph, not resembling any real person. Chinese Ming dynasty clothing, hair and architecture unless the scene says otherwise, never Japanese, never modern. ')
RULES = STYLE + ('Drifting mist and floating particles. Vertical book illustration, one clear focal point in the lower two thirds, the upper third is calm and almost empty for a title. '
                 'No text, no letters, no calligraphy, no seal, no signature, no frame, no border.')

# 첫 화면 오른쪽에 깔리는 수묵화. 왼쪽 절반은 글이 놓이니 비우고, 사람은 얼굴 없이 먹 그림자로만(선으로 그리면 딱딱하고 옷이 요즘 옷이 된다)
INK = ('Traditional East Asian ink wash landscape painting (shuimohua) by a great old master, only black ink on plain pure white paper, strictly monochrome, no color at all. '
       'Wet ink bleeding into the paper, rich range from pale grey washes to deep black accents, bold dry-brush strokes with visible bristle texture, splashed ink, soft mist left as bare paper. Loose spontaneous freehand xieyi brushwork, very wet. '
       'Any person is only a tiny distant black ink silhouette in a long ancient robe, dabbed in four or five brushstrokes, no face, no outline, no details. '
       'Wide horizontal composition: the whole left half is empty white paper with only the faintest mist, all the weight sits in the right half. '
       '{} No text, no letters, no calligraphy, no seal, no signature, no frame, no border, no red sun, not a photograph, not a digital vector illustration.')


def call(url, data=None, ctype='application/json'):
    req = urllib.request.Request(url, data, {'Content-Type': ctype} if data else {})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def upload(url, png):
    """참고 그림을 올리고 서버가 붙인 이름을 돌려준다"""
    b = uuid.uuid4().hex
    body = f'--{b}\r\nContent-Disposition: form-data; name="image"; filename="{b}.png"\r\nContent-Type: image/png\r\n\r\n'.encode() + Path(png).read_bytes() + f'\r\n--{b}--\r\n'.encode()
    return json.loads(call(url + '/upload/image', body, f'multipart/form-data; boundary={b}'))['name']


def graph(prompt, seed, prefix, ref=None, w=W, h=H):
    n = {}

    def add(cls, **inputs):
        n[str(len(n) + 1)] = {'class_type': cls, 'inputs': inputs}
        return [str(len(n)), 0]

    unet = add('UNETLoader', unet_name='flux-2-klein-4b.safetensors', weight_dtype='default')
    clip = add('CLIPLoader', clip_name='qwen_3_4b.safetensors', type='flux2', device='default')
    vae = add('VAELoader', vae_name='flux2-vae.safetensors')
    pos = add('CLIPTextEncode', clip=clip, text=prompt)
    neg = add('ConditioningZeroOut', conditioning=pos)
    if ref:  # 인물이 그림마다 같은 얼굴로 나오게 인물표를 함께 본다
        lat = add('VAEEncode', vae=vae, pixels=add('ImageScaleToTotalPixels', image=add('LoadImage', image=ref), upscale_method='lanczos', megapixels=1.0, resolution_steps=1))
        pos, neg = (add('ReferenceLatent', conditioning=c, latent=lat) for c in (pos, neg))
    s = add('SamplerCustomAdvanced', noise=add('RandomNoise', noise_seed=seed), guider=add('CFGGuider', model=unet, positive=pos, negative=neg, cfg=1.0),
            sampler=add('KSamplerSelect', sampler_name='euler'), sigmas=add('Flux2Scheduler', steps=4, width=w, height=h),
            latent_image=add('EmptyFlux2LatentImage', width=w, height=h, batch_size=1))
    add('SaveImage', images=add('VAEDecode', samples=s, vae=vae), filename_prefix=prefix)
    return n


def render(jobs, art, sheet=None, using=(), tries=TRIES, size=(W, H), seed=0):
    """jobs: {이름: 지시문} -> art/<이름>_1..4.png. using 에 든 이름은 sheet(인물표 png)를 참고해 그린다"""
    host, _, path = (ROOT / '.gpu').read_text().strip().partition(':')
    ssh = lambda cmd: subprocess.run(['ssh', '-o', 'BatchMode=yes', host, cmd], check=True, stdout=subprocess.PIPE, text=True).stdout
    tunnel = None
    try:
        ports = ssh(f'{path}/comfy.sh start {CARDS}').split()
        if not ports:
            sys.exit('그림을 미룸: 놀고 있는 그래픽카드가 없음')
        tunnel = subprocess.Popen(['ssh', '-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', *itertools.chain(*(('-L', f'127.0.0.1:{p}:127.0.0.1:{p}') for p in ports)), host])
        urls = [f'http://127.0.0.1:{p}' for p in ports]
        end = time.time() + 60
        for u in urls:
            while True:
                try:
                    call(u + '/system_stats')
                    break
                except OSError:
                    if time.time() > end:
                        sys.exit('그림 서버로 가는 통로가 1분 안에 열리지 않음')
                    time.sleep(2)
        refs = {u: upload(u, sheet) for u in urls} if using else {}
        sent = []
        turn = itertools.cycle(urls)
        for i in range(1, tries + 1):
            for n, (k, p) in enumerate(jobs.items()):
                u = next(turn)
                body = {'prompt': graph(p, seed + 1000 * i + n, f'{k}_{i}', refs[u] if k in using else None, *size)}
                sent.append((u, f'{k}_{i}', json.loads(call(u + '/prompt', json.dumps(body).encode()))['prompt_id']))
        end = time.time() + 3000
        for u, name, pid in sent:
            while not (h := json.loads(call(f'{u}/history/{pid}')).get(pid)):
                if time.time() > end:
                    sys.exit('그림이 50분 안에 끝나지 않음')
                time.sleep(1)
            if not h['status'].get('completed'):
                sys.exit(f'그림 실패 {name}: {json.dumps(h["status"])[-600:]}')
            f = next(v for o in h['outputs'].values() for v in o.get('images', []))
            (art / f'{name}.png').write_bytes(call(f'{u}/view?filename={f["filename"]}&subfolder={f["subfolder"]}&type=output'))
    finally:
        if tunnel:
            tunnel.terminate()
        ssh(f'{path}/comfy.sh stop')


PICKS = {'type': 'object', 'required': ['picks'], 'properties': {'picks': {'type': 'array', 'items': {
    'type': 'object', 'required': ['name', 'best', 'why', 'better_prompt_en'],
    'properties': {'name': {'type': 'string'}, 'best': {'type': 'integer'}, 'why': {'type': 'string'}, 'better_prompt_en': {'type': 'string'}}}}}}
EDITOR = '너는 책 삽화를 고르는 미술 편집자다. 엄격하게 본다.'


def hero_sheet(art, plan, ask):
    """주인공이 그림마다 같은 얼굴로 나오게 앞, 옆, 뒤를 한 장에 그린 인물표를 먼저 만든다. 넷 다 못 쓰면 인물표 없이 그린다"""
    sheet = art / 'sheet.png'
    if not sheet.exists():
        if not (art / f'sheet_{TRIES}.png').exists():
            render({'sheet': 'Character reference sheet of one single person shown three times side by side on plain cream paper: full body from the front, full body in side profile, full body from behind. '
                    f'{plan["characters"][0]["look_en"]} Same person, same clothes, same proportions in all three views. No background, no props except those described. '
                    f'{STYLE}No text, no letters, no labels, no frame.'}, art, size=(1216, 832))
        files = ', '.join(str(art / f'sheet_{i}.png') for i in range(1, TRIES + 1))
        best = ask(f'''소설 주인공의 인물표 후보를 Read 로 모두 열어 보고 가장 좋은 번호(1~{TRIES})를 골라라. name 은 sheet.
생김새: {plan["characters"][0]["look_ko"]}
떨어뜨릴 것: 세 모습이 같은 사람으로 안 보이는 것, 손발이 이상한 것, 일본풍 옷과 칼, 현대식 옷, 글자. 늠름하고 한눈에 기억되는 얼굴을 높이 친다. 모두 못 쓰면 0.
{files}''', EDITOR, PICKS, tools='Read')['picks'][0]['best']
        if not 1 <= best <= TRIES:
            return None
        shutil.copy(art / f'sheet_{best}.png', sheet)
    return sheet


LIFT = '''
import sys
from PIL import Image
g = Image.open(sys.argv[1]).convert('L')
for name, w in (('ink', 1600), ('ink-s', 800)):
    a = g.resize((w, round(g.height * w / g.width)), Image.LANCZOS).point(lambda v: max(0, min(255, round((246 - v) * 255 / 240))))
    im = Image.new('RGB', a.size, '#1c1614')
    im.putalpha(a)
    im.save(f'{sys.argv[2]}/{name}.webp', quality=40, alpha_quality=60, method=6)
'''


def lift(png, out):
    """흰 종이에 그린 먹 그림에서 먹만 들어 올린다(바탕은 투명). ink.webp 와 폰에서 쓰는 작은 ink-s.webp. Pillow 는 .venv 에만 있다"""
    subprocess.run([ROOT / '.venv/bin/python', '-c', LIFT, str(png), str(out)], check=True)


def scene(art, out, spec, ask):
    """첫 화면 수묵화. 없어도 공통 풍경(docs/ink/ink.webp)이 깔리므로 실패해도 넘어간다"""
    if (out / 'ink.webp').exists() or not spec.get('ink_en'):
        return
    if not (art / f'ink_{TRIES}.png').exists():
        render({'ink': INK.format(spec['ink_en'])}, art, size=(1600, 1008))
    files = ', '.join(str(art / f'ink_{i}.png') for i in range(1, TRIES + 1))
    best = ask(f'''소설 첫 화면에 크게 깔릴 수묵화 후보를 Read 로 모두 열어 보고 가장 좋은 번호(1~{TRIES})를 골라라. name 은 ink.
지시문: {spec['ink_en']}
떨어뜨릴 것: 왼쪽 절반이 비지 않은 것, 색이 있는 것, 글자나 낙관, 얼굴이 보이거나 만화처럼 선으로 그린 사람, 지시문보다 많은 사람, 몸이 이상한 짐승. 먹의 짙고 옅음이 깊고 한눈에 이 이야기만의 장면인 것을 높이 친다. 모두 못 쓰면 0.
{files}''', EDITOR, PICKS, tools='Read')['picks'][0]['best']
    if 1 <= best <= TRIES:
        lift(art / f'ink_{best}.png', out)


def draw(build, out, plan, spec, ask):
    art = build / 'art'
    art.mkdir(exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    try:
        scene(art, out, spec, ask)
    except (Exception, SystemExit) as e:
        print('첫 화면 수묵화를 못 그림:', e, flush=True)
    want = {'cover': spec['cover_en'], **{f'{c["n"]:02}': c['scene_en'] for c in spec['chapters']}}
    full = lambda p: f'{p} {plan["art_style_en"]} {RULES}'
    for again in (False, True):
        todo = {k: p for k, p in want.items() if not (out / f'{k}.webp').exists()}
        if not todo:
            return
        missing = {k: full(p) for k, p in todo.items() if not (art / f'{k}_{TRIES}.png').exists()}
        if missing:
            sheet = hero_sheet(art, plan, ask)
            render(missing, art, sheet, [k for k in missing if sheet and k in spec['with_sheet']])
        files = '\n'.join(f'{k}: ' + ', '.join(str(art / f'{k}_{i}.png') for i in range(1, TRIES + 1)) + f'\n  지시문: {p}' for k, p in todo.items())
        picks = ask(f'''소설 삽화 후보를 Read 로 하나씩 모두 열어 보고, 이름마다 가장 좋은 번호(1~{TRIES})를 골라라. 인물이 멋있고 눈빛이 살아 있으며 책을 펼치고 싶어지는 것을 높이 친다.
떨어뜨릴 것: 손가락이나 팔다리가 이상한 것, 얼굴이 무너진 것, 글자 비슷한 무늬, 일본풍 옷과 칼, 칼이 두 자루거나 양끝에 손잡이가 달리거나 칼날을 쥔 것, 현대 옷(단추 달린 셔츠, 주머니, 가죽 띠쇠)과 물건(손잡이 달린 잔, 유리 등), 지시문과 다른 장면, 노인이 젊게 나온 것, 사람 몸에 짐승 머리가 붙은 것, 민망해 보이는 것, 같은 사람이 둘, 주인공 아닌 사람이 주인공 얼굴을 한 것, 표지에서 사람 머리가 위쪽 3분의 1에 걸리는 것(제목에 덮인다).
{'이미 한 번 다시 그린 것이다. 얼굴이나 손이 무너졌거나 글자가 있거나 사람이 잘못 겹친 것만 버리고, 지시문과 조금 다른 것은 그대로 고른다.' if again else ''}
모두 못 쓰면 best 를 0 으로 하고 better_prompt_en 에 그 잘못을 피할 새 영어 지시문을 적어라(쓸 수 있으면 빈 글).
{files}''', EDITOR, PICKS, tools='Read')['picks']
        for p in picks:
            k, best = p['name'], p['best']
            if k not in todo:
                continue
            if best == 0 and not again:  # 한 번만 다시 그린다. 두 번째도 못 쓰면 그 장은 그림 없이 나간다
                want[k] = p['better_prompt_en'] or want[k]
                for i in range(1, TRIES + 1):
                    (art / f'{k}_{i}.png').unlink()
            elif 1 <= best <= TRIES:
                subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(art / f'{k}_{best}.png'), '-c:v', 'libwebp', '-quality', '82', str(out / f'{k}.webp')], check=True)
        print('그림', len(list(out.glob('*.webp'))), '/', len(want), flush=True)
