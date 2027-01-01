# Token dataset for the drawing generator. Same drawings and same split as the recogniser:
# first 26,000 recognised drawings per class; the last 400 of each are held out (never trained on).
import json, numpy as np, time
CLASSES='cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
PER=26000; Q=64; T=96   # 64 coordinate levels, at most 96 points per drawing
END=2*Q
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
t=time.time()
N=len(CLASSES)*PER
XT=np.full((N,T+1),255,dtype=np.uint8); YT=np.zeros((N,T+1),dtype=np.uint8); LEN=np.zeros(N,dtype=np.int16); NP=np.zeros(N,dtype=np.int16)
for ci,c in enumerate(CLASSES):
    dr=load(c); assert len(dr)==PER
    for k,d in enumerate(dr):
        i=ci*PER+k; n=0
        for xs,ys in d:
            for j,(x,y) in enumerate(zip(xs,ys)):
                if n<T:
                    XT[i,n]=min(x//4,Q-1)+(Q if j==0 else 0); YT[i,n]=min(y//4,Q-1)
                n+=1
        NP[i]=n
        if n<=T: XT[i,n]=END; LEN[i]=n+1      # END token only when the whole drawing fits
        else: LEN[i]=T
    print(c,time.time()-t,flush=True)
np.savez_compressed('data/qd_tok.npz',XT=XT,YT=YT,LEN=LEN,NP=NP)
print('truncated fraction',(NP>T).mean(),'mean len',LEN.mean())
