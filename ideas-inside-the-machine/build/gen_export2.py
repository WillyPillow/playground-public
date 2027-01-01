# Evaluate the retrained drawing generator, check its drawings against every training drawing, and export it for the page.
# usage: gen_export2.py TEMP THREADS CKPT MODE      MODE: dry (scores only) | quick (weights + parity, old check kept: for testing) | full
import sys, json, base64, os, numpy as np, torch
from genlib2 import *
from gensample import to_strokes
from raster import rasterize
from nnlib import *
from build_qd import CLASSES, load
TOPP=float(os.environ.get('TOPP','1')); STRUCT=os.environ.get('STRUCT','0')=='1'; TEMP=float(sys.argv[1]); torch.set_num_threads(int(sys.argv[2])); CK=sys.argv[3]; MODE=sys.argv[4]
net=Gen2(); net.load_state_dict(torch.load(CK)); net.eval()
argv=sys.argv; sys.argv=['x']
from train_vision import Net
sys.argv=argv
cnn=Net(); cnn.load_state_dict(torch.load('data/vision.pt')); cnn.eval()
def judge(R):
    with torch.no_grad(): return cnn(torch.tensor(R)[:,None]).argmax(1).numpy()
f16=lambda t: base64.b64encode(t.detach().numpy().astype('<f2').tobytes()).decode()
g=net.gru; g2=net.gru2
w=dict(ex=f16(net.ex.weight),ey=f16(net.ey.weight),ec=f16(net.ec.weight),wih=f16(g.weight_ih_l0),whh=f16(g.weight_hh_l0),bih=f16(g.bias_ih_l0),bhh=f16(g.bias_hh_l0),
       wih2=f16(g2.weight_ih_l0),whh2=f16(g2.weight_hh_l0),bih2=f16(g2.bias_ih_l0),bhh2=f16(g2.bias_hh_l0),mix=f16(net.mix.weight),
       hxw=f16(net.hx.weight),hxb=f16(net.hx.bias),aw=f16(net.a.weight),ab=f16(net.a.bias),ux=f16(net.ux.weight),hyw=f16(net.hy.weight),hyb=f16(net.hy.bias))
def toks(f):
    d=np.load(f); X=d['XT'].astype(np.int64); X[X==255]=END; return X,d['YT'].astype(np.int64),d['LEN']
XT,YT,LEN=toks('data/qd_tok2.npz'); XO,YO,LO=toks('data/qd_tok.npz'); PER=26000     # the tidied pen paths the model was trained on, and the paths as first recorded
# parity: the scores the training code gives for the next point after a fixed start of a drawing, using the same half-precision weights the page loads
n16=Gen2(); n16.load_state_dict({k:v.half().float() for k,v in net.state_dict().items()}); n16.eval()
i=PER*11+3; n=14; assert LEN[i]>n+2
x=torch.from_numpy(XT[i:i+1,:n+1]); y=torch.from_numpy(YT[i:i+1,:n+1]); xin,yin,cvin=batch_inputs(x,y)
with torch.no_grad(): lx,ly=n16(xin,yin,cvin,torch.tensor([11]),x)
parity=dict(cls=11,xs=x[0,:n].tolist(),ys=y[0,:n].tolist(),xnext=int(x[0,n]),lx=[round(float(v),4) for v in lx[0,n]],ly=[round(float(v),4) for v in ly[0,n]],
            map=''.join(str(int(v)) for v in canvas_feats(x[:,:n],y[:,:n])[0,n-1]))
if MODE=='quick':
    old=json.load(open('../full/draw.json')); old.update(w=w,params=sum(p.numel() for p in net.parameters()),parity=parity,temp=TEMP,topP=TOPP)
    json.dump(old,open(sys.argv[5],'w'),separators=(',',':')); print('wrote quick',os.path.getsize(sys.argv[5])); raise SystemExit
K=100; cls=torch.arange(16).repeat_interleave(K)
XS,YS=sample(net,cls,TEMP,seed=11,top_p=TOPP,struct=STRUCT)
G=[to_strokes(XS[i],YS[i]) for i in range(len(cls))]
RG=np.stack([rasterize(s) for s in G]); pg=judge(RG); yv=cls.numpy()
npts=[sum(len(s[0]) for s in gg) for gg in G]
def knot_rate(X,Y):
    """Share of drawings with a scribbled knot: five pen moves in a row, within one stroke, each no longer than two grid squares."""
    valid=X<END; px=X%Q; t=valid[:,1:]&valid[:,:-1]&(X[:,1:]<Q)&(np.maximum(np.abs(px[:,1:]-px[:,:-1]),np.abs(Y[:,1:]-Y[:,:-1]))<=2)
    return float((t[:,:-4]&t[:,1:-3]&t[:,2:-2]&t[:,3:-1]&t[:,4:]).any(1).mean())
print('temp',TEMP,'top_p',TOPP,'struct',STRUCT,'mean strokes',round(float(np.mean([len(gg) for gg in G])),2),'recognised as intended',(pg==yv).mean(),'knot rate',knot_rate(XS,YS),'(people, as recorded:',round(knot_rate(XO,YO),4),')','mean points',np.mean(npts),'hit the length limit',int((np.array(npts)>=96).sum()),'per class',[(CLASSES[c],float((pg[yv==c]==c).mean())) for c in range(16)],flush=True)
if MODE=='dry': raise SystemExit
pos=np.arange(len(LEN))%PER; tr=np.where(pos<PER-400)[0]
key=lambda xs,ys,n: bytes(np.asarray(xs[:n],dtype=np.uint8))+bytes(np.asarray(ys[:n],dtype=np.uint8))
train_keys=set(key(XT[i],YT[i],LEN[i]) for i in tr)|set(key(XO[i],YO[i],LO[i]) for i in tr)     # point-for-point match with either version counts
exact=0
for i in range(len(cls)):
    n=int(np.argmax(XS[i]==END))+1 if (XS[i]==END).any() else XS.shape[1]
    exact+=key(XS[i],YS[i],n) in train_keys
print('exact token-sequence matches with training:',exact,'of',len(cls),flush=True)
T=np.load('data/qd_blur_unit_train.npy')
gi,gs=nearest(unit(blur(RG)),T)
held=json.load(open('data/qd_heldout_raw.json'))
q=lambda v:[int(a)//4*4+2 for a in v]           # same 64-level grid the generator draws on
HU=[[ [q(xs),q(ys)] for xs,ys in dr] for c in CLASSES for dr in held[c][:K]]
RH=np.stack([rasterize(s) for s in HU]); hi,hs=nearest(unit(blur(RH)),T)
ph=judge(RH); print('recogniser on the fresh human drawings:',(ph==yv).mean())
st=lambda a: dict(median=float(np.median(a)),p10=float(np.percentile(a,10)),p90=float(np.percentile(a,90)),max=float(a.max()),over98=int((a>0.98).sum()),over99=int((a>0.99).sum()))
print('generated vs nearest training:',st(gs)); print('fresh human vs nearest training:',st(hs),flush=True)
for c in range(16): print(f'  {CLASSES[c]:10s} gen {np.median(gs[yv==c]):.3f} human {np.median(hs[yv==c]):.3f}')
raw={}
def train_drawing(r):
    c=r//(PER-400); k=r%(PER-400)
    if c not in raw: raw[c]=load(CLASSES[c])
    return raw[c][k]
pairs=[]
for c in range(16):
    idx=np.where(yv==c)[0]; o=idx[np.argsort(gs[idx])]; i=int(o[len(o)//2])
    pairs.append(dict(c=c,gen=G[i],near=train_drawing(int(gi[i])),cos=float(gs[i])))
i=int(np.argmax(gs)); pairs.append(dict(c=int(yv[i]),gen=G[i],near=train_drawing(int(gi[i])),cos=float(gs[i]),closest=True))
print('closest pair: class',CLASSES[int(yv[i])],'overlap',float(gs[i]),'points',npts[i],'strokes',len(G[i]))
assert STRUCT,'the page samples with the structured temperature'
out=dict(classes=CLASSES,temp=TEMP,topP=TOPP,start=0,params=sum(p.numel() for p in net.parameters()),w=w,parity=parity,pairs=pairs,
  check=dict(n=len(cls),exact=int(exact),genMedian=float(np.median(gs)),humanMedian=float(np.median(hs)),nHuman=len(HU),genMax=float(gs.max()),humanMax=float(hs.max()),
             genOver98=int((gs>0.98).sum()),humanOver98=int((hs>0.98).sum()),recognised=float((pg==yv).mean()),humanRecognised=float((ph==yv).mean()),verdict=''),
  perClass=[dict(c=CLASSES[c],acc=float((pg[yv==c]==c).mean()),gen=float(np.median(gs[yv==c])),human=float(np.median(hs[yv==c]))) for c in range(16)])
json.dump(out,open('data/draw2_raw.json','w'),separators=(',',':'))
print('wrote',os.path.getsize('data/draw2_raw.json'))
