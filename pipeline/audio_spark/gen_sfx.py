"""Stable Audio Open 1.0 生成音效候选。python gen_sfx.py out_dir
每个音效生成 N 个候选（不同种子），后处理挑能量最集中的那个。
"""
import os, sys, torch, soundfile as sf
from diffusers import StableAudioPipeline

OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
pipe = StableAudioPipeline.from_pretrained(os.path.expanduser("~/tts/models/sao"), torch_dtype=torch.float32).to("cuda")
# diffusers 0.39 自带的 CosineDPMSolver 在这台机器上（torchsde 噪声）出 NaN / 无限递归。
# 换成确定性的 EDM DPM-Solver，但时间步要按 Stable Audio 的余弦定义 atan(sigma)*2/pi 传给模型，否则模型收不到正确的噪声水平、只会出种子噪声。
import math
from diffusers import EDMDPMSolverMultistepScheduler
class SAOScheduler(EDMDPMSolverMultistepScheduler):
    def precondition_noise(self, sigma):
        if not isinstance(sigma, torch.Tensor): sigma = torch.tensor([sigma])
        return sigma.atan() / math.pi * 2
pipe.scheduler = SAOScheduler(sigma_min=0.3, sigma_max=500, sigma_data=1.0, sigma_schedule="exponential",
                              prediction_type="v_prediction", solver_order=2, final_sigmas_type="zero")
NEG = "low quality, muffled, noise, hiss, speech, voice, vocals, music, reverb tail, distortion"
# name: (prompt, seconds)
SFX = {
    "hit_zhi":    ("anime fighting game punch impact, punchy fiery hit with a bright flame burst, heavy low thump, crisp transient, game sound effect", 1.0),
    "hit_ao":     ("anime fighting game ice magic hit, sharp crystalline ice shatter impact, cold glassy sparkle, crisp, game sound effect", 1.2),
    "hit_sa":     ("anime magical girl cute heart attack hit, bouncy sparkly pop impact with twinkling chime, kawaii, game sound effect", 1.2),
    "hit_heavy":  ("anime fighting game super heavy critical hit, massive bass boom impact with crack, slow motion smash, game sound effect", 1.6),
    "card_throw": ("fast card throw whoosh, paper card flicked through air with sharp swish, game sound effect", 0.6),
    "card_draw":  ("single playing card sliding out of a deck, quick crisp paper slide, game sound effect", 0.5),
    "card_flip":  ("playing card flip snap, crisp paper flick, game sound effect", 0.4),
    "whoosh":     ("anime dash whoosh, fast energy swoosh passing by, game sound effect", 0.8),
    "ko":         ("anime fighting game K.O. finishing blow, huge explosive impact with echoing boom and glass shatter, dramatic, game sound effect", 3.0),
    "five":       ("anime combo finisher, five rapid magical hits building into a sparkling explosion, energetic, game sound effect", 2.5),
    "legend":     ("epic anime ultimate skill activation, rising magical charge with choir-like shimmer then massive radiant explosion, game sound effect", 4.0),
    "win":        ("short bright victory fanfare jingle, anime game win, cheerful brass and sparkling synth, 3 seconds", 3.5),
    "lose":       ("short sad defeat jingle, anime game lose, descending soft piano and synth, 3 seconds", 3.5),
    "ui_click":   ("soft cute UI button click, short bubbly pop, mobile game interface sound", 0.3),
    "ui_confirm": ("bright cute UI confirm chime, two-note sparkle, mobile game interface sound", 0.7),
    "event_chime": ("bright magical notification chime, sparkling ascending bells, anime game event popup, short", 1.5),
    "cg_reveal":  ("dreamy romantic reveal shimmer, soft harp glissando with twinkling sparkles and warm swell, anime visual novel CG reveal", 3.5),
    "ui_tick":    ("short digital tick blip, game countdown tick, crisp", 0.25),
}
N = int(os.getenv("N", 4))
only = sys.argv[2:] or list(SFX)
for name in only:
    prompt, sec = SFX[name]
    for k in range(N):
        p = f"{OUT}/{name}__{k}.wav"
        if os.path.exists(p): continue
        g = torch.Generator("cuda").manual_seed(100 + k)
        a = pipe(prompt, negative_prompt=NEG, num_inference_steps=int(os.getenv("STEPS", 50)), audio_end_in_s=max(1.0, sec),
                 num_waveforms_per_prompt=1, generator=g).audios[0]
        sf.write(p, a.T.float().cpu().numpy(), pipe.vae.sampling_rate); print("ok", p, flush=True)
print("SFXDONE")
