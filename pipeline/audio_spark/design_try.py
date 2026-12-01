"""试几种声线描述，每种念同样两句，给用户挑。python design_try.py out_dir"""
import os, sys, torch, soundfile as sf
from qwen_tts import Qwen3TTSModel
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
P = {
    "A": "十七八岁的高中女生，声音清亮干净，中音区，不奶不嗲，带少女的清爽感和一点冷淡的傲娇，咬字利落，语气自信。",
    "B": "十九岁左右的年轻女性，音色清透略带磁性，中音区，成熟但仍有少女感，说话干脆利落，傲娇时语气微冷，开心时带笑意。",
    "C": "青春期美少女，声音明亮有活力，音调中等不尖，不撒娇不卖萌，像校园里很受欢迎的运动系女生，语气直率带点小骄傲。",
}
LINES = [("哼，又不是为了你。……但是这局，我赢定了。", "自信、略带傲娇地说"),
         ("……笨蛋。我喜欢你，听清楚了没有。", "害羞但故作镇定地说")]
m = Qwen3TTSModel.from_pretrained(os.path.expanduser("~/tts/models/VoiceDesign"), device_map="cuda:0",
                                  dtype=torch.bfloat16, attn_implementation="sdpa")
for k, desc in P.items():
    for s in range(2):
        for j, (t, style) in enumerate(LINES):
            torch.manual_seed(500 + s)
            w, sr = m.generate_voice_design(text=t, language="Chinese", instruct=desc + style)
            sf.write(f"{OUT}/{k}{s}_{j}.wav", w[0], sr)
    print("ok", k, flush=True)
