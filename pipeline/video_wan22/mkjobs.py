import json
S="~/work/src/"
K=("2D anime manga style, cel shading, clean lineart. A girl with very long straight black hair with orange streaks, blunt bangs, "
   "an orange square hair clip, orange eyes, small mole under her eye, silver hoop earrings, black choker, oversized orange-and-white "
   "cropped track jacket worn off the shoulders, black crop top. ")
GS="Plain flat pure green background, no shadow, no floor, static camera, the character stays in the same place. "
def loop(name,img,act,w,h,ow,oh,frames=65,key="green"):
    return dict(name=name,image=S+img,prompt=K+act+GS+"Seamless looping animation.",w=w,h=h,out_w=ow,out_h=oh,frames=frames,loop=True,key=key,seed=7,bitrate="900k")
def shot(name,img,act,end=None,frames=41,key="green"):
    j=dict(name=name,image=S+img,prompt=K+act+GS,w=704,h=1056,out_w=720,out_h=1080,frames=frames,key=key,seed=11,bitrate="1100k")
    if end: j["end_image"]=S+end
    return j
jobs=[]
jobs.append(loop("kiki_idle","g_battle_idle.webp","Full body, fighting stance holding a fan of cards, she breathes gently, shoulders rise and fall, her long hair and jacket sway softly in a light breeze, she blinks once.",704,1056,720,1080))
EX={"normal":("gen_neutral.webp","calm gentle smile, she breathes softly, tilts her head slightly, blinks, hair sways a little."),
    "happy":("src_happy.webp","bright happy smile, she giggles and bounces lightly, eyes sparkle, hair sways."),
    "shy":("gen_shy.webp","shy and blushing, she looks away and fidgets, cheeks flushed, small nervous smile, blinks."),
    "angry":("angry_check.webp","pouting and annoyed, puffed cheeks, she huffs and frowns, shoulders tense, hair bounces."),
    "sad":("gen_sad.webp","sad and teary eyed, she lowers her gaze and sniffles quietly, shoulders droop, slow breathing."),
    "smug":("gen_smug.webp","smug confident smirk, she raises an eyebrow and flips her hair slightly, playful look."),
    "nervous":("gen_nervous.webp","nervous and flustered, small sweat drop, she glances around and fidgets, quick blinks.")}
for k,(img,act) in EX.items():
    jobs.append(loop("kiki_"+k,"kiki/"+img,"Waist-up portrait, "+act,720,720,720,720))
jobs.append(shot("kiki_attack","g_battle_idle.webp","Full body. She lunges forward to the right and throws glowing cards with an outstretched arm, energetic attack, hair and jacket whip with the motion.",end="g_battle_attack.webp"))
jobs.append(shot("kiki_hit","g_battle_idle.webp","Full body. She gets hit and recoils backward to the left, winces with one eye shut, arms raised defensively, hair flies.",end="g_battle_hit.webp"))
jobs.append(shot("kiki_win","g_battle_idle.webp","Full body. She celebrates victory, hops on one leg, winks and makes a peace sign while raising her cards, cheerful.",end="g_battle_win.webp",frames=49))
jobs.append(shot("kiki_lose","g_battle_idle.webp","Full body. She loses, slumps down and sits hugging her knees, teary and sulking, cards fall to the ground, a small gloomy cloud above her.",end="g_battle_lose.webp",frames=49))
# arena intro + confession CGs (16:9 with background)
jobs.append(dict(name="arena_intro",image=S+"bg_arena.webp",prompt="2D anime manga style background art. Cinematic slow camera push-in toward the glowing card-battle arena floor, crowd in the stands cheering and waving, colorful pennant flags fluttering, stadium spotlights sweep and flare, sparkles rise from the golden star emblem, clouds drift. No people in the foreground.",w=1280,h=720,frames=81,seed=3,bitrate="2000k",shift=8.0))
CF={"zhiqiu":"She smiles warmly and reaches her open hand toward the viewer, her other hand on her chest, blushing, her long hair flows in the night breeze, shooting stars streak across the sky, city lights twinkle.",
    "aojiao":"Blushing and pouting, she looks away while holding out a glowing card toward the viewer, then glances back shyly, her long hair flows in the night breeze, shooting stars streak across the starry sky, the card sparkles.",
    "sajiao":"She leans forward with hands behind her back, smiling happily with a blush, tilts her head cutely, pink hearts float and pulse around her, hair sways in the night breeze, shooting stars streak across the sky."}
for k,act in CF.items():
    jobs.append(dict(name="confess_"+k,image=S+f"confess_{k}.webp",prompt=K+"Night rooftop confession scene, romantic. "+act+" Gentle slow camera push-in. Wholesome and tender.",w=1280,h=720,frames=113,seed=5,bitrate="2200k"))
json.dump(jobs,open("~/cl/wan-clips/jobs.json","w"),ensure_ascii=False,indent=1)
print(len(jobs))
