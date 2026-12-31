# Evaluate the drawing generator, check its drawings against every training drawing, and export draw.json.
import sys, json, base64, numpy as np, torch
from genlib import *; from gensample import *
from raster import rasterize
from nnlib import *
from build_qd import CLASSES, load
torch.set_num_threads(int(sys.argv[2]) if len(sys.argv)>2 else 1)
TEMP=float(sys.argv[1]) if len(sys.argv)>1 else 0.9
dry=len(sys.argv)>3
net=Gen(); net.load_state_dict(torch.load('data/gen.pt')); net.eval()
argv=sys.argv; sys.argv=['x']
from train_vision import Net
sys.argv=argv
cnn=Net(); cnn.load_state_dict(torch.load('data/vision.pt')); cnn.eval()
def judge(R):
    with torch.no_grad(): return cnn(torch.tensor(R)[:,None]).argmax(1).numpy()
K=100; cls=torch.arange(16).repeat_interleave(K)
XS,YS=sample(net,cls,TEMP,seed=11)
G=[to_strokes(XS[i],YS[i]) for i in range(len(cls))]
RG=np.stack([rasterize(s) for s in G]); pg=judge(RG); y=cls.numpy()
print('temp',TEMP,'recognised as intended',(pg==y).mean(),'per class',[(CLASSES[c],float((pg[y==c]==c).mean())) for c in range(16)],flush=True)
if dry: raise SystemExit
# exact stroke-for-stroke matches with a training drawing
d=np.load('data/qd_tok.npz'); XT=d['XT'].astype(np.int64); XT[XT==255]=END; YT=d['YT']; LEN=d['LEN']; PER=26000
pos=np.arange(len(LEN))%PER; tr=np.where(pos<PER-400)[0]
key=lambda xs,ys,n: bytes(np.asarray(xs[:n],dtype=np.uint8))+bytes(np.asarray(ys[:n],dtype=np.uint8))
train_keys=set(key(XT[i],YT[i],LEN[i]) for i in tr)
exact=0
for i in range(len(cls)):
    n=int(np.argmax(XS[i]==END))+1 if (XS[i]==END).any() else XS.shape[1]
    exact+=key(XS[i],YS[i],n) in train_keys
print('exact token-sequence matches with training:',exact,'of',len(cls),flush=True)
# nearest training drawing by blurred overlap (cosine)
T=np.load('data/qd_blur_unit_train.npy')
gi,gs=nearest(unit(blur(RG)),T)
held=json.load(open('data/qd_heldout_raw.json'))
q=lambda v:[int(a)//4*4+2 for a in v]           # same 64-level grid the generator draws on
HU=[[ [q(xs),q(ys)] for xs,ys in dr] for c in CLASSES for dr in held[c][:K]]
RH=np.stack([rasterize(s) for s in HU]); hi,hs=nearest(unit(blur(RH)),T)
st=lambda a: dict(median=float(np.median(a)),p10=float(np.percentile(a,10)),p90=float(np.percentile(a,90)),max=float(a.max()),over98=int((a>0.98).sum()),over99=int((a>0.99).sum()))
print('generated vs nearest training:',st(gs)); print('fresh human vs nearest training:',st(hs),flush=True)
for c in range(16): print(f'  {CLASSES[c]:10s} gen {np.median(gs[y==c]):.3f} human {np.median(hs[y==c]):.3f}')
# gallery: per word, the generated drawing with the median overlap; plus the single closest pair
raw={}
def train_drawing(r):
    c=r//(PER-400); k=r%(PER-400)
    if c not in raw: raw[c]=load(CLASSES[c])
    return raw[c][k]
pairs=[]
for c in range(16):
    idx=np.where(y==c)[0]; o=idx[np.argsort(gs[idx])]; i=int(o[len(o)//2])
    pairs.append(dict(c=c,gen=G[i],near=train_drawing(int(gi[i])),cos=float(gs[i])))
i=int(np.argmax(gs)); pairs.append(dict(c=int(y[i]),gen=G[i],near=train_drawing(int(gi[i])),cos=float(gs[i]),closest=True))
f16=lambda t: base64.b64encode(t.detach().numpy().astype('<f2').tobytes()).decode()
w=dict(ex=f16(net.ex.weight),ey=f16(net.ey.weight),ec=f16(net.ec.weight),wih=f16(net.gru.weight_ih_l0),whh=f16(net.gru.weight_hh_l0),bih=f16(net.gru.bias_ih_l0),bhh=f16(net.gru.bias_hh_l0),
       hxw=f16(net.hx.weight),hxb=f16(net.hx.bias),aw=f16(net.a.weight),ab=f16(net.a.bias),ux=f16(net.ux.weight),hyw=f16(net.hy.weight),hyb=f16(net.hy.bias))
out=dict(classes=CLASSES,temp=TEMP,start=9,blend=[CLASSES.index('umbrella'),CLASSES.index('flower')],params=sum(p.numel() for p in net.parameters()),w=w,pairs=pairs,
  check=dict(n=len(cls),exact=int(exact),genMedian=float(np.median(gs)),humanMedian=float(np.median(hs)),nHuman=len(HU),genMax=float(gs.max()),humanMax=float(hs.max()),
             genOver98=int((gs>0.98).sum()),humanOver98=int((hs>0.98).sum()),recognised=float((pg==y).mean()),verdict=''),
  perClass=[dict(c=CLASSES[c],acc=float((pg[y==c]==c).mean()),gen=float(np.median(gs[y==c])),human=float(np.median(hs[y==c]))) for c in range(16)])
c=out['check']
c['verdict']=("So the model\u2019s drawings are no closer to its training set than a new person\u2019s drawings are. " if c['genMedian']<=c['humanMedian']+0.005 else
              "So the model\u2019s drawings sit a little closer to its training set than a new person\u2019s do, as you would expect from a model that draws typical examples. ")
c['verdict']+=f"{c['genOver98']} of the model\u2019s {c['n']:,} scored above 98%, against {c['humanOver98']} of the people\u2019s."
json.dump(out,open('data/draw_raw.json','w'),separators=(',',':'))
import os; print('wrote',os.path.getsize('data/draw_raw.json'))
