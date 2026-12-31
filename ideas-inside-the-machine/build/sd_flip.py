# One picture that answers two requests: request A the right way up, request B when the picture is turned.
# Method: after Geng, Park and Owens, "Visual Anagrams" (2024), carried over to Stable Diffusion's compressed space.
# At every step the model is asked what to remove twice: once for the canvas as it stands (request A), once for the
# canvas turned (request B). The second answer is turned back and the two are averaged. Nothing else is changed.
#   python3 -I sd_flip.py <pair index> <seed> [size=384] [steps=20] [view=rot180] [guidance=8]
import sys, os, time, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from sdlib import *
OUT='/home/user/ai-ideas-demo/build/data/sd_flip/'
PAIRS=[('an oil painting of a lighthouse on a cliff','an oil painting of a sleeping cat'),
       ('an oil painting of an old sailor','an oil painting of a harbour with fishing boats'),
       ('a watercolor painting of a dog','a watercolor painting of a vase of flowers'),
       ('an oil painting of a waterfall in a forest','an oil painting of a horse'),
       ('an oil painting of a snowy mountain','an oil painting of a polar bear'),
       ('an oil painting of a castle on a hill','an oil painting of an owl'),
       ('an oil painting of a sailing ship at sea','an oil painting of a teapot'),
       ('an oil painting of a red fox','an oil painting of a bowl of oranges'),
       ('an oil painting of a wooden cabin by a lake','an oil painting of a bearded man'),
       ('an oil painting of a tree in a field','an oil painting of a jellyfish')]
VIEWS={'rot180':lambda x:torch.flip(x,[2,3]),'vflip':lambda x:torch.flip(x,[2])}     # both undo themselves
@torch.no_grad()
def run_two(pipe,cA,cB,seed,steps,size,guidance,view,avoid=''):
    g=torch.Generator().manual_seed(seed); un=embed(pipe,avoid)
    lat=torch.randn((1,4,size//8,size//8),generator=g)
    pipe.scheduler.set_timesteps(steps); lat=lat*pipe.scheduler.init_noise_sigma
    for t in pipe.scheduler.timesteps:
        lv=view(lat)
        inp=pipe.scheduler.scale_model_input(torch.cat([lat,lat,lv,lv]),t)
        ua,ca,ub,cb=pipe.unet(inp,t,encoder_hidden_states=torch.cat([un,cA,un,cB])).sample.chunk(4)
        eps=0.5*((ua+guidance*(ca-ua))+view(ub+guidance*(cb-ub)))
        lat=pipe.scheduler.step(eps,t,lat).prev_sample
    return lat
# batch mode: python3 -I sd_flip.py batch <tag>   (loads the model once; every try is listed here and nowhere else)
BATCH={'b2':dict(size=512,steps=30,gd=9.0,view='rot180',avoid='picture frame, border, text, signature',
    tries=[('a painting of a waterfall in a forest','a painting of a horse',1),('a painting of a waterfall in a forest','a painting of a horse',2),
           ('a painting of a waterfall in a forest','a painting of a horse',3),('a painting of a snowy mountain','a painting of a polar bear',1),
           ('a painting of a castle on a hill','a painting of an owl',1),('a painting of a tree in a field','a painting of a jellyfish',1),
           ('a painting of an old sailor','a painting of a harbour with fishing boats',1),('a painting of a snowy mountain','a painting of a polar bear',2)])}
if __name__=='__main__' and sys.argv[1]=='batch':
    tag=sys.argv[2]; B=BATCH[tag]; os.makedirs(OUT,exist_ok=True); pipe=load(int(os.environ.get('THREADS','3'))); t0=time.time()
    for k,(a,b,seed) in enumerate(B['tries']):
        f=f'{OUT}{tag}_{k}.png'
        if os.path.exists(f): continue
        lat=run_two(pipe,embed(pipe,a),embed(pipe,b),seed,B['steps'],B['size'],B['gd'],VIEWS[B['view']],B['avoid'])
        decode(pipe,lat).save(f); print(round(time.time()-t0),'s',f,'|',a,'|',b,'| seed',seed,flush=True)
    print('done',flush=True); sys.exit()
if __name__=='__main__':
    pi=int(sys.argv[1]); seed=int(sys.argv[2]); size=int(sys.argv[3]) if len(sys.argv)>3 else 384
    steps=int(sys.argv[4]) if len(sys.argv)>4 else 20; vn=sys.argv[5] if len(sys.argv)>5 else 'rot180'; gd=float(sys.argv[6]) if len(sys.argv)>6 else 8.0
    os.makedirs(OUT,exist_ok=True); f=f'{OUT}p{pi}_s{seed}_{size}_{steps}_{vn}.png'
    if os.path.exists(f): print('have',f); sys.exit()
    pipe=load(int(os.environ.get('THREADS','4'))); t0=time.time(); a,b=PAIRS[pi]
    lat=run_two(pipe,embed(pipe,a),embed(pipe,b),seed,steps,size,gd,VIEWS[vn])
    decode(pipe,lat).save(f); print(round(time.time()-t0),'s',f,'|',a,'|',b,flush=True)
