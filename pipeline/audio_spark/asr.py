import json,re,sys,os,difflib
from funasr import AutoModel
from funasr.utils.postprocess_utils import rich_transcription_postprocess
m=AutoModel(model=os.path.expanduser('~/tts/models/sensevoice'),device='cuda:0',disable_update=True)
d=json.load(open(sys.argv[1])); wd=sys.argv[2]; res={}
norm=lambda s:re.sub(r'[^一-龥a-z]','',s.lower())
for g,v in d.items():
    if g.startswith('_'):continue
    for i,(t,e) in v.items():
        r=m.generate(input=f'{wd}/{i}.wav',language='zh',use_itn=True)[0]['text']
        h=rich_transcription_postprocess(r); s=difflib.SequenceMatcher(None,norm(t),norm(h)).ratio()
        res[i]=s; print(f"{s:.2f} {i} | {t} | {h}",flush=True)
json.dump(res,open(f'{wd}/../asr.json','w'))
