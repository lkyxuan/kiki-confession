"""给全部固定剧情台词配音：Kiki 用定稿声线（out2/ref），旁白用新设计的旁白声线。
python gen_story.py story_lines.json story_out
每句录 2 遍，用 SenseVoice 核对，留念得最准的那遍。"""
import json, os, re, sys, difflib
import torch, soundfile as sf
from qwen_tts import Qwen3TTSModel
from funasr import AutoModel
from funasr.utils.postprocess_utils import rich_transcription_postprocess

LINES, OUT = sys.argv[1], sys.argv[2]
M = os.path.expanduser("~/tts/models"); KREF = "out2/ref"
os.makedirs(f"{OUT}/wav", exist_ok=True); os.makedirs(f"{OUT}/ref", exist_ok=True)
kw = dict(device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
EMO_TXT = {
    "normal": "嗯？我在听呢。你想说什么就说吧，我又不会笑你。",
    "happy": "嘿嘿，今天手感超好！我们一起赢下这一局吧！",
    "shy": "……干、干嘛突然这么看着我。我才没有脸红呢。",
    "angry": "哼！你再说一遍试试？我才不是为了你才赢的！",
    "sad": "呜……输掉了。别看我，我一会儿就好。",
    "proud": "看到了吧？这就是天才的实力，好好记住哦。",
}
ALIAS = {"neutral": "normal", "smug": "proud", "nervous": "nervous"}
NARR_DESC = "二十多岁的女性旁白，声音温柔沉稳、略低，语速平缓，像在安静地讲一个故事，带一点画面感，不夸张。"
NARR_TXT = "训练结束已经快十二点。回去的路上，街灯一盏一盏亮着，风有点凉。"

if not os.path.exists(f"{OUT}/ref/narrator.wav"):
    d = Qwen3TTSModel.from_pretrained(f"{M}/VoiceDesign", **kw)
    torch.manual_seed(42)
    w, sr = d.generate_voice_design(text=NARR_TXT, language="Chinese", instruct=NARR_DESC)
    sf.write(f"{OUT}/ref/narrator.wav", w[0], sr); del d; torch.cuda.empty_cache()

clone = Qwen3TTSModel.from_pretrained(f"{M}/Base", **kw)
def reftext(e):
    p = f"{KREF}/{e}.txt"
    return open(p).read().strip() if os.path.exists(p) else EMO_TXT[e]
P = {e: clone.create_voice_clone_prompt(ref_audio=f"{KREF}/{e}.wav", ref_text=reftext(e))
     for e in ["normal", "happy", "shy", "angry", "sad", "proud", "nervous"]}
P["narrator"] = clone.create_voice_clone_prompt(ref_audio=f"{OUT}/ref/narrator.wav", ref_text=NARR_TXT)

asr = AutoModel(model=f"{M}/sensevoice", device="cuda:0", disable_update=True)
norm = lambda s: re.sub(r'[^一-龥a-z]', '', s.lower())
def score(t, f):
    h = rich_transcription_postprocess(asr.generate(input=f, language="zh", use_itn=True)[0]["text"])
    return difflib.SequenceMatcher(None, norm(t), norm(h)).ratio()

BS = int(os.getenv("BS", 4))  # 一批几句；8 句长台词一批曾把 Spark 内存占满
data = json.load(open(LINES)); res = {}
def keyof(v):
    k = "narrator" if v["who"] == "n" else ALIAS.get(v["expr"], v["expr"])
    return k if k in P else "normal"
allit = [(h, v["text"].replace("{n}", "你"), keyof(v)) for h, v in data.items()]
todo = [x for x in allit if not os.path.exists(f"{OUT}/wav/{x[0]}.wav")]
if os.getenv("FULLCHECK"):  # 已有的也核对一遍，对不上的进第二遍重录
    for h, t, k in allit:
        if (h, t, k) not in todo: res[h] = round(score(t, f"{OUT}/wav/{h}.wav"), 3)
    todo = allit
# 第一遍：同一声线 8 句一批，批量生成快得多
for key in sorted({k for _, _, k in todo}):
    b = [(h, t) for h, t, k in todo if k == key and h not in res]
    for j in range(0, len(b), BS):
        part = b[j:j + BS]; torch.manual_seed(7)
        wavs, sr = clone.generate_voice_clone(text=[t for _, t in part], language=["Chinese"] * len(part), voice_clone_prompt=P[key] * len(part))
        for (h, t), w in zip(part, wavs):
            f = f"{OUT}/wav/{h}.wav"; sf.write(f, w, sr); res[h] = round(score(t, f), 3)
            print(f"{res[h]:.2f} {key} {t[:30]}", flush=True)
# 第二遍：识别对不上的句子单独重录几次，留最准的
for h, t, key in todo:
    if res.get(h, 1) >= 0.9: continue
    best = res[h]
    for k in range(4):
        torch.manual_seed(100 + k)
        w, sr = clone.generate_voice_clone(text=t, language="Chinese", voice_clone_prompt=P[key])
        tmp = f"{OUT}/tmp_{os.getpid()}.wav"; sf.write(tmp, w[0], sr); s = score(t, tmp)
        if s > best: best = s; os.replace(tmp, f"{OUT}/wav/{h}.wav")
        if best >= 0.95: break
    print(f"retry {res[h]:.2f} -> {best:.2f} {t[:30]}", flush=True); res[h] = round(best, 3)
json.dump(res, open(f"{OUT}/asr_{os.getpid()}.json", "w"))
print("STORYDONE")
