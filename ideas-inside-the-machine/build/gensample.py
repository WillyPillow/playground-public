import numpy as np, torch, torch.nn.functional as F
from genlib import *
def sample(net,cls,temp=0.9,seed=0,T=96,cvec=None):
    """cls: LongTensor [B]. Returns list of drawings as list of strokes [[xs],[ys]] in 0..255 coords, plus token arrays."""
    g=torch.Generator().manual_seed(seed); B=len(cls)
    with torch.no_grad():
        c=net.ec(cls) if cvec is None else cvec
        xt=torch.full((B,),BOS); yt=torch.full((B,),YNONE); h=None
        XS=torch.full((B,T+1),END); YS=torch.zeros((B,T+1),dtype=torch.long); alive=torch.ones(B,dtype=torch.bool)
        for t in range(T+1):
            o,h=net.gru(torch.cat([net.ex(xt)+net.ey(yt),c],1)[:,None,:],h); o=o[:,0]
            lx=net.hx(o)/temp
            if t==0: lx[:,:Q]=-1e9; lx[:,END]=-1e9        # the first point always starts a stroke
            if t==T: lx[:,:END]=-1e9
            x=torch.multinomial(F.softmax(lx,1),1,generator=g)[:,0]
            ly=net.hy(F.relu(net.a(o)+net.ux(x)))/temp
            y=torch.multinomial(F.softmax(ly,1),1,generator=g)[:,0]
            x=torch.where(alive,x,torch.full_like(x,END)); XS[:,t]=x; YS[:,t]=y
            alive=alive&(x!=END)
            if not alive.any(): break
            xt=torch.where(x==END,torch.full_like(x,BOS),x); yt=torch.where(x==END,torch.full_like(y,YNONE),y)
    return XS.numpy(),YS.numpy()
def to_strokes(xs,ys):
    out=[]
    for x,y in zip(xs,ys):
        if x==END: break
        if x>=Q or not out: out.append([[],[]])
        out[-1][0].append(int(x%Q)*4+2); out[-1][1].append(int(y)*4+2)
    return out
