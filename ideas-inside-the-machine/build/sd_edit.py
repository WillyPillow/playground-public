# One phrase of the request changed, everything else held: same static, same settings as exhibit 5B.
# mode "plain": each request runs start to finish. mode "swap": the first SWAP steps use the base request (variant 0), so the
# layout is already settled, and the remaining steps use the changed request.
import sys, os, time, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from sdlib import *
OUT='/home/user/ai-ideas-demo/build/data/sd_out/'
SCENES=[('a photograph of a wooden cabin by a lake',['at noon','at sunset','at night','in thick fog','in deep snow','in autumn']),
        ('a photograph of a street in an old town',['at noon','at sunset','at night','in thick fog','in deep snow','in heavy rain']),
        ('a photograph of a lighthouse on a cliff',['at noon','at sunset','at night','in thick fog','in deep snow','in a storm'])]
si=int(sys.argv[1]); mode=sys.argv[2]; SWAP=int(sys.argv[3]) if len(sys.argv)>3 else 4; SEED=int(sys.argv[4]) if len(sys.argv)>4 else 1; STEPS=14
@torch.no_grad()
def run_swap(pipe,c0,c1,seed,swap,steps=STEPS,size=512,guidance=7.5):
    g=torch.Generator().manual_seed(seed); un=embed(pipe,'')
    lat=torch.randn((1,4,size//8,size//8),generator=g)
    pipe.scheduler.set_timesteps(steps); lat=lat*pipe.scheduler.init_noise_sigma
    for i,t in enumerate(pipe.scheduler.timesteps):
        cond=c0 if i<swap else c1
        inp=pipe.scheduler.scale_model_input(torch.cat([lat,lat]),t)
        eps=pipe.unet(inp,t,encoder_hidden_states=torch.cat([un,cond])).sample
        eu,ec=eps.chunk(2); eps=eu+guidance*(ec-eu)
        lat=pipe.scheduler.step(eps,t,lat).prev_sample
    return lat
pipe=load(int(os.environ.get('THREADS','3'))); t0=time.time(); base,vs=SCENES[si]; c0=embed(pipe,f'{base} {vs[0]}')
for k,v in enumerate(vs):
    tag=f'{mode}{SWAP}' if mode=='swap' else mode
    f=f'{OUT}edit_{si}_{tag}_s{SEED}_{k}.png'
    if os.path.exists(f): continue
    if mode=='swap' and k==0: continue                      # the base picture is the plain one
    c1=embed(pipe,f'{base} {v}')
    lat=run_swap(pipe,c0,c1,SEED,SWAP) if mode=='swap' else run(pipe,c1,seed=SEED,steps=STEPS,keep=set())[1]
    decode(pipe,lat).save(f); print(round(time.time()-t0),'s',si,mode,k,v,flush=True)
print('done',flush=True)
