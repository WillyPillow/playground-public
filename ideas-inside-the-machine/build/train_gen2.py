# Retrain the drawing generator: two layers and a "where have I drawn" map, warm-started from the one-layer model.
# Same 409,600 training drawings as before; the 6,400 held-out drawings are only used to report a score.
import numpy as np, torch, torch.nn.functional as F, time, sys
from genlib2 import *
torch.manual_seed(1); np.random.seed(1); torch.set_num_threads(4)
TOK=sys.argv[4] if len(sys.argv)>4 else 'data/qd_tok.npz'; INIT=sys.argv[5] if len(sys.argv)>5 else None      # stage 2: tidied pen paths, starting from the stage 1 checkpoint
d=np.load(TOK); XT=d['XT'].astype(np.int64); XT[XT==255]=END; YT=d['YT'].astype(np.int64); LEN=d['LEN'].astype(np.int64)
PER=26000; N=len(LEN); pos=np.arange(N)%PER; cls=np.arange(N)//PER
tr=np.where(pos<PER-400)[0]; te=np.where(pos>=PER-400)[0]
MIN=float(sys.argv[1]) if len(sys.argv)>1 else 60.0; PEAK=float(sys.argv[2]) if len(sys.argv)>2 else 2e-3; OUT=sys.argv[3] if len(sys.argv)>3 else 'data/gen2.pt'
BS=256
net=Gen2()
if INIT: net.load_state_dict(torch.load(INIT))
else: net.warm_start(torch.load('data/gen.pt'))
print(sum(p.numel() for p in net.parameters()),'params',flush=True)
def loss_of(b):
    L=int(LEN[b].max()); x=torch.from_numpy(XT[b,:L]); y=torch.from_numpy(YT[b,:L]); c=torch.from_numpy(cls[b])
    m=(torch.arange(L)[None,:]<torch.from_numpy(LEN[b])[:,None]); xin,yin,cvin=batch_inputs(x,y)
    lx,ly=net(xin,yin,cvin,c,x); my=m&(x!=END)
    return F.cross_entropy(lx[m],x[m],reduction='sum')+F.cross_entropy(ly[my],y[my],reduction='sum'),m.sum()
def heldout():
    net.eval(); tot=0.0; n=0; o=te[np.argsort(LEN[te])]
    with torch.no_grad():
        for s in range(0,len(o),800): l,k=loss_of(o[s:s+800]); tot+=l.item(); n+=k.item()
    net.train(); return tot/n
print('held-out nats per point at start:',round(heldout(),4),flush=True)
opt=torch.optim.AdamW(net.parameters(),lr=PEAK,weight_decay=1e-5)
def batches():
    perm=np.random.permutation(tr); chunks=[perm[i:i+BS*50] for i in range(0,len(perm),BS*50)]
    for ch in chunks:
        ch=ch[np.argsort(LEN[ch])]; bl=[ch[i:i+BS] for i in range(0,len(ch),BS)]; np.random.shuffle(bl)
        for b in bl: yield b
t0=time.time(); step=0; ema=None; done=False; ep=0
while not done:
    for b in batches():
        frac=(time.time()-t0)/(MIN*60)
        lr=PEAK*min(1,(step+1)/(100 if INIT else 300))*(0.5*(1+np.cos(np.pi*min(frac,1))))+1e-5
        for g in opt.param_groups: g['lr']=lr
        l,k=loss_of(b); loss=l/k
        opt.zero_grad(); loss.backward(); torch.nn.utils.clip_grad_norm_(net.parameters(),1.0); opt.step()
        ema=loss.item() if ema is None else 0.98*ema+0.02*loss.item(); step+=1
        if step%100==0: print(f'step {step} ep {ep} loss {ema:.4f} lr {lr:.5f} t {time.time()-t0:.0f}s',flush=True)
        if step%500==0: torch.save(net.state_dict(),OUT)
        if step%2500==0: print('held-out nats per point:',round(heldout(),4),flush=True)
        if frac>=1: done=True; break
    ep+=1
torch.save(net.state_dict(),OUT); print('held-out nats per point at end:',round(heldout(),4)); print('done',step,'steps',ep,'epochs',time.time()-t0,flush=True)
