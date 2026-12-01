import json,sys,os
S="~/work/ev/"
BGP={"rain":"Heavy rain falls steadily, raindrops splash in puddles, reflections ripple on the wet pavement, street lamps glow.",
 "festival":"Paper lanterns sway gently, cherry blossom petals drift down, steam rises from food stalls, fireworks burst and sparkle in the night sky, river reflections shimmer.",
 "ramen":"Night room, the computer monitors glow and flicker faintly, soft light shifts, dust motes float, plants sway slightly.",
 "cat":"Back alley at sunset: leaf shadows sway on the wall, plants sway gently, the air conditioner fan spins, clouds drift.",
 "cafe":"Cozy cafe, steam rises from coffee cups, warm light flickers softly, plants sway slightly.",
 "cardshop":"Card shop, display lights glow and twinkle softly, holographic cards shimmer, gentle ambient motion.",
 "movie":"Dark movie theater, the projector beam flickers with floating dust particles, screen light shifts softly.",
 "ferris":"The Ferris wheel turns slowly, its lights twinkle and change color, clouds drift slowly."}
CGP={"rain":"rain falls around the clear umbrella, raindrops slide down the umbrella, she blinks shyly and her hair sways slightly, puddle reflections ripple",
 "festival":"fireworks burst and flash light across her face, she blinks and smiles, hair sways in the night breeze, lanterns sway",
 "rooftop":"stars twinkle and a shooting star streaks across the sky, her long hair flows in the breeze, she blinks and smiles",
 "store":"steam rises from the oden cup, she blinks and pouts slightly, hair sways a little, neon lights flicker",
 "ramen":"steam rises from the ramen bowl, she blinks and smiles softly, monitor light flickers faintly",
 "cat":"the sleeping kitten breathes softly and its ear twitches, she blinks with a soft surprised look, hair sways slightly, sunset light shifts",
 "cafe":"ice glints in the iced coffee, she blinks slowly with a shy look, hair sways slightly, sunlight flickers through the trees outside",
 "cardshop":"the holographic card shimmers with rainbow light, she blinks and smiles happily, hair sways slightly, sunbeams flicker",
 "movie":"projector light flickers across her face, dust floats in the beam, she blinks in amazement",
 "ferris":"the sunset glows and clouds drift outside, the distant Ferris wheel lights twinkle, she smiles peacefully with closed eyes, hair sways slightly"}
NEG="变形，手部变形，手指扭曲，大幅动作，镜头移动，变脸，模糊，低质量，3D，写实，文字，字幕，裸露"
jobs=[]
for f in sorted(os.listdir(os.path.expanduser("~/cl/wan-clips/ev/bg"))):
  k=f[3:-5]
  jobs.append(dict(name=f"bg_ev_{k}",image=S+"bg/"+f,prompt="2D anime manga style background art, static camera, no people, no characters. Seamless looping animation. "+BGP.get(k,BGP["cat"]),w=1280,h=720,frames=113,loop=True,seed=9,bitrate="1600k",neg="人物，人，角色，"+NEG))
for f in sorted(os.listdir(os.path.expanduser("~/cl/wan-clips/ev/cg"))):
  k=f[3:-5]
  jobs.append(dict(name=f"cg_ev_{k}",image=S+"cg/"+f,prompt="2D anime manga style, cel shading. A girl with long black hair with orange streaks, blunt bangs and an orange square hair clip. Very light gentle motion only: "+CGP.get(k,CGP["cat"])+". Her hands and body stay still. Static camera. Seamless looping animation.",w=1280,h=720,frames=97,loop=True,seed=12,bitrate="1600k",neg=NEG))
pri=["rain","festival","rooftop","store","ramen"]
jobs.sort(key=lambda j:(next((i for i,p in enumerate(pri) if j["name"].endswith("_"+p)),9), j["name"]))
json.dump(jobs,open(os.path.expanduser("~/cl/wan-clips/jobs_ev.json"),"w"),ensure_ascii=False,indent=1); print([j["name"] for j in jobs])
