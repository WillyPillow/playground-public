# Sheets of drawings from the retrained generator at several sampling settings, with how often the recogniser agrees.
import sys, numpy as np, torch
torch.set_num_threads(int(sys.argv[1]))
from genlib2 import *; from gensample import to_strokes
from raster import rasterize
from tidy_sheet import tile, CL
from PIL import Image, ImageDraw
argv=sys.argv; sys.argv=['x']
from train_vision import Net
sys.argv=argv
cnn=Net(); cnn.load_state_dict(torch.load('data/vision.pt')); cnn.eval()
net=Gen2(); net.load_state_dict(torch.load(sys.argv[2])); net.eval()
SET=[tuple(map(float,a.split(','))) for a in sys.argv[4].split(';')]; classes=sys.argv[5:]; K=14; S=72; rows=[]
if '--rate' in classes:
    classes.remove('--rate')
    for temp,top_p in SET:
        cls=torch.arange(16).repeat_interleave(60); XS,YS=sample(net,cls,temp,5,top_p=top_p)
        G=[to_strokes(XS[i],YS[i]) for i in range(len(cls))]; R=np.stack([rasterize(s) for s in G])
        with torch.no_grad(): p=cnn(torch.tensor(R)[:,None]).argmax(1).numpy()
        print('T',temp,'top_p',top_p,'recognised',round(float((p==cls.numpy()).mean()),3),'mean points',round(float(np.mean([sum(len(s[0]) for s in g) for g in G])),1),'mean strokes',round(float(np.mean([len(g) for g in G])),2),flush=True)
for cn in classes:
    c=CL.index(cn)
    for temp,top_p in SET:
        XS,YS=sample(net,torch.full((K,),c),temp,2,top_p=top_p,struct=True)
        rows.append((f'{cn} T={temp} top_p={top_p}',[[list(zip(s[0],s[1])) for s in to_strokes(XS[i],YS[i])] for i in range(K)]))
im=Image.new('L',(K*S,len(rows)*(S+12)),255); dr=ImageDraw.Draw(im)
for r,(name,gs) in enumerate(rows):
    dr.text((2,r*(S+12)),name,fill=0)
    for k,g in enumerate(gs): im.paste(tile(g,S),(k*S,r*(S+12)+12))
im.save(sys.argv[3]); print('ok')
