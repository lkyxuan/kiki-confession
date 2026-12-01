import json
S="~/work/src2/"
K=("2D anime manga style, cel shading, clean lineart. Full body, three-quarter back view seen from behind her left shoulder, slightly high camera. A tall slender girl with long legs, about 8 heads tall, "
   "very long straight black hair with orange streaks, blunt bangs, orange square hair clip, orange-and-white cropped jacket, black shorts, black thigh-high socks, orange sneakers. She faces toward the upper right. ")
GS="Plain flat pure green background, no shadow, no floor, static camera, her feet stay in the same place, body proportions stay the same. "
G=S+"kiki/raw_greenscreen/"
def shot(name,act,end,frames=41):
    return dict(name=name,image=G+"battle3q_idle.webp",end_image=G+end,prompt=K+act+GS,w=704,h=1056,out_w=720,out_h=1080,frames=frames,key="green",seed=11,bitrate="1100k")
jobs=[dict(name="kiki_idle",image=G+"battle3q_idle.webp",prompt=K+"Idle battle stance holding a fan of cards, she breathes gently, shoulders rise and fall, her long hair and jacket sway softly, legs and feet stay still. "+GS+"Seamless looping animation.",
           w=704,h=1056,out_w=720,out_h=1080,frames=65,loop=True,key="green",seed=7,bitrate="900k"),
      shot("kiki_attack","She swings her arm forward toward the upper right and throws glowing cards, energetic attack, hair and jacket whip with the motion.","battle3q_attack.webp"),
      shot("kiki_hit","She gets hit, flinches and recoils backward, shields her face with her arm, eyes shut, hair flies.","battle3q_hit.webp"),
      shot("kiki_win","She celebrates victory, turns her head back with a big smile and raises a peace sign high, cheerful.","battle3q_win.webp",49),
      shot("kiki_lose","She loses, slowly slumps down and sits on the ground hugging her knees, sulking, cards fall around her, a small gloomy cloud appears above her.","battle3q_lose.webp",49),
      dict(name="arena_intro",image=S+"bg/manga_arena_diag.webp",prompt="2D anime manga style background art of a card-battle stadium. Cinematic slow camera push-in across the arena floor toward the upper right, crowd in the stands cheering and waving, colorful pennant flags and banners flutter in the wind, stadium spotlights sweep and flare, sparkles drift, clouds move across the blue sky. No people in the foreground.",
           w=1280,h=720,frames=89,seed=3,bitrate="2000k")]
json.dump(jobs,open("~/cl/wan-clips/jobs3.json","w"),ensure_ascii=False,indent=1);print(len(jobs))
