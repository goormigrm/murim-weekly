"""그래픽카드 서버에서 도는 쪽: 장마다 소리를 만들고 받아쓰기로 확인한다. voice.py 가 카드마다 하나씩 띄운다.

voice_gpu.py <일감 폴더> <몇 번째> <몇 개 가운데>
일감 폴더: job.json {line: 본보기 문장, chapters: [[문단, ...], ...]}, ref.wav(본보기 목소리)
결과: NN.wav 와 NN.json {starts: 문단마다 시작 초, off: 받아쓰기와 다른 정도, heard: 받아쓴 글}
"""
import gc, json, re, sys, time, unicodedata
from pathlib import Path
import librosa, numpy as np, soundfile as sf, torch
from qwen_tts import Qwen3TTSModel
from transformers import pipeline

D, K, N = Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
job = json.loads((D / 'job.json').read_text())
GAP, SCENE, TITLE, ROUNDS, ROOM = .5, 1.6, 1.2, 4, 3600


def off(a, b):
    """두 글이 다른 정도. 자모로 풀어 견주어 한 글자가 살짝 다르게 들린 것은 작게 친다"""
    a, b = ([c for c in unicodedata.normalize('NFD', s) if c.isalnum() or 'ᄀ' <= c <= 'ᇿ'] for s in (a, b))
    row = list(range(len(b) + 1))
    for i, r in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, h in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (r != h))
    return row[-1] / max(len(a), 1)


def tidy(w, sr):
    """앞뒤 빈 소리를 자르고 문단마다 소리 크기를 맞춘다"""
    v = np.flatnonzero(np.abs(w) > .01)
    if not v.size:
        return w
    p = int(.08 * sr)
    w = w[max(v[0] - p, 0):v[-1] + p]
    loud = np.sqrt(np.mean(w[np.abs(w) > .01] ** 2))
    return np.clip(w * np.clip(.11 / loud, .5, 2), -.97, .97)


def free():
    gc.collect()
    torch.cuda.empty_cache()


def speak(todo, turn):
    m = Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-Base', device_map='cuda:0', dtype=torch.bfloat16)
    ref = m.create_voice_clone_prompt(ref_audio=str(D / 'ref.wav'), ref_text=job['line'])[0]
    order, out = sorted(todo, key=lambda k: len(todo[k])), {}
    long = lambda n: 12.5 * (len(todo[order[n]]) * .2 + 2) + 100  # 1초에 12.5토막, 거기에 본보기 목소리 8초
    most = 20
    while order:
        n = 1
        while n < min(len(order), most) and long(n) * (n + 1) <= ROOM:  # 짧은 문단은 한꺼번에 많이
            n += 1
        part = order[:n]
        torch.manual_seed(7 + turn * 1000 + len(order))
        try:
            ws, sr = m.generate_voice_clone(text=[todo[k] for k in part], language=['Korean'] * n, voice_clone_prompt=[ref] * n,
                                            max_new_tokens=int(12.5 * (len(todo[part[-1]]) * .3 + 3)))  # 끝을 못 맺고 끝없이 읽는 것을 막는다
        except torch.OutOfMemoryError:
            if n == 1:
                raise
            most = n // 2
            free()
            continue
        order, most = order[n:], 20
        out.update({k: tidy(np.asarray(w, dtype=np.float32), sr) for k, w in zip(part, ws)})
    del m
    free()
    return out, sr


def hear(sound, sr):
    asr = pipeline('automatic-speech-recognition', 'openai/whisper-large-v3-turbo', device='cuda:0', torch_dtype=torch.float16)
    digits = [i for t, i in asr.tokenizer.get_vocab().items() if re.search('[0-9]', t) and not t.startswith('<|')]  # 숫자도 한글로 받아쓰게
    out = {}
    for k, w in sound.items():
        x = librosa.resample(w, orig_sr=sr, target_sr=16000)
        out[k] = asr({'raw': x, 'sampling_rate': 16000}, generate_kwargs={'language': 'korean', 'suppress_tokens': digits}, return_timestamps=len(x) > 28 * 16000)['text'].strip()
    del asr
    free()
    return out


mine = {i: ps for i, ps in enumerate(job['chapters']) if i % N == K and not (D / f'{i + 1:02}.json').exists()}
texts = {(i, j): p for i, ps in mine.items() for j, p in enumerate(ps) if p != '* * *'}
best, todo, t0 = {}, dict(texts), time.time()
for turn in range(ROUNDS):
    if not todo:
        break
    made, sr = speak(todo, turn)
    heard = hear(made, sr)
    for k, w in made.items():
        d, pace = off(texts[k], heard[k]), len(w) / sr / len(re.sub(r'\W', '', texts[k]))
        d += .5 * (len(texts[k]) > 12 and not .1 < pace < .32)  # 지나치게 빠르거나 늘어지면 빠뜨렸거나 되풀이한 것
        if k not in best or d < best[k][0]:
            best[k] = (d, w, heard[k])
    todo = {k: texts[k] for k in texts if best[k][0] > .08}
    print(f'{turn + 1}번째: 만든 문단 {len(made)}, 다시 할 문단 {len(todo)}, {time.time() - t0:.0f}초', flush=True)
for i, ps in mine.items():
    parts, starts, t = [], [], 0
    for j, p in enumerate(ps):
        starts.append(round(t / sr, 2))
        gap = np.zeros(int((SCENE if p == '* * *' else TITLE if j == 0 else GAP) * sr), 'f')
        parts += [gap] if p == '* * *' else [best[i, j][1], gap]
        t = sum(map(len, parts))
    sf.write(D / f'{i + 1:02}.wav', np.concatenate(parts), sr)
    info = [best.get((i, j), (0, 0, '')) for j in range(len(ps))]
    (D / f'{i + 1:02}.json').write_text(json.dumps({'starts': starts, 'secs': round(t / sr, 2), 'off': [round(float(x[0]), 3) for x in info], 'heard': [x[2] for x in info]}, ensure_ascii=False))
print('끝', flush=True)
