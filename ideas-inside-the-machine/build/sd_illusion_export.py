# Flip illusions for exhibit 5B, cut out of Figure 7 of Burgert, Li, Leite, Ranasinghe and Ryoo,
# "Diffusion Illusions: Hiding Images in Plain Sight" (arXiv 2312.03817), which arXiv lists under CC BY 4.0.
# The figure is a downloaded file: it is only opened as an image here. Changes made: cropped to one picture each, saved as WebP.
#   python3 -I sd_illusion_export.py
import json
from PIL import Image
SRC='/home/user/ai-ideas-demo/build/data/di/rearrangeFlipIllusion.png'; SITE='/home/user/ai-ideas-demo/site/'
ITEMS=[((43,259,469,685),'an elephant','a dog','The trunk of one is the muzzle of the other. The elephant\u2019s legs become the dog\u2019s floppy ears.'),
       ((533,259,959,685),'a penguin','a giraffe','The penguin\u2019s white front is the giraffe\u2019s long face. Its flippers become the giraffe\u2019s ears.'),
       ((1023,260,1446,684),'a rabbit','a duck','One of the rabbit\u2019s ears is the duck\u2019s bill. The other is its neck.')]
im=Image.open(SRC).convert('RGB'); out=[]; total=0
for k,(box,up,down,note) in enumerate(ITEMS):
    c=im.crop(box); s=min(c.size); c=c.crop((0,0,s,s)); f=f'sd/il_{k}.webp'
    c.save(SITE+f,'WEBP',quality=90,method=6); import os; total+=os.path.getsize(SITE+f)
    out.append({'f':f,'up':up,'down':down,'note':note,'size':s})
d=json.load(open(SITE+'sd.json')); d['illusions']=out
json.dump(d,open(SITE+'sd.json','w'),separators=(',',':')); print(len(out),'pictures',total,'bytes',[o['size'] for o in out])
