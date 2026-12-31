# Put the one-phrase pictures on the page: six versions of one request, same static (seed 1), same settings as the rest of 5B.
import json, os
from PIL import Image
OUT='/home/user/ai-ideas-demo/build/data/sd_out/'; SITE='/home/user/ai-ideas-demo/site/'
BASE='a photograph of a wooden cabin by a lake'
V=[('at noon','The starting point. Flat midday light, a cabin over the water, a tall pine in the middle and a branch across the top-left corner. Most of that layout carries over to the others, because they share the same static.'),
   ('at sunset','The sky has gone pink, and the lake has gone pink with it. The pine and the cabin have turned to silhouettes, as they would with the light behind them.'),
   ('at night','A deep blue sky. The lamps are lit inside the cabin, and the same warm light is on the deck and in the water below it.'),
   ('in thick fog','The hills and the far shore are gone and the pine has faded to a ghost. The nearer things are clearer than the far ones, as in real fog.'),
   ('in deep snow','Snow on the ground, on the roofs and on every branch. This time the layout moved as well: the lake is under the snow and there are two cabins.'),
   ('in autumn','The branch in the corner now carries orange leaves, and the trees on the far shore have turned with it.')]
tot=0
for k,(lab,note) in enumerate(V):
    f=f'{OUT}edit_0_plain_s1_{k}.png'; o=f'{SITE}sd/e0_{k}.webp'
    Image.open(f).resize((384,384),Image.LANCZOS).save(o,quality=80,method=6); tot+=os.path.getsize(o)
d=json.load(open(SITE+'sd.json'))
d['edit']={'base':BASE,'seed':1,'variants':[{'label':l,'note':n} for l,n in V]}
json.dump(d,open(SITE+'sd.json','w'),separators=(',',':'),ensure_ascii=False)
print('wrote',len(V),'pictures',tot,'bytes; sd.json',os.path.getsize(SITE+'sd.json'))
