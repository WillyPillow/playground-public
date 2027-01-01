import numpy as np, torch, torch.nn as nn, torch.nn.functional as F, time, json, sys, pickle
torch.set_num_threads(1)
names=sorted(set(l.strip() for l in open('data/names/names.txt') if l.strip()))
rng=np.random.default_rng(7); perm=rng.permutation(len(names))
held=[names[i] for i in perm[:3000]]; rest=[names[i] for i in perm[3000:]]
val=rest[:2000]; trn=rest[2000:]
A='.abcdefghijklmnopqrstuvwxyz'; stoi={c:i for i,c in enumerate(A)}
def enc(ns,L=17):
    X=np.zeros((len(ns),L),dtype=np.int64)
    for i,n in enumerate(ns):
        for j,c in enumerate(n): X[i,j+1]=stoi[c]
    return torch.from_numpy(X), torch.tensor([len(n)+1 for n in ns])
class NM(nn.Module):
    def __init__(s,E=16,H=96):
        super().__init__(); s.e=nn.Embedding(27,E); s.g=nn.GRU(E,H,batch_first=True); s.o=nn.Linear(H,27)
    def forward(s,x): return s.o(s.g(s.e(x))[0])
def nll(net,X,Ls):
    with torch.no_grad():
        lg=net(X[:,:-1]); tg=X[:,1:]; m=torch.arange(16)[None,:]<Ls[:,None]
        return F.cross_entropy(lg[m],tg[m]).item()
def train(ns,epochs,seed=0,valset=None,log=False):
    torch.manual_seed(seed); net=NM(); X,Ls=enc(ns); opt=torch.optim.AdamW(net.parameters(),lr=4e-3,weight_decay=1e-2)
    BS=64; steps=epochs*((len(ns)+BS-1)//BS); sched=torch.optim.lr_scheduler.OneCycleLR(opt,max_lr=6e-3,total_steps=steps)
    hist=[]
    for ep in range(epochs):
        p=torch.randperm(len(ns))
        for i in range(0,len(p),BS):
            b=p[i:i+BS]; x=X[b]; lg=net(x[:,:-1]); tg=x[:,1:]; m=torch.arange(16)[None,:]<Ls[b][:,None]
            loss=F.cross_entropy(lg[m],tg[m]); opt.zero_grad(); loss.backward(); opt.step(); sched.step()
        if valset is not None:
            v=nll(net,*enc(valset)); hist.append(v)
            if log: print(ep,round(nll(net,X,Ls),4),round(v,4),flush=True)
    return net,hist
def logp(net,name):
    """exact log-probability that the model writes this name and then stops"""
    x=torch.tensor([[0]+[stoi[c] for c in name]]); 
    with torch.no_grad(): lp=F.log_softmax(net(x)[0],1)
    tg=[stoi[c] for c in name]+[0]
    return sum(lp[i,t].item() for i,t in enumerate(tg))
def sample(net,n,temp=1.0,seed=0):
    g=torch.Generator().manual_seed(seed); out=[]
    with torch.no_grad():
        x=torch.zeros(n,1,dtype=torch.long); h=None; alive=torch.ones(n,dtype=torch.bool); buf=[[] for _ in range(n)]
        for t in range(20):
            o,h=net.g(net.e(x),h); p=F.softmax(net.o(o[:,0])/temp,1); nx=torch.multinomial(p,1,generator=g)[:,0]
            for i in torch.where(alive)[0].tolist():
                if nx[i]==0: alive[i]=False
                else: buf[i].append(A[nx[i]])
            if not alive.any(): break
            x=nx[:,None]
    return [''.join(b) for b in buf]
if __name__=='__main__':
    t=time.time()
    _,hist=train(trn,24,valset=val,log=True)
    best=int(np.argmin(hist))+1; print('val curve min at epoch',best,min(hist),'final',hist[-1],time.time()-t,flush=True)
    EP=24 if hist[-1]-min(hist)<0.01 else best
    full=rest
    net,_=train(full,EP); print('retrained on',len(full),'names for',EP,'epochs; held-out nll',nll(net,*enc(held)),'train nll',nll(net,*enc(full)),flush=True)
    torch.save(net.state_dict(),'data/names.pt'); pickle.dump(dict(held=held,train=full,EP=EP),open('data/names_split.pkl','wb'))
    S=set(full); Hs=set(held)
    for T in (0.6,0.8,1.0,1.2):
        s=sample(net,100000,T,seed=1); s=[x for x in s if x]
        a=sum(x in S for x in s)/len(s); b=sum(x in Hs for x in s)/len(s)
        print(f'T={T}: in-train {a:.4f} held-out-real {b:.4f} new {1-a-b:.4f} unique {len(set(s))} distinct held-out hit {len(set(s)&Hs)} distinct train hit {len(set(s)&S)}',flush=True)
    print(sample(net,30,1.0,seed=5))
    print('time',time.time()-t)
