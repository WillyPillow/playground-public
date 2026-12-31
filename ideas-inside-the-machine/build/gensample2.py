import numpy as np, torch, torch.nn.functional as F
from genlib import *
def trunc(p,top_p):
    """Keep the most likely outcomes that together hold top_p of the probability; drop the rest and renormalise."""
    if top_p>=1: return p
    sp,si=p.sort(1,descending=True); keep=(sp.cumsum(1)-sp)<top_p
    out=torch.zeros_like(p).scatter(1,si,sp*keep); return out/out.sum(1,keepdim=True)
def sample2(net,cls,temp=0.7,top_p=1.0,seed=0,T=96):
    g=torch.Generator().manual_seed(seed); B=len(cls)
    with torch.no_grad():
        c=net.ec(cls); xt=torch.full((B,),BOS); yt=torch.full((B,),YNONE); st=None
        XS=torch.full((B,T+1),END); YS=torch.zeros((B,T+1),dtype=torch.long); alive=torch.ones(B,dtype=torch.bool)
        for t in range(T+1):
            o,st=net.step(xt,yt,c,st)
            lx=net.hx(o)/temp
            if t==0: lx[:,:Q]=-1e9; lx[:,END]=-1e9
            if t==T: lx[:,:END]=-1e9
            x=torch.multinomial(trunc(F.softmax(lx,1),top_p),1,generator=g)[:,0]
            ly=net.hy(F.relu(net.a(o)+net.ux(x)))/temp
            y=torch.multinomial(trunc(F.softmax(ly,1),top_p),1,generator=g)[:,0]
            x=torch.where(alive,x,torch.full_like(x,END)); XS[:,t]=x; YS[:,t]=y
            alive=alive&(x!=END)
            if not alive.any(): break
            xt=torch.where(x==END,torch.full_like(x,BOS),x); yt=torch.where(x==END,torch.full_like(y,YNONE),y)
    return XS.numpy(),YS.numpy()
