import numpy as np, torch, time, json
from nnlib import *
torch.set_num_threads(1)
X=np.load('data/qd_canon.npy'); PER=26000; N=len(X); pos=np.arange(N)%PER; cls=np.arange(N)//PER
tr=pos<PER-400; te=~tr
t=time.time(); out={}
for name,f in (('plain',lambda a:a),('blur',blur)):
    R=unit(f(X.astype(np.float32)/255)); T=R[tr]; Q=R[te]; yt=cls[tr]; yq=cls[te]
    small=np.where(pos<100)[0]
    bi,_=nearest(Q,R[small]); a1=(cls[small][bi]==yq).mean()
    bi,bs=nearest(Q,T); a2=(yt[bi]==yq).mean()
    out[name]=dict(acc1600=float(a1),accAll=float(a2),medianCos=float(np.median(bs)))
    print(name,out[name],time.time()-t,flush=True)
    if name=='blur': np.save('data/qd_blur_unit_train.npy',T.astype(np.float32))
json.dump(out,open('data/nn_eval.json','w'))
