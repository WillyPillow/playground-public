import numpy as np, torch, json, base64, torch.nn.functional as F
from train_vision import Net, Xte, yte, Xtr, ytr, NC
from raster import rasterize
from PIL import Image
CL='cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
net=Net(); net.load_state_dict(torch.load('data/vision.pt')); net.eval()
torch.manual_seed(1)
sel=torch.randperm(len(ytr))[:60000]
X=torch.cat([Xte,Xtr[sel]]); Y=torch.cat([yte,ytr[sel]])
with torch.no_grad():
    A2=[];A3=[];G=[]
    for i in range(0,len(X),4000):
        a1,a2,a3,g=net.feats(X[i:i+4000]); A2.append(a2.flatten(2).max(2)); A3.append(a3.flatten(2).max(2)); G.append(g)
    A2v,A2i=torch.cat([a.values for a in A2]),torch.cat([a.indices for a in A2])
    A3v,A3i=torch.cat([a.values for a in A3]),torch.cat([a.indices for a in A3])
Xn=X[:,0].numpy()
def crop(img,r0,c0,s):
    out=np.zeros((s,s),np.float32)
    for dr in range(s):
        for dc in range(s):
            r=r0+dr;c=c0+dc
            if 0<=r<28 and 0<=c<28: out[dr,dc]=img[r,c]
    return out
def top_patches(Av,Ai,u,W,rf,k=8):
    order=torch.argsort(-Av[:,u])[:k].numpy()
    ps=[]
    for n in order:
        idx=Ai[n,u].item(); i,j=divmod(idx,W)
        if rf==10: r0,c0=2*i-4,2*j-4
        else: r0,c0=4*i-8,4*j-8
        ps.append(crop(Xn[n],r0,c0,rf))
    cls=np.bincount(Y[torch.argsort(-Av[:,u])[:200]].numpy(),minlength=NC)
    return ps,cls
units2=[];units3=[]
for u in range(24):
    ps,cls=top_patches(A2v,A2i,u,14,10); units2.append(dict(p=ps,cls=cls,mean=float(A2v[:,u].mean()),p99=float(np.percentile(A2v[:,u].numpy(),99))))
for u in range(48):
    ps,cls=top_patches(A3v,A3i,u,7,20); units3.append(dict(p=ps,cls=cls,mean=float(A3v[:,u].mean()),p99=float(np.percentile(A3v[:,u].numpy(),99))))
# contact sheets
def sheet(units,rf,fn,scale=4):
    rows=[]
    for u in units:
        rows.append(np.concatenate([np.pad(p,1,constant_values=0.35) for p in u['p']],1))
    im=np.concatenate(rows,0); im=(255*(1-im)).clip(0,255).astype(np.uint8)
    Image.fromarray(im).resize((im.shape[1]*scale,im.shape[0]*scale),Image.NEAREST).save(fn)
sheet(units3[:24],20,'data/sheet3a.png',3); sheet(units3[24:],20,'data/sheet3b.png',3); sheet(units2,10,'data/sheet2.png',5)
W=net.fc.weight.detach().numpy()
for u in range(48):
    top=np.argsort(-units3[u]['cls'])[:3]; vote=np.argsort(-W[:,u])[:2]; neg=np.argsort(W[:,u])[:1]
    print(f"u{u:2d} p99={units3[u]['p99']:.1f} fires on: "+', '.join(f"{CL[c]} {units3[u]['cls'][c]/2:.0f}%" for c in top)+f" | votes for {CL[vote[0]]} {W[vote[0],u]:+.2f}, {CL[vote[1]]} {W[vote[1],u]:+.2f}; against {CL[neg[0]]} {W[neg[0],u]:+.2f}")
dead3=[u for u in range(48) if units3[u]['p99']<0.05]; dead2=[u for u in range(24) if units2[u]['p99']<0.05]
print('dead conv3',dead3,'dead conv2',dead2)
# conv1 filters
print(np.round(net.c1.weight.detach().numpy()[:,0],1))
# samples from held-out raw drawings
raw=json.load(open('data/qd_heldout_raw.json'))
samples={}
for ci,c in enumerate(CL):
    cand=[]
    for dr in raw[c]:
        npts=sum(len(s[0]) for s in dr)
        img=rasterize(dr)
        with torch.no_grad(): p=F.softmax(net(torch.tensor(img)[None,None]),1)[0]
        if p.argmax().item()==ci and 12<=npts<=70: cand.append((p[ci].item(),npts,dr))
    cand.sort(key=lambda t:-t[0])
    samples[c]=[d for _,_,d in cand[:12]]
    print(c,len(cand),[round(t[0],3) for t in cand[:3]])
json.dump(samples,open('data/sample_candidates.json','w'))
# sample contact sheet
rows=[]
for c in CL:
    rows.append(np.concatenate([np.pad(rasterize(d),1,constant_values=0.35) for d in samples[c][:12]],1))
im=np.concatenate(rows,0); Image.fromarray((255*(1-im)).clip(0,255).astype(np.uint8)).resize((im.shape[1]*3,im.shape[0]*3),Image.NEAREST).save('data/sheet_samples.png')
import pickle; pickle.dump((units2,units3),open('data/units.pkl','wb'))
