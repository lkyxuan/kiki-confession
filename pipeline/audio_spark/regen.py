import json,re,os,sys,difflib,torch,soundfile as sf
OUTD=os.getenv("OUTD","out")
sys.argv=[sys.argv[0],'lines.json',OUTD,'--design-only']  # reuse EMO from gen_voice without running
src=open('gen_voice.py').read().split('kw = dict')[0].replace('LINES, OUT = sys.argv[1], sys.argv[2]','LINES,OUT="lines.json",OUTD')
exec(src)
from funasr import AutoModel
from funasr.utils.postprocess_utils import rich_transcription_postprocess
asr=AutoModel(model=os.path.expanduser('~/tts/models/sensevoice'),device='cuda:0',disable_update=True)
norm=lambda s:re.sub(r'[^一-龥a-z]','',s.lower())
score=lambda t,f:difflib.SequenceMatcher(None,norm(t),norm(rich_transcription_postprocess(asr.generate(input=f,language='zh',use_itn=True)[0]['text']))).ratio()
clone=Qwen3TTSModel.from_pretrained(f"{M}/Base",device_map="cuda:0",dtype=torch.bfloat16,attn_implementation="sdpa")
prompts={e:clone.create_voice_clone_prompt(ref_audio=f"{OUTD}/ref/{e}.wav",ref_text=(open(f"{OUTD}/ref/{e}.txt").read().strip() if os.path.exists(f"{OUTD}/ref/{e}.txt") else EMO[e][1])) for e in EMO}
d=json.load(open('lines.json')); items={i:(t,e) for g,v in d.items() if not g.startswith('_') for i,(t,e) in v.items()}
res=json.load(open(f'{OUTD}/asr.json')); TH=float(os.getenv('TH',0.9))
for i,s in sorted(res.items(),key=lambda x:x[1]):
    if s>=TH: continue
    t,e=items[i]; best=(s,None)
    for k in range(4):
        torch.manual_seed(100+k)
        w,sr=clone.generate_voice_clone(text=t,language="Chinese",voice_clone_prompt=prompts[e])
        f=f'{OUTD}/tmp_{i}.wav'; sf.write(f,w[0],sr); sc=score(t,f)
        if sc>best[0]: best=(sc,w[0]); sf.write(f'{OUTD}/wav/{i}.wav',w[0],sr)
        if sc>=0.99: break
    res[i]=best[0]; print(f'{i} {s:.2f} -> {best[0]:.2f}',flush=True); os.remove(f)
json.dump(res,open(f'{OUTD}/asr.json','w'))
