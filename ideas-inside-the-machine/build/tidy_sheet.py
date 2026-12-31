import sys, numpy as np
from PIL import Image, ImageDraw
Q=64; END=128
d=np.load('data/qd_tok.npz'); XT=d['XT'].astype(np.int64); XT[XT==255]=END; YT=d['YT']; LEN=d['LEN'].astype(np.int64)
s=np.load('data/tidy_scores.npz'); P=s['P']; NLL=s['NLL']; NP=s['NP']
PER=26000; N=len(P); pos=np.arange(N)%PER; cls=np.arange(N)//PER; tr=pos<PER-400
CL='cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
def strokes(i):
    out=[]
    for x,y in zip(XT[i,:LEN[i]],YT[i,:LEN[i]]):
        if x==END: break
        if x>=Q or not out: out.append([])
        out[-1].append((int(x%Q)*4+2,int(y)*4+2))
    return out
def tile(st,S=72):
    im=Image.new('L',(S*3,S*3),255); dr=ImageDraw.Draw(im)
    xs=[p[0] for s in st for p in s]; ys=[p[1] for s in st for p in s]
    w=max(max(xs)-min(xs),max(ys)-min(ys),1); sc=S*3*0.76/w; ox=S*1.5-(min(xs)+max(xs))/2*sc; oy=S*1.5-(min(ys)+max(ys))/2*sc
    for s in st:
        pts=[(x*sc+ox,y*sc+oy) for x,y in s]
        if len(pts)==1: dr.ellipse([pts[0][0]-3,pts[0][1]-3,pts[0][0]+3,pts[0][1]+3],fill=0)
        else: dr.line(pts,fill=0,width=5,joint='curve')
    return im.resize((S,S),Image.LANCZOS)
if __name__=='__main__':
    rng=np.random.default_rng(3); K=14; S=72; rows=[]
    npt=NLL/LEN
    for c in [CL.index(n) for n in sys.argv[2:]]:
        m=tr&(cls==c); idx=np.where(m)[0]
        sel={'random':idx,'P top 25%':idx[P[idx]>=np.percentile(P[idx],75)],'nll/pt low 25%':idx[npt[idx]<=np.percentile(npt[idx],25)],
             'nll total low 25%':idx[NLL[idx]<=np.percentile(NLL[idx],25)],
             'P>=med & nll/pt<=med':idx[(P[idx]>=np.median(P[idx]))&(npt[idx]<=np.median(npt[idx]))]}
        for name,ii in sel.items(): rows.append((CL[c]+' '+name+f' n={len(ii)}',rng.choice(ii,K,replace=False)))
    im=Image.new('L',(K*S,len(rows)*(S+12)),255); dr=ImageDraw.Draw(im)
    for r,(name,ii) in enumerate(rows):
        dr.text((2,r*(S+12)),name,fill=0)
        for k,i in enumerate(ii): im.paste(tile(strokes(i)),(k*S,r*(S+12)+12))
    im.save(sys.argv[1]); print('ok')
