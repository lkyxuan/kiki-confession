# compose 16:9 skill start frames: card art on the right, Kiki (battle_attack, facing right) on the left
from PIL import Image, ImageFilter, ImageEnhance
import os
S=os.path.expanduser("~/work/src/"); O=S+"skill/"; os.makedirs(O,exist_ok=True)
kiki=Image.open(S+"kiki/battle_attack.webp").convert("RGBA")
kiki=kiki.crop((0,0,kiki.width,int(kiki.height*0.62)))  # head to upper thigh only
kh=980; kiki=kiki.resize((round(kiki.width*kh/kiki.height),kh),Image.LANCZOS)
for suit in ["zhiqiu","aojiao","sajiao"]:
  for n in range(1,6):
    card=Image.open(S+f"cards/{suit}_{n}.webp").convert("RGB")
    bg=card.resize((1280,960),Image.LANCZOS).crop((0,120,1280,840)).filter(ImageFilter.GaussianBlur(18))
    bg=ImageEnhance.Brightness(bg).enhance(0.9)
    fg=card.resize((800,600),Image.LANCZOS)
    bg.paste(fg,(470,60))
    bg=bg.convert("RGBA"); bg.alpha_composite(kiki,(-60,-40))
    bg.convert("RGB").save(O+f"{suit}_{n}.png")
print("ok")
