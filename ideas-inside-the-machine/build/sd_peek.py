import sys, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from sdlib import *
from PIL import Image
pipe=load(4); d=torch.load('/home/user/ai-ideas-demo/build/data/sd_out/seq_0_1.pt',weights_only=False)
a=Image.new('RGB',(15*130,2*130),'white')
for k,(step,cv,x0) in enumerate(d['kept']):
    a.paste(decode(pipe,cv.float()).resize((128,128),Image.LANCZOS),(k*130,0)); a.paste(decode(pipe,x0.float()).resize((128,128),Image.LANCZOS),(k*130,130)); print(k,flush=True)
a.paste(decode(pipe,d['final']).resize((128,128),Image.LANCZOS),(14*130,0))
a.save('/tmp/claude-0/s/943586826871/scratchpad/shots/sd_peek.png')
