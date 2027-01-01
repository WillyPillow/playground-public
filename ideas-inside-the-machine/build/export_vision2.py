import numpy as np, torch, json, base64, pickle, torch.nn.functional as F, os
from train_vision import Net, NC
from raster import rasterize
CL='cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
net=Net(); net.load_state_dict(torch.load('data/vision.pt')); net.eval()
units2,units3=pickle.load(open('data/units.pkl','rb'))
b64=lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
f32=lambda t: b64(t.detach().numpy().astype('<f4'))
def packunits(units,rf):
    P=np.stack([np.stack(u['p']) for u in units])            # U x 8 x rf x rf
    return dict(rf=rf,k=P.shape[1],patches=b64(np.round(P*255).astype(np.uint8)),
                p99=[round(u['p99'],3) for u in units],
                cls=[[int(round(c/2)) for c in u['cls']] for u in units])   # % of top-200 images per class
samples=json.load(open('data/sample_candidates.json'))
S={c:[[[list(map(int,s[0])),list(map(int,s[1]))] for s in d] for d in samples[c][:3]] for c in CL}
# verification vector
img=rasterize(S['bicycle'][0])
with torch.no_grad():
    a1,a2,a3,g=net.feats(torch.tensor(img)[None,None]); logits=net.fc(g)[0]
out=dict(classes=CL, arch='conv5x5(8)-pool-conv3x3(24)-pool-conv3x3(48)-globalmax-linear(16)',
         testAcc=0.9473, nTrain=409600,
         w=dict(c1w=f32(net.c1.weight),c1b=f32(net.c1.bias),c2w=f32(net.c2.weight),c2b=f32(net.c2.bias),c3w=f32(net.c3.weight),c3b=f32(net.c3.bias),fcw=f32(net.fc.weight),fcb=f32(net.fc.bias)),
         u2=packunits(units2,10), u3=packunits(units3,20), samples=S,
         check=dict(sample='bicycle',img=[round(float(v),4) for v in img.ravel()],logits=[round(float(v),4) for v in logits],g=[round(float(v),4) for v in g[0]]))
json.dump(out,open('../full/vision.json','w'),separators=(',',':'))
print('bytes',os.path.getsize('../full/vision.json'))
print('check logits',[round(float(v),2) for v in logits])
