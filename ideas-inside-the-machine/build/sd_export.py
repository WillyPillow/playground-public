# Turn the recorded Stable Diffusion runs into the files exhibit 5B loads: one strip of in-between frames per run,
# the finished picture, a thumbnail, the blend pictures, and a small manifest.
import sys, os, json, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from sdlib import *
from PIL import Image
OUT='/home/user/ai-ideas-demo/build/data/sd_out/'; SITE='/home/user/ai-ideas-demo/site/'
cfg=json.load(open('/home/user/ai-ideas-demo/build/sd_pick.json'))      # which requests and pairs go on the page, with their short labels
threads=int(sys.argv[1]) if len(sys.argv)>1 else 4
only=sys.argv[2] if len(sys.argv)>2 else None                           # e.g. "0_1" to do a single run
os.makedirs(SITE+'sd',exist_ok=True); pipe=None
plan={'prompts':None}
if os.path.exists(OUT+'plan.json'): plan=json.load(open(OUT+'plan.json'))
STEPS=14; SEEDS=[1,2,3]
STOPS=cfg['stops']                                                      # which steps' canvases the slider shows before the finished picture
man={'model':'Stable Diffusion v1.4','steps':STEPS,'frames':STOPS+[STEPS],'seeds':SEEDS,'size':512,'guidance':7.5,'prompts':[],'pairs':[],'levels':7,
     'params':{'unet':859520964,'vae':83653863,'text':123060480}}
for i,P in enumerate(cfg['prompts']):
    pi=P['src']; man['prompts'].append({'label':P['label'],'text':P['text']})
    for s in SEEDS:
        if only and only!=f'{pi}_{s}': continue
        f=f'{OUT}seq_{pi}_{s}'
        if not os.path.exists(f+'.png'): print('missing',f); continue
        strip=f'{OUT}strip_{pi}_{s}_{"-".join(map(str,STOPS))}.png'
        if not os.path.exists(strip):
            if pipe is None: pipe=load(threads)
            d=torch.load(f+'.pt',weights_only=False); assert d['prompt']==P['text'],(d['prompt'],P['text'])
            im=Image.new('RGB',(256*len(STOPS),256)); gm=Image.new('RGB',(256*len(STOPS),256)); kept={k[0]:k for k in d['kept']}
            for k,step in enumerate(STOPS):
                im.paste(decode(pipe,kept[step][1].float()).resize((256,256),Image.LANCZOS),(256*k,0)); gm.paste(decode(pipe,kept[step][2].float()).resize((256,256),Image.LANCZOS),(256*k,0))
            gm.save(strip.replace('strip_','guess_')); im.save(strip); print('decoded',pi,s,flush=True)
        Image.open(strip).save(f'{SITE}sd/s{i}_{s}.webp',quality=58,method=6); Image.open(strip.replace('strip_','guess_')).save(f'{SITE}sd/g{i}_{s}.webp',quality=72,method=6)
        fin=Image.open(f+'.png'); fin.save(f'{SITE}sd/f{i}_{s}.webp',quality=82,method=6); fin.resize((192,192),Image.LANCZOS).save(f'{SITE}sd/t{i}_{s}.webp',quality=78,method=6)
for q,M in enumerate(cfg['pairs']):
    man['pairs'].append({'a':M['a'],'b':M['b'],'ta':M['ta'],'tb':M['tb'],'w':[fr[0] for fr in M['frames']],'note':M.get('note','')})
    assert len(M['frames'])==7
    for l,(w,src) in enumerate(M['frames']):
        f=OUT+src
        if os.path.exists(f): Image.open(f).resize((384,384),Image.LANCZOS).save(f'{SITE}sd/m{q}_{l}.webp',quality=80,method=6)
        elif not only: print('missing',f)
json.dump(man,open(SITE+'sd.json','w'),separators=(',',':'))
tot=sum(os.path.getsize(SITE+'sd/'+x) for x in os.listdir(SITE+'sd')); print('files',len(os.listdir(SITE+'sd')),'bytes',tot)
