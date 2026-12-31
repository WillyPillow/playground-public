import numpy as np, torch, torch.nn.functional as F, time, sys
from genlib import *
torch.manual_seed(0); np.random.seed(0); torch.set_num_threads(3)
d=np.load('data/qd_tok.npz'); XT=d['XT']; YT=d['YT']; LEN=d['LEN'].astype(np.int64)
PER=26000; N=len(LEN); pos=np.arange(N)%PER; cls=np.arange(N)//PER
tr=np.where(pos<PER-400)[0]
XT=XT.astype(np.int64); XT[XT==255]=END
MIN=float(sys.argv[1]) if len(sys.argv)>1 else 40.0     # training budget in minutes
BS=256
net=Gen(); print(sum(p.numel() for p in net.parameters()),'params',flush=True)
opt=torch.optim.AdamW(net.parameters(),lr=3e-3,weight_decay=1e-5)
def batches():
    # bucket by length so little time is spent on padding
    perm=np.random.permutation(tr); chunks=[perm[i:i+BS*50] for i in range(0,len(perm),BS*50)]
    for ch in chunks:
        ch=ch[np.argsort(LEN[ch])]
        bl=[ch[i:i+BS] for i in range(0,len(ch),BS)]; np.random.shuffle(bl)
        for b in bl: yield b
t0=time.time(); step=0; ema=None; done=False; ep=0
while not done:
    for b in batches():
        L=int(LEN[b].max())
        x=torch.from_numpy(XT[b,:L]); y=torch.from_numpy(YT[b,:L].astype(np.int64)); c=torch.from_numpy(cls[b])
        m=(torch.arange(L)[None,:]<torch.from_numpy(LEN[b])[:,None])
        xin=torch.cat([torch.full((len(b),1),BOS),x[:,:-1]],1); yin=torch.cat([torch.full((len(b),1),YNONE),y[:,:-1]],1)
        frac=(time.time()-t0)/(MIN*60)
        lr=3e-3*min(1,step/200)*(0.5*(1+np.cos(np.pi*min(frac,1))))+1e-5
        for g in opt.param_groups: g['lr']=lr
        lx,ly=net(xin,yin,c,x)
        my=m&(x!=END)
        loss=(F.cross_entropy(lx[m],x[m],reduction='sum')+F.cross_entropy(ly[my],y[my],reduction='sum'))/m.sum()
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(),1.0); opt.step()
        ema=loss.item() if ema is None else 0.98*ema+0.02*loss.item(); step+=1
        if step%100==0: print(f'step {step} ep {ep} loss {ema:.4f} lr {lr:.5f} t {time.time()-t0:.0f}s',flush=True)
        if step%500==0: torch.save(net.state_dict(),'data/gen.pt')
        if frac>=1: done=True; break
    ep+=1
torch.save(net.state_dict(),'data/gen.pt'); print('done',step,'steps',ep,'epochs',time.time()-t0,flush=True)
