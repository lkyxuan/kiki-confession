import json
S="~/work/src/"
K=("2D anime manga style, cel shading, clean lineart. Kiki, a girl with very long straight black hair with orange streaks, blunt bangs, "
   "an orange square hair clip, orange eyes, black choker, orange-and-white cropped jacket. ")
SUIT={"zhiqiu":"bright red","aojiao":"icy blue","sajiao":"bubblegum pink"}
CARD={"zhiqiu":["a heart-stitched baseball","a love letter sealed with a red heart wax seal","a bouquet of red roses","a baseball bat smashing a heart baseball for a home run","a glowing red string of fate forming a heart linking two rings"],
 "aojiao":["a grumpy pouting cloud puffing air","an ice shield deflecting a small heart","a pink heart encased in ice crystal","two ice crystal hearts turning their backs to each other","a giant ice crystal heart with snowflakes and a freezing blizzard"],
 "sajiao":["fluffy cat paw mittens pressed together pleading","a teary-eyed grey kitten plushie","a happy pink teddy bear opening its arms for a hug","two cute hearts cuddling cheek to cheek","a massive explosion of pink hearts and sparkles"]}
FX=["a small burst of {c} sparkles","a {c} energy streak and speed lines","a swirling {c} aura, many sparkles and speed lines","a big {c} shockwave, radial manga speed lines and flashing light","an enormous dazzling {c} explosion of light filling the screen, radiant rays, glittering particles everywhere, manga impact frame"]
jobs=[]
for suit in SUIT:
  for n in range(1,6):
    c=SUIT[suit]
    p=(K+f"Card battle special move, the card art is {CARD[suit][n-1]}. Kiki on the left throws her card forward toward the right with an outstretched arm, "
       f"the {CARD[suit][n-1]} comes alive and flies to the right, "+FX[n-1].format(c=c)+f", {c} color theme, dynamic camera push-in. No other characters.")
    jobs.append(dict(name=f"skill_{suit}_{n}",image=S+f"skill/{suit}_{n}.png",prompt=p,w=1280,h=720,frames=57+ (8 if n>=4 else 0),seed=20+n,bitrate="1300k"))
OPP={1:"a cool white-haired boy with headphones and a black hoodie",2:"an energetic girl with long red twin tails, red track jacket and sneakers",
 3:"a brown-haired young man with glasses, sweater vest and tie, holding playing cards",4:"a gothic lolita girl with long purple hair, black frilly dress and a black lace parasol",
 5:"a muscular man with a blond buzz cut, black tank top and camouflage pants",6:"a flashy pink-haired young man in a white suit",
 7:"a girl with a long blue ponytail in a navy kendo hakama holding a bamboo sword",8:"a sleepy girl with long wavy pale mint hair, cat-ear hood and a cream knit sweater"}
SK={"zhiqiu":"confidently points forward to the lower left and fires a burst of bright red heart energy","aojiao":"crosses arms, turns her nose up, and icy blue crystals and snowflakes blast out toward the lower left","sajiao":"makes a cute pleading pose with clasped hands, and a wave of pink hearts and sparkles flows toward the lower left"}
for n,d in OPP.items():
  key="blue" if n==8 else "green"; kc="pure blue" if n==8 else "pure green"; suf="_b" if n==8 else ""
  base=f"2D anime manga style, cel shading, clean lineart. Full body {d}, three-quarter view facing toward the lower left. Plain flat {kc} background, no shadow, no floor, static camera, the character stays in the same place. "
  img=S+f"opp/full_{n:02d}.webp"
  jobs.append(dict(name=f"opp{n}_idle{suf}",image=img,prompt=base+"Idle stance, breathes gently, shifts weight slightly, hair and clothes sway, blinks. Seamless looping animation.",w=704,h=1056,out_w=720,out_h=1080,frames=65,loop=True,key=key,seed=31,bitrate="900k"))
  jobs.append(dict(name=f"opp{n}_hit{suf}",image=img,prompt=base+"Gets hit, recoils backward with a pained wince, staggers, hair flies.",w=704,h=1056,out_w=720,out_h=1080,frames=41,key=key,seed=32,bitrate="1000k"))
  jobs.append(dict(name=f"opp{n}_win{suf}",image=img,prompt=base+"Celebrates victory with a confident triumphant pose and a big grin.",w=704,h=1056,out_w=720,out_h=1080,frames=41,key=key,seed=33,bitrate="1000k"))
  for s,t in SK.items():
    jobs.append(dict(name=f"opp{n}_skill_{s}{suf}",image=img,prompt=base+"Special move: the character "+t+".",w=704,h=1056,out_w=720,out_h=1080,frames=41,key=key,seed=34,bitrate="1100k"))
json.dump(jobs,open("~/cl/wan-clips/jobs2.json","w"),ensure_ascii=False,indent=1); print(len(jobs))
