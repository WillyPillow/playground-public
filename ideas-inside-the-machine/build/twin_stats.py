# Exhibit 5F: measure the twins trained by twin_names.py and write site/twins.json.
# The weights are rounded to 16 bits first and every number below is measured with the rounded weights,
# so what is reported is what the copy in the browser does.
#   python3 -I twin_stats.py        (run from the build folder)
import sys; sys.path.insert(0,'/home/user/ai-ideas-demo/build')
import json, base64, math, os, numpy as np, torch, torch.nn.functional as F
from train_names import NM, A as ALPHA, stoi, enc, nll
from twin_names import halves, SIZES, D
LIVE=(30,300,3000,13247); NPAIR=50000
hA,hB,sp=halves(); held=sp['held']
KEYS=(('e','e.weight'),('wih','g.weight_ih_l0'),('whh','g.weight_hh_l0'),('bih','g.bias_ih_l0'),('bhh','g.bias_hh_l0'),('ow','o.weight'),('ob','o.bias'))
def load(tag,n):
    sd=torch.load(f'{D}twins/{tag}_{n}.pt',weights_only=True); packed={}
    for short,k in KEYS:
        w=sd[k].numpy().astype(np.float64); s=float(np.abs(w).max())/32767.0; q=np.round(w/s).astype('<i2')
        sd[k]=torch.from_numpy((q.astype(np.float64)*s).astype(np.float32)); packed[short]=dict(s=s,q=base64.b64encode(q.tobytes()).decode())
    net=NM(); net.load_state_dict(sd); net.eval(); return net,packed
@torch.no_grad()
def logps(net,names):
    X,Ls=enc(names); lp=F.log_softmax(net(X[:,:-1]),2); tg=X[:,1:]; m=(torch.arange(16)[None,:]<Ls[:,None])
    return (lp.gather(2,tg[:,:,None])[:,:,0]*m).sum(1).double().numpy()
@torch.no_grad()
def twin_sample(nets,n,seed):
    """Both twins are handed the same random numbers. At each letter every option gets the same random bonus
    (Gumbel noise) in both twins, and each twin takes the option whose own log-odds plus bonus is highest.
    That is an exact draw from each twin's own odds. A name cannot be empty or longer than 17 letters."""
    g=torch.Generator().manual_seed(seed); k=len(nets)
    x=[torch.zeros(n,1,dtype=torch.long) for _ in nets]; h=[None]*k; alive=[torch.ones(n,dtype=torch.bool) for _ in nets]; out=[[[] for _ in range(n)] for _ in nets]
    for t in range(18):
        G=-torch.log(-torch.log(torch.rand(n,27,generator=g,dtype=torch.float64).clamp_min(1e-300)))
        for j,net in enumerate(nets):
            o,h[j]=net.g(net.e(x[j]),h[j]); lg=F.log_softmax(net.o(o[:,0]).double(),1)
            if t==0: lg[:,0]=-1e30
            nx=(lg+G).argmax(1) if t<17 else torch.zeros(n,dtype=torch.long)
            for i in torch.where(alive[j])[0].tolist():
                if nx[i]==0: alive[j][i]=False
                else: out[j][i].append(ALPHA[nx[i]])
            x[j]=nx[:,None]
        if not any(a.any() for a in alive): break
    return [[''.join(b) for b in o] for o in out]
runs=[]; live={}; S_held=set(held)
for n in SIZES:
    (na,pa),(nb,pb)=load('A',n),load('B',n); la,lb=set(hA[:n]),set(hB[:n])
    sa,sb=twin_sample((na,nb),NPAIR,seed=5)
    same=[x for x,y in zip(sa,sb) if x==y]
    pre=np.mean([sum(1 for _ in __import__('itertools').takewhile(lambda p:p[0]==p[1],zip(x,y)))/max(len(x),len(y)) for x,y in zip(sa,sb)])
    qa,qb=logps(na,held),logps(nb,held); d=np.abs(qa-qb)
    r=dict(n=n,pairs=NPAIR,same=len(same)/NPAIR,start2=sum(x[:2]==y[:2] and len(x)>1 and len(y)>1 for x,y in zip(sa,sb))/NPAIR,
      ownA=sum(x in la for x in sa)/NPAIR,ownB=sum(x in lb for x in sb)/NPAIR,otherA=sum(x in lb for x in sa)/NPAIR,otherB=sum(x in la for x in sb)/NPAIR,
      sameNew=sum(x not in la and x not in lb for x in same)/NPAIR,sameNewHidden=sum(x in S_held for x in same)/NPAIR,
      prefix=float(pre),distinctA=len(set(sa)),distinctB=len(set(sb)),
      heldFactor=float(math.exp(np.median(d))),heldWithin2=float((d<math.log(2)).mean()),heldWithin10=float((d<math.log(10)).mean()),heldCorr=float(np.corrcoef(qa,qb)[0,1]),
      heldNllA=nll(na,*enc(held)),heldNllB=nll(nb,*enc(held)),ownNllA=nll(na,*enc(hA[:n])),ownNllB=nll(nb,*enc(hB[:n])),
      ex=[[x,y] for x,y in list(zip(sa,sb))[:10]])
    runs.append(r); print({k:(round(v,4) if isinstance(v,float) else v) for k,v in r.items() if k!='ex'},flush=True); print('  ',r['ex'][:8],flush=True)
    if n in LIVE: live[str(n)]=dict(A=pa,B=pb,check=dict(name='eleanor',lpA=float(logps(na,['eleanor'])[0]),lpB=float(logps(nb,['eleanor'])[0])))
out=dict(H=96,E=16,sizes=list(SIZES),live=live,runs=runs,half=len(hA),steps=sp['EP']*((13247+63)//64),checkSplit=dict(a=hA[:3],b=hB[:3],a30=hA[29],b30=hB[29]))
json.dump(out,open('/home/user/ai-ideas-demo/site/twins.json','w'),separators=(',',':')); print(os.path.getsize('/home/user/ai-ideas-demo/site/twins.json'))
