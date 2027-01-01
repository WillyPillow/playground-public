# Score every one of the 416,000 drawings two ways: how sure the recogniser from exhibit 2 is of the right word,
# and how predictable the current generator finds the pen path (nats per pen point).
import sys, numpy as np, torch, torch.nn.functional as F, time
from genlib import *
torch.set_num_threads(4); t0=time.time()
argv=sys.argv; sys.argv=['x']
from train_vision import Net
sys.argv=argv
X=np.load('data/qd_canon.npy'); PER=26000; N=len(X); cls=np.arange(N)//PER
cnn=Net(); cnn.load_state_dict(torch.load('data/vision.pt')); cnn.eval()
P=np.zeros(N,dtype=np.float32); TOP=np.zeros(N,dtype=np.int64)
with torch.no_grad():
    for s in range(0,N,8000):
        p=F.softmax(cnn(torch.from_numpy(X[s:s+8000].astype(np.float32)/255)[:,None]),1)
        P[s:s+8000]=p[torch.arange(len(p)),torch.from_numpy(cls[s:s+8000])].numpy(); TOP[s:s+8000]=p.argmax(1).numpy()
print('recogniser done',time.time()-t0,'acc',(TOP==cls).mean(),flush=True)
d=np.load('data/qd_tok.npz'); XT=d['XT'].astype(np.int64); XT[XT==255]=END; YT=d['YT'].astype(np.int64); LEN=d['LEN'].astype(np.int64); NP=d['NP']
net=Gen(); net.load_state_dict(torch.load('data/gen.pt')); net.eval()
NLL=np.zeros(N,dtype=np.float32); order=np.argsort(LEN)
with torch.no_grad():
    for s in range(0,N,2000):
        b=order[s:s+2000]; L=int(LEN[b].max())
        x=torch.from_numpy(XT[b,:L]); y=torch.from_numpy(YT[b,:L]); c=torch.from_numpy(cls[b])
        m=(torch.arange(L)[None,:]<torch.from_numpy(LEN[b])[:,None])
        xin=torch.cat([torch.full((len(b),1),BOS),x[:,:-1]],1); yin=torch.cat([torch.full((len(b),1),YNONE),y[:,:-1]],1)
        lx,ly=net(xin,yin,c,x)
        nx=F.cross_entropy(lx.transpose(1,2),x,reduction='none')*m; ny=F.cross_entropy(ly.transpose(1,2),y,reduction='none')*(m&(x!=END))
        NLL[b]=(nx+ny).sum(1).numpy()
print('generator done',time.time()-t0,'mean nll/pt',(NLL/LEN).mean(),flush=True)
np.savez('data/tidy_scores.npz',P=P,TOP=TOP,NLL=NLL,LEN=LEN,NP=NP)
