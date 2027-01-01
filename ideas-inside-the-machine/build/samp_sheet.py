import sys, numpy as np, torch
torch.set_num_threads(4)
from genlib import *; from gensample2 import *; from gensample import to_strokes
from raster import rasterize
from tidy_sheet import tile, CL
from PIL import Image, ImageDraw
argv=sys.argv; sys.argv=['x']
from train_vision import Net
sys.argv=argv
cnn=Net(); cnn.load_state_dict(torch.load('data/vision.pt')); cnn.eval()
def load_net(path):
    sd=torch.load(path); net=Gen(**GEN_KW.get(path,{})) if 'GEN_KW' in globals() else Gen(); net.load_state_dict(sd); net.eval(); return net
def rate(net,temp,top_p,K=60,seed=5):
    cls=torch.arange(16).repeat_interleave(K); XS,YS=sample2(net,cls,temp,top_p,seed)
    G=[to_strokes(XS[i],YS[i]) for i in range(len(cls))]; R=np.stack([rasterize(s) for s in G])
    with torch.no_grad(): p=cnn(torch.tensor(R)[:,None]).argmax(1).numpy()
    return float((p==cls.numpy()).mean()), float(np.mean([sum(len(s[0]) for s in g) for g in G])), float(np.mean([len(g) for g in G]))
def sheet(net,settings,classes,out,K=14,S=72,seed=2):
    rows=[]
    for cn in classes:
        c=CL.index(cn)
        for temp,top_p in settings:
            XS,YS=sample2(net,torch.full((K,),c),temp,top_p,seed)
            rows.append((f'{cn} T={temp} top_p={top_p}',[[list(zip(s[0],s[1])) for s in to_strokes(XS[i],YS[i])] for i in range(K)]))
    im=Image.new('L',(K*S,len(rows)*(S+12)),255); dr=ImageDraw.Draw(im)
    for r,(name,gs) in enumerate(rows):
        dr.text((2,r*(S+12)),name,fill=0)
        for k,g in enumerate(gs): im.paste(tile(g,S),(k*S,r*(S+12)+12))
    im.save(out)
if __name__=='__main__':
    net=Gen(); net.load_state_dict(torch.load(sys.argv[1])); net.eval()
    SET=[(0.7,1.0),(0.5,1.0),(0.8,0.9),(1.0,0.8),(0.7,0.9)]
    for t,p in SET: print('T',t,'top_p',p,'recognised, mean points, mean strokes',rate(net,t,p),flush=True)
    sheet(net,SET,sys.argv[3:],sys.argv[2])
