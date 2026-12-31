import sys, time, torch, numpy as np
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from othlib import *
torch.set_num_threads(4)
m=OthelloGPT()
for swap in (False,True):
    t=time.time(); G=full_games(60,seed=1,swap=swap)
    toks=torch.tensor([[TOK[sq] for sq in g[0][:59]] for g in G])
    with torch.no_grad(): lg,res=m.forward(toks)
    top=lg.argmax(-1).numpy(); ok=n=0; mass=[]
    pr=lg.softmax(-1).numpy()
    for gi,g in enumerate(G):
        for t_ in range(59):
            legal=g[3][t_]
            if not legal: continue
            n+=1; ok+=(top[gi,t_]>0 and STOI[top[gi,t_]-1] in legal); mass.append(sum(pr[gi,t_,TOK[sq]] for sq in legal))
    print('swap',swap,'top-1 legal',ok/n,'of',n,'mean prob mass on legal moves',float(np.mean(mass)),'time',round(time.time()-t,1),flush=True)
