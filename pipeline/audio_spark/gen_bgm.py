"""ACE-Step 1.5 生成循环 BGM（纯音乐）。在 ~/tts/ACE-Step-1.5 下运行：python ../gen_bgm.py out_dir"""
import os, sys
from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import GenerationParams, GenerationConfig, generate_music

OUT = os.path.abspath(sys.argv[1]); os.makedirs(OUT, exist_ok=True)
root = os.path.expanduser("~/tts/ACE-Step-1.5")
dit = AceStepHandler(); dit.initialize_service(project_root=root, config_path="acestep-v15-turbo", device="cuda")
lm = LLMHandler(); lm.initialize(checkpoint_dir=f"{root}/checkpoints", lm_model_path="acestep-5Hz-lm-1.7B", backend="pt", device="cuda")

TRACKS = {
    "battle": dict(caption="instrumental anime fighting game battle theme, energetic J-pop rock, driving drums, distorted electric guitar riffs, "
                           "bright synth lead, sparkling bells, intense and fun, card battle, loopable, no vocals",
                   bpm=160, keyscale="E minor", duration=75),
    "daily": dict(caption="instrumental anime slice of life theme, cute and warm, light acoustic guitar, soft piano, glockenspiel, "
                          "gentle claps and shaker, cozy romantic comedy, relaxing, loopable, no vocals",
                  bpm=100, keyscale="F Major", duration=75),
}
for name, t in TRACKS.items():
    p = GenerationParams(caption=t["caption"], lyrics="[Instrumental]", instrumental=True, bpm=t["bpm"],
                         keyscale=t["keyscale"], timesignature="4", duration=t["duration"], inference_steps=8, thinking=True)
    c = GenerationConfig(batch_size=3, audio_format="wav", seeds=[11, 22, 33])
    r = generate_music(dit, lm, p, c, save_dir=f"{OUT}/{name}")
    print(name, r.success, r.error if not r.success else [a["path"] for a in r.audios], flush=True)
print("BGMDONE")
