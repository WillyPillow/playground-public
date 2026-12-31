import numpy as np, torch, torch.nn as nn, torch.nn.functional as F, time
torch.manual_seed(0); np.random.seed(0)
torch.set_num_threads(4)
d=np.load('data/qd_raster.npz'); X=d['X']; y=d['y']
NC=16; PER=26000
idx=np.arange(len(y)); pos=idx%PER
tr=pos<PER-400; te=~tr
Xtr=torch.tensor(X[tr]).float().div(255).unsqueeze(1); ytr=torch.tensor(y[tr]).long()
Xte=torch.tensor(X[te]).float().div(255).unsqueeze(1); yte=torch.tensor(y[te]).long()
class Net(nn.Module):
    def __init__(s):
        super().__init__()
        s.c1=nn.Conv2d(1,8,5,padding=2); s.c2=nn.Conv2d(8,24,3,padding=1); s.c3=nn.Conv2d(24,48,3,padding=1); s.fc=nn.Linear(48,NC)
    def feats(s,x):
        a1=F.relu(s.c1(x)); p1=F.max_pool2d(a1,2)
        a2=F.relu(s.c2(p1)); p2=F.max_pool2d(a2,2)
        a3=F.relu(s.c3(p2)); g=a3.amax((2,3))
        return a1,a2,a3,g
    def forward(s,x):
        return s.fc(s.feats(x)[3])
if __name__=='__main__':
    net=Net(); EP=8; BS=256
    opt=torch.optim.AdamW(net.parameters(),lr=3e-3,weight_decay=1e-4)
    steps=EP*(len(ytr)//BS); sched=torch.optim.lr_scheduler.OneCycleLR(opt,max_lr=4e-3,total_steps=steps)
    t=time.time()
    for ep in range(EP):
        perm=torch.randperm(len(ytr)); net.train(); tot=0;n=0
        for i in range(0,len(perm)-BS+1,BS):
            b=perm[i:i+BS]; xb=Xtr[b]; yb=ytr[b]
            _,_,_,g=net.feats(xb); logits=net.fc(F.dropout(g,0.1,net.training))
            loss=F.cross_entropy(logits,yb)+2e-4*g.abs().mean()
            opt.zero_grad(); loss.backward(); opt.step(); sched.step(); tot+=loss.item();n+=1
        net.eval()
        with torch.no_grad(): acc=(net(Xte).argmax(1)==yte).float().mean().item()
        print(f'ep {ep} loss {tot/n:.4f} test acc {acc:.4f} t {time.time()-t:.0f}s',flush=True)
    torch.save(net.state_dict(),'data/vision.pt')
    with torch.no_grad():
        p=net(Xte).argmax(1)
        cm=np.zeros((NC,NC),int)
        for a,b in zip(yte.numpy(),p.numpy()): cm[a,b]+=1
    CL='cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
    for i,c in enumerate(CL): print(f'{c:10s} acc {cm[i,i]/cm[i].sum():.3f}  top confusion: {CL[np.argsort(-(cm[i]*(np.arange(NC)!=i)))[0]]}')
