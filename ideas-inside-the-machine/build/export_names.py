import json, base64, pickle, collections, numpy as np, torch
from train_names import *
sp=pickle.load(open('data/names_split.pkl','rb')); full=sp['train']; held=sp['held']
net=NM(); net.load_state_dict(torch.load('data/names.pt')); net.eval()
b=lambda t: base64.b64encode(t.detach().numpy().astype('<f4').tobytes()).decode()
S=set(full); Hs=set(held); stats={}
for T in (0.6,1.0,1.2):
    s=[x for x in sample(net,100000,T,seed=1) if x]
    a=sum(x in S for x in s); h=sum(x in Hs for x in s)
    stats[str(T)]=dict(n=len(s),inTrain=a/len(s),held=h/len(s),new=1-(a+h)/len(s),distinctHeld=len(set(s)&Hs),distinctTrain=len(set(s)&S),distinctNew=len(set(s)-S-Hs))
    if T==1.0:
        cnt=collections.Counter(s)
        topShared=[w for w,_ in cnt.most_common() if w in S][:8]
        heldEx=[w for w,_ in cnt.most_common() if w in Hs][:12]
        newEx=[w for w,_ in cnt.most_common() if w not in S and w not in Hs][:8]
        lens=dict(train=float(np.mean([len(x) for x in s if x in S])),new=float(np.mean([len(x) for x in s if x not in S and x not in Hs])))
    print(T,stats[str(T)])
print(topShared,heldEx,newEx,lens)
dup=json.load(open('data/dup_names.json'))
out=dict(H=96,E=16,nTrain=len(full),nHeld=len(held),
  w=dict(e=b(net.e.weight),wih=b(net.g.weight_ih_l0),whh=b(net.g.weight_hh_l0),bih=b(net.g.bias_ih_l0),bhh=b(net.g.bias_hh_l0),ow=b(net.o.weight),ob=b(net.o.bias)),
  train=' '.join(full),held=' '.join(held),stats=stats,topShared=topShared,heldExamples=heldEx,newExamples=newEx,lens=lens,
  dup=dict(name=dup['name'],runs=[dict(n=r['n'],p=r['p']) for r in dup['runs']]),
  check=dict(name='eleanor',logp=logp(net,'eleanor'),inTrain='eleanor' in S,inHeld='eleanor' in Hs),
  params=sum(p.numel() for p in net.parameters()))
json.dump(out,open('../full/names.json','w'),separators=(',',':'))
import os; print(os.path.getsize('../full/names.json'),out['params'],out['check'])
for w in ['emma','olivia','sophia','zorvenquil','claude','anthropic','xzq','maria','eleanor','jonathan']: print(w, w in S, w in Hs, np.exp(logp(net,w)))
