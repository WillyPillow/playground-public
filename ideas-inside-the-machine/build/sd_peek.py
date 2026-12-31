import sys, torch
sys.path.insert(0,'.')
from sdlib import *
from PIL import Image
pipe=load(4); d=torch.load('data/sd_out/seq_0_1.pt',weights_only=False)
a=Image.new('RGB',(15*130,2*130),'white')
for k,(step,cv,x0) in enumerate(d['kept']):
    a.paste(decode(pipe,cv.float()).resize((128,128),Image.LANCZOS),(k*130,0)); a.paste(decode(pipe,x0.float()).resize((128,128),Image.LANCZOS),(k*130,130)); print(k,flush=True)
a.paste(decode(pipe,d['final']).resize((128,128),Image.LANCZOS),(14*130,0))
a.save('data/sd_peek.png')
