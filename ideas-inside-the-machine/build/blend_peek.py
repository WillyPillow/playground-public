import sys, numpy as np, torch
torch.set_num_threads(1)
from genlib import *; from gensample import *
from raster import rasterize
from PIL import Image
CL='cat fish bird butterfly tree flower sun cloud star house car bicycle apple umbrella face clock'.split()
net=Gen(); net.load_state_dict(torch.load('data/gen.pt')); net.eval()
pairs=[('sun','flower'),('cat','face'),('house','tree'),('apple','clock'),('fish','bird'),('car','bicycle'),('cloud','tree'),('umbrella','flower')]
K=10; S=56; sheet=np.ones((len(pairs)*S,K*S),dtype=np.float32)
for r,(a,b) in enumerate(pairs):
    ea=net.ec.weight[CL.index(a)]; eb=net.ec.weight[CL.index(b)]
    cv=(0.5*ea+0.5*eb)[None,:].repeat(K,1).detach()
    XS,YS=sample(net,torch.zeros(K,dtype=torch.long),0.7,seed=r,cvec=cv)
    for i in range(K):
        st=to_strokes(XS[i],YS[i]); im=rasterize(st)
        sheet[r*S:(r+1)*S,i*S:(i+1)*S]=1-np.kron(im,np.ones((2,2),dtype=np.float32))
Image.fromarray((sheet*255).astype(np.uint8)).save('data/blend_peek.png')
print('ok')
