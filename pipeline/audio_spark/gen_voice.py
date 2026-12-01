"""Kiki 原创声线：VoiceDesign 设计 → 每种情绪一段参考 → Base 克隆出全部台词。
在 Spark 上跑：python gen_voice.py lines.json out_dir [--design-only]
"""
import json, os, sys, subprocess
import numpy as np, torch, soundfile as sf
from qwen_tts import Qwen3TTSModel

M = os.path.expanduser("~/tts/models")
LINES, OUT = sys.argv[1], sys.argv[2]
os.makedirs(f"{OUT}/ref", exist_ok=True); os.makedirs(f"{OUT}/wav", exist_ok=True)

# 原创声线描述（不对应任何真人）
PERSONA = ("十八岁少女，清亮甜美的动漫少女音，音调偏高，咬字干净，带一点鼻音和傲娇的小脾气，"
           "语速轻快，尾音上扬，充满元气。")
PERSONA = os.getenv("PERSONA", PERSONA)
ANCHOR = os.getenv("ANCHOR_WAV")  # 用户选中的试音，作为主声线锚点
EMO = {
    "normal":  ("平静自然、略带漫不经心地说", "嗯？我在听呢。你想说什么就说吧，我又不会笑你。"),
    "happy":   ("开心雀跃、带着笑意地说", "嘿嘿，今天手感超好！我们一起赢下这一局吧！"),
    "shy":     ("害羞、小声、有点结巴地说", "……干、干嘛突然这么看着我。我才没有脸红呢。"),
    "angry":   ("气鼓鼓、傲娇地凶巴巴地说", "哼！你再说一遍试试？我才不是为了你才赢的！"),
    "sad":     ("委屈、带点哭腔、声音低落地说", "呜……输掉了。别看我，我一会儿就好。"),
    "proud":   ("得意洋洋、自信满满地说", "看到了吧？这就是天才的实力，好好记住哦。"),
    "nervous": ("紧张慌乱、语速稍快地说", "等、等一下！这不对，这肯定是哪里出 bug 了！"),
}

def spk(model, wav, sr):
    p = model.create_voice_clone_prompt(ref_audio=(wav, sr), ref_text=None, x_vector_only_mode=True)
    e = p[0].ref_spk_embedding if hasattr(p[0], "ref_spk_embedding") else p[0]["ref_spk_embedding"]
    e = e.float().flatten().cpu().numpy(); return e / np.linalg.norm(e)

import librosa
def f0med(wav, sr):
    y = librosa.resample(np.asarray(wav, dtype=np.float32), orig_sr=sr, target_sr=16000)
    f, _, _ = librosa.pyin(y, fmin=80, fmax=700, sr=16000); f = f[~np.isnan(f)]
    return float(np.median(f)) if len(f) else 0.0

kw = dict(device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
refs = {}
if not os.path.exists(f"{OUT}/ref/refs.json"):
    design = Qwen3TTSModel.from_pretrained(f"{M}/VoiceDesign", **kw)
    clone = Qwen3TTSModel.from_pretrained(f"{M}/Base", **kw)
    # 1) 主声线：多抽几个候选，取第一个当锚点；其余情绪从多个候选里挑与锚点最像的
    if ANCHOR:
        aw, asr_ = sf.read(ANCHOR); anchor = spk(clone, aw, asr_); af0 = f0med(aw, asr_)
    else:
        torch.manual_seed(20261201)
        w, sr = design.generate_voice_design(text=EMO["normal"][1], language="Chinese", instruct=PERSONA + EMO["normal"][0])
        anchor = spk(clone, w[0], sr); af0 = f0med(w[0], sr)
    for emo, (style, txt) in EMO.items():
        if emo == "normal" and not ANCHOR:
            sf.write(f"{OUT}/ref/normal.wav", w[0], sr); refs["normal"] = {"sim": 1.0}; continue
        best = None
        for k in range(6):
            torch.manual_seed(1000 + k)
            w, sr = design.generate_voice_design(text=txt, language="Chinese", instruct=PERSONA + style)
            # 音色相似度为主，再罚音高偏离锚点（情绪会抬高音调，允许 +25%）
            r = f0med(w[0], sr) / max(af0, 1)
            s = float(spk(clone, w[0], sr) @ anchor) - max(0, abs(np.log(r)) - 0.22) * 0.5
            if best is None or s > best[0]: best = (s, w[0])
        sf.write(f"{OUT}/ref/{emo}.wav", best[1], sr); refs[emo] = {"sim": round(best[0], 3)}
        print(emo, "sim", best[0], flush=True)
    json.dump(refs, open(f"{OUT}/ref/refs.json", "w"), ensure_ascii=False, indent=1)
    del design; torch.cuda.empty_cache()
else:
    clone = Qwen3TTSModel.from_pretrained(f"{M}/Base", **kw)
if "--design-only" in sys.argv: sys.exit()

def reftext(e):  # 参考音被手动替换时，旁边放同名 .txt 写它的原文
    p = f"{OUT}/ref/{e}.txt"
    return open(p).read().strip() if os.path.exists(p) else EMO[e][1]
prompts = {e: clone.create_voice_clone_prompt(ref_audio=f"{OUT}/ref/{e}.wav", ref_text=reftext(e)) for e in EMO}
data = json.load(open(LINES))
items = [(i, t, e) for g, d in data.items() if not g.startswith("_") for i, (t, e) in d.items()]
for e in EMO:
    batch = [(i, t) for i, t, ee in items if ee == e and not os.path.exists(f"{OUT}/wav/{i}.wav")]
    for j in range(0, len(batch), 8):
        b = batch[j:j + 8]
        torch.manual_seed(7)
        wavs, sr = clone.generate_voice_clone(text=[t for _, t in b], language=["Chinese"] * len(b),
                                              voice_clone_prompt=prompts[e] * len(b))
        for (i, _), w in zip(b, wavs):
            sf.write(f"{OUT}/wav/{i}.wav", w, sr); print("ok", i, flush=True)
print("VOICEDONE")
