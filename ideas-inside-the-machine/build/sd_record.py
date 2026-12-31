# Record Stable Diffusion v1.4 for exhibit 5B: every request from three different starting statics (all intermediate states kept),
# then blends between pairs of requests. 512 x 512, 14 steps of DPM-Solver++, guidance 7.5.
import sys, os, json, time, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from sdlib import *
OUT='/home/user/ai-ideas-demo/build/data/sd_out/'; STEPS=14; KEEP=None; SEEDS=[1,2,3]
PROMPTS=['a watercolour painting of a lighthouse on a cliff at dawn','a photograph of a red fox sitting in the snow','an oil painting of a bowl of lemons on a blue tablecloth',
 'a storybook illustration of a cosy cottage in a forest','a hot air balloon over mountains at sunset, digital art','a photograph of a sailing boat on a calm lake at sunrise','a stained glass window of a hummingbird']
PAIRS=[('a photograph of a house','a photograph of a mushroom'),('a photograph of a cat','a photograph of an owl'),('a photograph of an armchair','a photograph of an avocado'),('a photograph of a teapot','a photograph of a snail')]
LEVELS=[0,1/6,2/6,3/6,4/6,5/6,1]; PAIR_SEED=1
pipe=load(4); t0=time.time()
def log(*a): print(round(time.time()-t0),'s',*a,flush=True)
for pi,p in enumerate(PROMPTS):
    c=embed(pipe,p)
    for s in SEEDS:
        f=f'{OUT}seq_{pi}_{s}'
        if os.path.exists(f+'.pt'): continue
        kept,lat=run(pipe,c,seed=s,steps=STEPS,keep=KEEP); torch.save({'kept':kept,'final':lat,'prompt':p,'seed':s},f+'.pt'); decode(pipe,lat).save(f+'.png'); log('seq',pi,s)
for qi,(a,b) in enumerate(PAIRS):
    ca,cb=embed(pipe,a),embed(pipe,b)
    n=[len(pipe.tokenizer(x).input_ids) for x in (a,b)]; log('pair',qi,'token counts',n)
    for li,w in enumerate(LEVELS):
        f=f'{OUT}mix_{qi}_{li}'
        if os.path.exists(f+'.png'): continue
        _,lat=run(pipe,torch.lerp(ca,cb,w),seed=PAIR_SEED,steps=STEPS,keep=set()); decode(pipe,lat).save(f+'.png'); log('mix',qi,li)
json.dump({'prompts':PROMPTS,'pairs':PAIRS,'levels':LEVELS,'seeds':SEEDS,'steps':STEPS,'pair_seed':PAIR_SEED},open(OUT+'plan.json','w'))
log('done')
