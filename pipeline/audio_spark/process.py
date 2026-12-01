"""后处理：语音/音效/BGM → 小体积 mp3。python process.py <voice|sfx|bgm> out_root"""
import glob, json, os, subprocess, sys
import numpy as np, librosa, soundfile as sf

KIND, OUT = sys.argv[1], sys.argv[2]
TMP = "/tmp/kiki_proc"; os.makedirs(TMP, exist_ok=True)


def mp3(wav, sr, dst, br, mono=True, loudnorm=None):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    src = f"{TMP}/x.wav"; sf.write(src, wav, sr)
    af = ["-af", loudnorm] if loudnorm else []
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", src, *af, "-ac", "1" if mono else "2",
                    "-ar", "44100" if not mono or br >= 64 else "24000", "-b:a", f"{br}k", dst], check=True)


def trim(y, sr, top_db=40, pad=0.04):
    i = librosa.effects.split(y, top_db=top_db)
    if len(i) == 0: return y
    a, b = max(0, i[0][0] - int(pad * sr)), min(len(y), i[-1][1] + int(pad * sr))
    y = y[a:b].copy(); f = int(0.01 * sr); y[-f:] *= np.linspace(1, 0, f); return y


if KIND == "voice":
    for f in sorted(glob.glob(os.getenv("VDIR", "out") + "/wav/*.wav")):
        y, sr = librosa.load(f, sr=None, mono=True)
        y = trim(y, sr, top_db=45, pad=0.06)
        mp3(y, sr, f"{OUT}/voice/{os.path.basename(f)[:-4]}.mp3", 48, loudnorm="loudnorm=I=-16:TP=-1.5:LRA=11")

elif KIND == "story":
    ids = []
    for f in sorted(glob.glob("story_out/wav/*.wav")):
        y, sr = librosa.load(f, sr=None, mono=True)
        y = trim(y, sr, top_db=45, pad=0.06); h = os.path.basename(f)[:-4]
        mp3(y, sr, f"{OUT}/story/{h}.mp3", 48, loudnorm="loudnorm=I=-16:TP=-1.5:LRA=11"); ids.append(h)
    json.dump(ids, open(f"{OUT}/story/index.json", "w"))

elif KIND == "sfx":
    pick = {}
    for name in sorted({os.path.basename(f).split("__")[0] for f in glob.glob("sfx_raw/*.wav")}):
        best = None
        for f in sorted(glob.glob(f"sfx_raw/{name}__*.wav")):
            y, sr = librosa.load(f, sr=44100, mono=True)
            y = trim(y, sr, top_db=38, pad=0.005)
            if len(y) < 0.05 * sr: continue
            rms = librosa.feature.rms(y=y)[0]
            # 打击感：开头 150ms 内就到峰值、峰值/平均能量比大、尾巴干净
            head = rms[: max(1, int(0.15 * sr / 512))].max() / (rms.max() + 1e-9)
            crest = rms.max() / (rms.mean() + 1e-9)
            score = head * 2 + min(crest, 6) / 6 if not name.startswith(("win", "lose", "legend", "five", "event_chime", "cg_reveal")) else rms.mean()
            if best is None or score > best[0]: best = (score, y, f)
        if not best: continue
        y = best[1] / (np.abs(best[1]).max() + 1e-9) * 0.89
        f = int(0.003 * 44100); y[:f] *= np.linspace(0, 1, f)
        out = {"event_chime": "notify", "cg_reveal": "cg"}.get(name, name)  # 部署要求的文件名
        mp3(y, 44100, f"{OUT}/sfx/{out}.mp3", 96); pick[out] = os.path.basename(best[2])
    json.dump(pick, open(f"{OUT}/sfx/_picked.json", "w"), indent=1)

elif KIND == "bgm":
    BARS = {"battle": (160, 40), "daily": (100, 24)}
    for name, (bpm, nbars) in BARS.items():
        best = None
        for f in sorted(glob.glob(f"bgm_raw/{name}/*.wav")):
            y, sr = librosa.load(f, sr=44100, mono=False)
            m = librosa.to_mono(y); rms = librosa.feature.rms(y=m)[0]
            # 选响度稳定、不掉空的那条
            score = np.percentile(rms, 10) / (rms.mean() + 1e-9)
            if best is None or score > best[0]: best = (score, y, f)
        _, y, f = best; m = librosa.to_mono(y)
        _, beats = librosa.beat.beat_track(y=m, sr=44100, start_bpm=bpm, units="samples")
        start = next((b for b in beats if b > 4 * 44100), 4 * 44100)
        bar = int(round(4 * 60 / bpm * 44100)); L = nbars * bar; X = bar // 2
        if start + L + X > y.shape[1]: start = max(0, y.shape[1] - L - X)
        seg = y[:, start:start + L + X].copy(); out = seg[:, :L].copy()
        fi = np.linspace(0, 1, X) ** 0.5; fo = np.linspace(1, 0, X) ** 0.5
        out[:, :X] = seg[:, :X] * fi + seg[:, L:L + X] * fo   # 尾巴叠进开头，首尾无缝
        out /= np.abs(out).max() + 1e-9; out *= 0.89
        mp3(out.T, 44100, f"{OUT}/bgm/{name}.mp3", 112, mono=False)
        print(name, os.path.basename(f), f"{L / 44100:.1f}s loop")
print("PROCDONE", KIND)
