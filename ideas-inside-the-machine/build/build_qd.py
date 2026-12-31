import json, numpy as np, sys, time, os
from multiprocessing import Pool
from raster import rasterize
CLASSES='cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
PER=26000
def load(c):
    out=[]
    with open(f'data/qd/{c}.ndjson','rb') as f:
        for line in f:
            if not line.endswith(b'\n'): break
            d=json.loads(line)
            if not d['recognized']: continue
            out.append(d['drawing'])
            if len(out)>=PER: break
    return out
def work(args):
    ci,drawings,seed=args
    rng=np.random.default_rng(seed)
    X=np.zeros((len(drawings),28,28),dtype=np.uint8)
    for i,dr in enumerate(drawings):
        r=rng.uniform(0.55,1.0); size=rng.uniform(19,23); dx,dy=rng.uniform(-1.5,1.5,2)
        X[i]=np.round(rasterize(dr,r,size,dx,dy)*255)
    return ci,X
if __name__=='__main__':
    t=time.time(); jobs=[]; raw={}
    for ci,c in enumerate(CLASSES):
        dr=load(c); raw[c]=dr; print(c,len(dr),flush=True)
        for k in range(0,len(dr),2000): jobs.append((ci,dr[k:k+2000],ci*1000+k))
    Xs=[[] for _ in CLASSES]
    with Pool(4) as p:
        for ci,X in p.imap(work,jobs): Xs[ci].append(X)
    X=np.concatenate([np.concatenate(x) for x in Xs]); y=np.concatenate([np.full(sum(len(a) for a in x),ci) for ci,x in enumerate(Xs)])
    np.savez_compressed('data/qd_raster.npz',X=X,y=y)
    # keep the last 400 raw drawings of each class (held out for test + sample buttons)
    json.dump({c:raw[c][-400:] for c in CLASSES},open('data/qd_heldout_raw.json','w'))
    print(X.shape,y.shape,time.time()-t)
