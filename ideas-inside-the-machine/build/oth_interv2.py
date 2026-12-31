import sys, time, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from oth_interv import *
G,C=cases(120,seed=999)
toks=torch.tensor([[TOK[sq] for sq in G[gi][0][:59]] for gi,_,_,_ in C]); ts=[c[1] for c in C]; sqs=[c[2] for c in C]; le=[c[3] for c in C]
def run(edit):
    out=[]
    with torch.no_grad():
        for i in range(0,len(C),120):
            e=None if edit is None else make_edit(ts[i:i+120],sqs[i:i+120],*edit)
            out.append(m.forward(toks[i:i+120],e)[0][torch.arange(len(ts[i:i+120])),torch.tensor(ts[i:i+120])])
    return torch.cat(out)
for layers in ([2],[3],[4],[3,4],[2,3,4],[4,5]):
    for alpha in (3.0,5.0,7.0,10.0):
        lg=run((layers,alpha)); print('edit after layers',[l+1 for l in layers],'alpha',alpha,'-> average errors',round(errors(lg,le),3),flush=True)
