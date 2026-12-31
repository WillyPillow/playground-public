import sys, numpy as np, torch
torch.set_num_threads(1)
from genlib import *; from gensample import *
from raster import rasterize
from PIL import Image
CL='cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
temp=float(sys.argv[1]) if len(sys.argv)>1 else 0.9; out=sys.argv[2] if len(sys.argv)>2 else 'data/gen_peek.png'
net=Gen(); net.load_state_dict(torch.load('data/gen.pt')); net.eval()
K=10; cls=torch.arange(16).repeat_interleave(K)
XS,YS=sample(net,cls,temp,seed=1)
S=56; sheet=np.ones((16*S,K*S),dtype=np.float32)
import torch.nn.functional as F
sys.argv=['x']; 
from train_vision import Net
cnn=Net(); cnn.load_state_dict(torch.load('data/vision.pt')); cnn.eval()
ok=0; lens=[]
for i in range(len(cls)):
    st=to_strokes(XS[i],YS[i]); lens.append(sum(len(s[0]) for s in st))
    im=rasterize(st); 
    with torch.no_grad(): p=cnn(torch.tensor(im)[None,None]).argmax(1).item()
    ok+=(p==cls[i].item())
    big=np.kron(im,np.ones((2,2),dtype=np.float32)); r,c=divmod(i,K); sheet[r*S:(r+1)*S,c*S:(c+1)*S]=1-big
Image.fromarray((sheet*255).astype(np.uint8)).save(out)
print('temp',temp,'recognised as intended',ok,'/',len(cls),'mean points',np.mean(lens))
