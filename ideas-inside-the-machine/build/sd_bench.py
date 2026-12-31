import sys, time, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from sdlib import *
t0=time.time(); pipe=load(4); print('load',round(time.time()-t0,1),'s; unet params',sum(p.numel() for p in pipe.unet.parameters()),'vae',sum(p.numel() for p in pipe.vae.parameters()),'text',sum(p.numel() for p in pipe.text_encoder.parameters()),flush=True)
c=embed(pipe,'a watercolour painting of a lighthouse on a cliff at dawn')
for size,steps in ((384,12),(512,15)):
    t0=time.time(); kept,lat=run(pipe,c,seed=1,steps=steps,size=size); t1=time.time(); im=decode(pipe,lat); t2=time.time()
    im.save(f'/home/user/ai-ideas-demo/build/data/sd_out/bench_{size}.png'); print(size,steps,'steps: denoise',round(t1-t0,1),'s =',round((t1-t0)/steps,2),'s/step; decode',round(t2-t1,1),'s',flush=True)
