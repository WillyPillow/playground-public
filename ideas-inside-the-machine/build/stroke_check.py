# Is the drawing model pasting parts? Check every stroke it draws against every stroke in the training set.
# A stroke is one pen-down run of grid points. "same" = the same points in the same place; "slid" = the same shape anywhere on the canvas.
# "near" = root-mean-square distance, in grid squares, to the closest training stroke after both are resampled to 12 points and centred.
# The same checks are run on strokes from fresh drawings by people (held back from training), prepared the same way.
import sys, json, time, numpy as np, torch
from genlib2 import *
torch.set_num_threads(1); t0=time.time()
def toks(f):
    d=np.load(f); X=d['XT'].astype(np.int64); X[X==255]=END; return X,d['YT'].astype(np.int64),d['LEN']
XT,YT,LEN=toks('data/qd_tok2.npz'); XO,YO,LO=toks('data/qd_tok.npz'); PER=26000
pos=np.arange(len(LEN))%PER; tr=np.where(pos<PER-400)[0]; held=np.where((pos>=PER-400)&(pos<PER-300))[0]
def strokes(xs,ys):
    out=[]; cx=[]; cy=[]
    for x,y in zip(xs,ys):
        if x==END: break
        if x>=Q and cx: out.append((cx,cy)); cx=[]; cy=[]
        cx.append(int(x)%Q); cy.append(int(y))
    if cx: out.append((cx,cy))
    return out
k_same=lambda s: bytes(s[0])+bytes(s[1])
def k_slid(s):
    mx=min(s[0]); my=min(s[1]); return bytes([v-mx for v in s[0]])+bytes([v-my for v in s[1]])
def resample(s,n=12):
    p=np.array(s,dtype=np.float64).T
    if len(p)==1: return np.zeros(2*n,dtype=np.float32)
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))]
    if d[-1]==0: return np.zeros(2*n,dtype=np.float32)
    u=np.linspace(0,d[-1],n); q=np.stack([np.interp(u,d,p[:,0]),np.interp(u,d,p[:,1])],1); q-=q.mean(0)
    return q.reshape(-1).astype(np.float32)
SAME=set(); SLID=set(); VEC=[]; ntr=0
for X,Y in ((XT,YT),(XO,YO)):                        # the tidied paths the model trained on, and the paths as first recorded
    for i in tr:
        for s in strokes(X[i],Y[i]):
            SAME.add(k_same(s)); SLID.add(k_slid(s)); ntr+=1
            if X is XT and len(s[0])>=3: VEC.append(resample(s))
    print('indexed',ntr,'training strokes',round(time.time()-t0),'s',flush=True)
VEC=np.stack(VEC); V2=(VEC**2).sum(1); print('training strokes of 3+ points for the nearest search:',len(VEC),flush=True)
def nearest(Qv):
    out=np.empty(len(Qv),dtype=np.float32)
    for a in range(0,len(Qv),256):
        q=Qv[a:a+256]; d=V2[None,:]-2*q@VEC.T+(q**2).sum(1)[:,None]; out[a:a+256]=np.sqrt(np.maximum(d.min(1),0)/12)
    return out
net=Gen2(); net.load_state_dict(torch.load('data/gen2.pt')); net.eval()
cls=torch.arange(16).repeat_interleave(100)
XS,YS=sample(net,cls,0.7,seed=11,top_p=1.0,struct=True); XS=np.asarray(XS); YS=np.asarray(YS)      # the same 1,600 drawings as the tracing check
sets={'model':[strokes(XS[i],YS[i]) for i in range(len(cls))],'people':[strokes(XT[i],YT[i]) for i in held],'people_raw':[strokes(XO[i],YO[i]) for i in held]}
BUCK=[(1,2),(3,4),(5,7),(8,11),(12,96)]; res={}
for name,D in sets.items():
    S=[s for d in D for s in d]; L=np.array([len(s[0]) for s in S]); same=np.array([k_same(s) in SAME for s in S]); slid=np.array([k_slid(s) in SLID for s in S])
    big=np.where(L>=3)[0]; nd=np.full(len(S),np.nan,dtype=np.float32); nd[big]=nearest(np.stack([resample(S[i]) for i in big]))
    r={'drawings':len(D),'strokes':len(S),'meanStrokes':round(len(S)/len(D),2),'buckets':[]}
    for a,b in BUCK:
        m=(L>=a)&(L<=b); mm=m&(L>=3)
        r['buckets'].append({'pts':[a,b],'n':int(m.sum()),'same':int(same[m].sum()),'slid':int(slid[m].sum()),
                             'nearMedian':None if not mm.any() else round(float(np.nanmedian(nd[mm])),3),'nearUnderHalf':None if not mm.any() else int((nd[mm]<0.5).sum())})
    m=L>=5; r['fivePlus']={'n':int(m.sum()),'same':int(same[m].sum()),'slid':int(slid[m].sum()),'nearMedian':round(float(np.median(nd[m])),3),'nearP10':round(float(np.percentile(nd[m],10)),3),'nearUnderHalf':int((nd[m]<0.5).sum())}
    # drawings in which every stroke of 5+ points has a slid twin in training (a drawing that could have been pasted together)
    r['drawingsAllPasted']=int(sum(1 for d in D if any(len(s[0])>=5 for s in d) and all(k_slid(s) in SLID for s in d if len(s[0])>=5)))
    r['drawingsWith5plus']=int(sum(1 for d in D if any(len(s[0])>=5 for s in d)))
    res[name]=r; print(name,json.dumps(r),round(time.time()-t0),'s',flush=True)
# the drawings shown on the page in the tracing check, taken apart stroke by stroke
ex=[]
for pr in json.load(open('data/draw2_raw.json'))['pairs']:
    S=[([ (v-2)//4 for v in xs],[(v-2)//4 for v in ys]) for xs,ys in pr['gen']]
    big=[i for i,s in enumerate(S) if len(s[0])>=3]; nd=[None]*len(S)
    if big:
        for i,v in zip(big,nearest(np.stack([resample(S[i]) for i in big]))): nd[i]=round(float(v),3)
    ex.append({'c':pr['c'],'closest':bool(pr.get('closest')),'pts':[len(s[0]) for s in S],'same':[k_same(s) in SAME for s in S],'slid':[k_slid(s) in SLID for s in S],'near':nd})
res['examples']=ex
res['trainingStrokes']=ntr; json.dump(res,open('data/stroke_check.json','w'),indent=1); print('done',round(time.time()-t0),'s')
