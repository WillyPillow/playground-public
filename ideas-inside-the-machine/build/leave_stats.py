# Exhibit 5F, second part: measure the leave-some-out models trained by leave_names.py and write site/leave.json.
# Each variant is stored as its difference from the 5D model in half precision, and every number below is measured on
# the 5D model plus that rounded difference, which is exactly what the browser rebuilds.
#   python3 -I leave_stats.py        (run from the build folder)
import sys; sys.path.insert(0,'/home/user/ai-ideas-demo/build')
import json, base64, math, os, itertools, numpy as np, torch, torch.nn.functional as F
from train_names import NM, A as ALPHA, enc, nll
from twin_names import D
from leave_names import scrambled, dropped
TAGS=('s0','s1','s2','s3','s4','k10','k100','k1000','k10000','swap','w1','w2','w3','w4','shuf'); LIVE=('s0','k1000','swap','shuf'); NPAIR=50000
KEYS=(('e','e.weight'),('wih','g.weight_ih_l0'),('whh','g.weight_hh_l0'),('bih','g.bias_ih_l0'),('bhh','g.bias_hh_l0'),('ow','o.weight'),('ob','o.bias'))
order,sp=scrambled(); held=sp['held']; S=set(sp['train'])
base_sd=torch.load(D+'names.pt',weights_only=True); base=NM(); base.load_state_dict(base_sd); base.eval()
def rebuild(tag):
    sd=torch.load(f'{D}leave/{tag}.pt',weights_only=True); packed={}; out={}; big=0.0
    for short,k in KEYS:
        b=base_sd[k].numpy(); d16=(sd[k].numpy().astype(np.float64)-b.astype(np.float64)).astype('<f2'); big=max(big,float(np.abs(d16).max()))
        out[k]=torch.from_numpy((b.astype(np.float64)+d16.astype(np.float64)).astype(np.float32)); packed[short]=base64.b64encode(d16.tobytes()).decode()
    net=NM(); net.load_state_dict(out); net.eval(); return net,packed,big
@torch.no_grad()
def logps(net,names):
    X,Ls=enc(names); lp=F.log_softmax(net(X[:,:-1]),2); tg=X[:,1:]; m=(torch.arange(16)[None,:]<Ls[:,None])
    return (lp.gather(2,tg[:,:,None])[:,:,0]*m).sum(1).double().numpy()
@torch.no_grad()
def twin_sample(nets,n,seed):
    """the shared-dice draw of twin_stats.py: one random bonus per option per letter, the same for every model"""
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
def edit1(x,y):
    """the two names are one letter apart: one letter changed, added or dropped"""
    if abs(len(x)-len(y))>1: return False
    i=0
    while i<min(len(x),len(y)) and x[i]==y[i]: i+=1
    return x[i+1:]==y[i+1:] if len(x)==len(y) else (x[i+1:]==y[i:] if len(x)>len(y) else x[i:]==y[i+1:])
runs=[]; live={}; q0=logps(base,held)
for tag in TAGS:
    net,packed,big=rebuild(tag); drop=dropped(tag,order); ds=set(drop)
    sa,sb=twin_sample((base,net),NPAIR,seed=5)
    d=np.abs(logps(net,held)-q0)
    pre=float(np.mean([sum(1 for _ in itertools.takewhile(lambda p:p[0]==p[1],zip(x,y)))/max(len(x),len(y)) for x,y in zip(sa,sb)]))
    off=[(x,y) for x,y in zip(sa,sb) if x!=y]; near=sum(1 for x,y in off if edit1(x,y))
    r=dict(tag=tag,k=len(drop),pairs=NPAIR,same=sum(x==y for x,y in zip(sa,sb))/NPAIR,prefix=pre,start2=sum(x[:2]==y[:2] and len(x)>1 and len(y)>1 for x,y in zip(sa,sb))/NPAIR,near=near/NPAIR,
      heldShift=float(math.exp(np.median(d))-1),heldShift90=float(math.exp(np.quantile(d,0.9))-1),heldNll=nll(net,*enc(held)),maxDialGap=big,
      ex=[[x,y] for x,y in list(zip(sa,sb))[:10]])
    if drop:
        a,b=logps(base,drop),logps(net,drop)
        inn=[(x,y) for x,y in zip(sa,sb) if x in ds]; out_=[(x,y) for x,y in zip(sa,sb) if x not in ds]
        r.update(nIn=len(inn),keptIn=sum(x==y for x,y in inn)/max(1,len(inn)),keptOut=sum(x==y for x,y in out_)/len(out_),
          names=drop[:5],ownDrop=float(math.exp(np.median(a-b))),ownBefore=float(math.exp(np.median(a))),ownAfter=float(math.exp(np.median(b))),
          wroteBefore=sum(x in ds for x in sa)/NPAIR,wroteAfter=sum(x in ds for x in sb)/NPAIR)
    runs.append(r); print({k:(float('%.4g'%v) if isinstance(v,float) else v) for k,v in r.items() if k!='ex'},flush=True); print('  ',[p for p in r['ex'] if p[0]!=p[1]][:6],flush=True)
    if tag in LIVE: live[tag]=dict(w=packed,check=float(logps(net,['eleanor'])[0]),own=float(logps(net,[order[0]])[0]))
out=dict(runs=runs,live=live,liveOrder=list(LIVE),checkName='eleanor',checkBase=float(logps(base,['eleanor'])[0]),order5=order[:5],shufSeed=777,nTrain=len(sp['train']),
  ownBase=float(logps(base,[order[0]])[0]))
json.dump(out,open('/home/user/ai-ideas-demo/site/leave.json','w'),separators=(',',':')); print(os.path.getsize('/home/user/ai-ideas-demo/site/leave.json'))
