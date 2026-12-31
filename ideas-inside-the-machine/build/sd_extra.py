# Extra blend points close to where each pair flips from one idea to the other (same seed and settings as the rest).
import sys, os, time, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from sdlib import *
OUT='/home/user/ai-ideas-demo/build/data/sd_out/'
PAIRS=[('a photograph of a house','a photograph of a mushroom'),('a photograph of a cat','a photograph of an owl'),('a photograph of an armchair','a photograph of an avocado'),('a photograph of a teapot','a photograph of a snail')]
EXTRA={0:[0.56,0.61],2:[0.56,0.61],3:[0.39,0.44]}
pipe=load(4); t0=time.time()
for q,ws in EXTRA.items():
    ca,cb=embed(pipe,PAIRS[q][0]),embed(pipe,PAIRS[q][1])
    for w in ws:
        f=f'{OUT}mixx_{q}_{round(w*100)}.png'
        if os.path.exists(f): continue
        _,lat=run(pipe,torch.lerp(ca,cb,w),seed=1,steps=14,keep=set()); decode(pipe,lat).save(f); print(round(time.time()-t0),'s extra',q,w,flush=True)
print('done',flush=True)
