"""표지 1장 + 장 그림 10장. 이 PC 의 ComfyUI(FLUX.2 klein 4B, Apache 2.0)로 그린다.

그림마다 세 장을 그리고, Claude 가 직접 보고 하나를 고른다. 셋 다 못 쓰면 지시문을 고쳐 한 번 더 그린다.
메모리를 많이 쓰므로(약 14GB) 남은 메모리가 모자라면 시작하지 않고 끝낸다. 타이머가 한 시간 뒤 다시 부른다.
"""
import json, os, shutil, subprocess, sys, time, urllib.request
from pathlib import Path

COMFY = Path.home() / 'work/tools/ComfyUI'
PORT = 8189
URL = f'http://127.0.0.1:{PORT}'
NEED_GB = 24  # 다른 세션의 시험을 밀어내지 않을 만큼
W, H, TRIES = 832, 1216, 3
# 사이트의 한지, 먹, 주홍에 어울리는 한 가지 화풍. 위쪽은 비워 둔다(붓글씨 제목 자리)
RULES = ('Masterful East Asian ink wash painting on warm cream mulberry paper: bold black brush strokes with dry-brush edges, layered grey washes, mist and generous empty paper, '
         'a single restrained vermilion red accent. Dramatic light from behind the figure, strong contrast between the dark figure and the pale mist, cloth and hair moving in the wind. '
         'Chinese Ming dynasty clothing and architecture. Vertical book illustration, one clear focal point in the lower two thirds, the upper third is almost empty pale paper. '
         'No text, no letters, no seal, no signature, no frame.')


def call(path, data=None):
    req = urllib.request.Request(URL + path, json.dumps(data).encode() if data else None, {'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def up(port):
    try:
        urllib.request.urlopen(f'http://127.0.0.1:{port}/system_stats', timeout=2)
        return True
    except OSError:
        return False


def graph(prompt, seed, prefix):
    n = {}

    def add(cls, **inputs):
        n[str(len(n) + 1)] = {'class_type': cls, 'inputs': inputs}
        return [str(len(n)), 0]

    unet = add('UNETLoader', unet_name='flux-2-klein-4b.safetensors', weight_dtype='default')
    clip = add('CLIPLoader', clip_name='qwen_3_4b.safetensors', type='flux2', device='default')
    vae = add('VAELoader', vae_name='flux2-vae.safetensors')
    pos = add('CLIPTextEncode', clip=clip, text=prompt)
    neg = add('ConditioningZeroOut', conditioning=pos)
    s = add('SamplerCustomAdvanced', noise=add('RandomNoise', noise_seed=seed), guider=add('CFGGuider', model=unet, positive=pos, negative=neg, cfg=1.0),
            sampler=add('KSamplerSelect', sampler_name='euler'), sigmas=add('Flux2Scheduler', steps=4, width=W, height=H),
            latent_image=add('EmptyFlux2LatentImage', width=W, height=H, batch_size=1))
    add('SaveImage', images=add('VAEDecode', samples=s, vae=vae), filename_prefix=prefix)
    return n


def render(jobs, art):
    """jobs: {이름: 지시문} -> art/<이름>_1..3.png"""
    avail = int(next(l for l in open('/proc/meminfo') if l.startswith('MemAvailable')).split()[1]) / 2**20
    if avail < NEED_GB:
        sys.exit(f'그림을 미룸: 남은 메모리 {avail:.0f}GB, {NEED_GB}GB 필요')
    if up(8188) or up(PORT):
        sys.exit('그림을 미룸: 다른 세션이 ComfyUI 를 쓰는 중')
    subprocess.run(['systemd-run', '--user', '--unit=murim-comfy', '--collect', '-q', '-p', 'MemoryMax=20G', '-p', 'MemorySwapMax=0', '-p', f'WorkingDirectory={COMFY}',
                    str(COMFY / '.venv/bin/python'), 'main.py', '--listen', '127.0.0.1', '--port', str(PORT), '--disable-api-nodes', '--output-directory', str(art)], check=True)
    try:
        for _ in range(180):
            if up(PORT):
                break
            time.sleep(1)
        ids = {(k, i): call('/prompt', {'prompt': graph(p, 1000 * i + n, f'{k}_{i}')})['prompt_id'] for n, (k, p) in enumerate(jobs.items()) for i in range(1, TRIES + 1)}
        end = time.time() + 3000
        for (k, i), pid in ids.items():
            while not (h := call(f'/history/{pid}').get(pid)):
                if time.time() > end:
                    sys.exit('그림이 50분 안에 끝나지 않음')
                time.sleep(1)
            if not h['status'].get('completed'):
                sys.exit(f'그림 실패 {k}_{i}: {json.dumps(h["status"])[-600:]}')
            f = next(v for o in h['outputs'].values() for v in o.get('images', []))
            shutil.move(art / f['subfolder'] / f['filename'], art / f'{k}_{i}.png')
    finally:
        subprocess.run(['systemctl', '--user', 'stop', 'murim-comfy'])


def draw(build, out, plan, spec, ask):
    art = build / 'art'
    art.mkdir(exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    want = {'cover': spec['cover_en'], **{f'{c["n"]:02}': c['scene_en'] for c in spec['chapters']}}
    full = lambda p: f'{p} {plan["art_style_en"]} {RULES}'
    schema = {'type': 'object', 'required': ['picks'], 'properties': {'picks': {'type': 'array', 'items': {
        'type': 'object', 'required': ['name', 'best', 'why', 'better_prompt_en'],
        'properties': {'name': {'type': 'string'}, 'best': {'type': 'integer'}, 'why': {'type': 'string'}, 'better_prompt_en': {'type': 'string'}}}}}}
    for again in (False, True):
        todo = {k: p for k, p in want.items() if not (out / f'{k}.webp').exists()}
        if not todo:
            return
        missing = {k: full(p) for k, p in todo.items() if not (art / f'{k}_{TRIES}.png').exists()}
        if missing:
            render(missing, art)
        files = '\n'.join(f'{k}: ' + ', '.join(str(art / f'{k}_{i}.png') for i in range(1, TRIES + 1)) + f'\n  지시문: {p}' for k, p in todo.items())
        picks = ask(f'''소설 삽화 후보를 Read 로 하나씩 모두 열어 보고, 이름마다 가장 좋은 번호(1~{TRIES})를 골라라.
떨어뜨릴 것: 손가락이나 팔다리가 이상한 것, 얼굴이 무너진 것, 글자 비슷한 무늬, 일본풍 옷과 칼, 현대 물건, 지시문과 다른 장면, 같은 사람이 둘.
셋 다 못 쓰면 best 를 0 으로 하고 better_prompt_en 에 그 잘못을 피할 새 영어 지시문을 적어라(쓸 수 있으면 빈 글).
{files}''', '너는 책 삽화를 고르는 미술 편집자다. 엄격하게 본다.', schema, tools='Read')['picks']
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
