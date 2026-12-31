# Fit, for every layer, a linear read-out of the board from Othello-GPT's activations.
# For each of the 64 squares: empty / holds a disc of the player about to move ("mine") / holds the opponent's ("theirs").
import sys, time, torch, numpy as np
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from othlib import *
torch.set_num_threads(4); torch.manual_seed(0)
m=OthelloGPT(); t0=time.time()
NTR,NTE=5000,500
G=full_games(NTR+NTE,seed=100)
def labels(g):
    Y=np.zeros((59,64),dtype=np.int64)
    for t in range(59):
        b=np.array(g[1][t]); p=g[2][t]; Y[t]=np.where(b==0,0,np.where(b==p,1,2))
    return Y
Y=torch.from_numpy(np.stack([labels(g) for g in G]))              # [N,59,64]
toks=torch.tensor([[TOK[sq] for sq in g[0][:59]] for g in G])
R=[]
with torch.no_grad():
    for i in range(0,len(G),100): R.append(m.forward(toks[i:i+100])[1].half())
R=torch.cat(R,1)                                                    # [9,N,59,512]
print('activations',tuple(R.shape),round(time.time()-t0,1),'s',flush=True)
probes={}
for L in range(9):
    X=R[L,:NTR].reshape(-1,512).float(); Yt=Y[:NTR].reshape(-1,64)
    mu=X.mean(0); sd=X.std(0)+1e-6; Xn=(X-mu)/sd
    W=torch.zeros(512,64*3,requires_grad=True); b=torch.zeros(64*3,requires_grad=True)
    EP=int(sys.argv[1]) if len(sys.argv)>1 else 30
    opt=torch.optim.AdamW([W,b],lr=1e-2,weight_decay=0.0)
    steps=EP*((len(Xn)+1023)//1024); sched=torch.optim.lr_scheduler.OneCycleLR(opt,max_lr=1e-2,total_steps=steps,pct_start=0.1)
    for ep in range(EP):
        perm=torch.randperm(len(Xn))
        for i in range(0,len(perm),1024):
            idx=perm[i:i+1024]; lg=(Xn[idx]@W+b).view(-1,64,3)
            loss=torch.nn.functional.cross_entropy(lg.reshape(-1,3),Yt[idx].reshape(-1))
            opt.zero_grad(); loss.backward(); opt.step(); sched.step()
    Wr=(W.detach()/sd[:,None]); br=b.detach()-mu@Wr                # fold the standardisation into the probe
    Xte=R[L,NTR:].reshape(-1,512).float(); pred=(Xte@Wr+br).view(-1,64,3).argmax(-1); Yte=Y[NTR:].reshape(-1,64)
    acc=(pred==Yte).float().mean().item(); occ=Yte>0; acc_occ=(pred[occ]==Yte[occ]).float().mean().item()
    exact=(pred==Yte).all(1).float().mean().item()
    probes[L]=dict(W=Wr,b=br,acc=acc,acc_occ=acc_occ,exact=exact)
    print(f'after layer {L}: squares right {acc:.4f}  (occupied squares only {acc_occ:.4f})  whole board right {exact:.3f}  t {time.time()-t0:.0f}s',flush=True)
torch.save(probes,'/home/user/ai-ideas-demo/build/data/oth_probes.pt')
