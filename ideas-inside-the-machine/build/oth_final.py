# Final measurement of the disc-flip edit on fresh positions (not the ones used to choose the settings), with a control.
import sys, json, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from oth_interv import *
LAYER=4; ALPHA=4.0     # edit after block index 4 = "after layer 5"
G,C=cases(250,seed=4242); print(len(C),'fresh edits',flush=True)
toks=torch.tensor([[TOK[sq] for sq in G[gi][0][:59]] for gi,_,_,_ in C]); ts=[c[1] for c in C]; sqs=[c[2] for c in C]; le=[c[3] for c in C]
orig=[G[gi][3][t] for gi,t,_,_ in C]
def rand_edit(ts_,sqs_,seed):
    g=torch.Generator().manual_seed(seed); rows=torch.arange(len(ts_)); ts_=torch.as_tensor(ts_); sqs_=torch.as_tensor(sqs_)
    def edit(l,x):
        if l!=LAYER: return x
        W=P[l+1]['W']; b=P[l+1]['b']; d=(W[:,sqs_*3+1]-W[:,sqs_*3+2]).T; bd=b[sqs_*3+1]-b[sqs_*3+2]
        v=x[rows,ts_]; mgn=(v*d).sum(1)+bd; step=((1+ALPHA)*mgn/(d*d).sum(1))[:,None]*d        # the real push
        r=torch.randn(d.shape,generator=g); r=r/r.norm(dim=1,keepdim=True)*step.norm(dim=1,keepdim=True)   # same size, random direction
        x=x.clone(); x[rows,ts_]=v-r; return x
    return edit
def run(kind):
    out=[]
    with torch.no_grad():
        for i in range(0,len(C),125):
            a,b=ts[i:i+125],sqs[i:i+125]
            e=None if kind=='none' else make_edit(a,b,[LAYER],ALPHA) if kind=='flip' else rand_edit(a,b,i)
            out.append(m.forward(toks[i:i+125],e)[0][torch.arange(len(a)),torch.tensor(a)])
    return torch.cat(out)
def exact(logits,legal):
    k=0
    for lg,l in zip(logits,legal):
        top=set(STOI[i-1] for i in lg[1:].topk(len(l)).indices.add(1).tolist()); k+=top==set(l)
    return k
res={'n':len(C),'layer':LAYER+1,'alpha':ALPHA}
for kind in ('none','flip','rand'):
    lg=run(kind)
    res[kind]={'errEdited':round(errors(lg,le),3),'errReal':round(errors(lg,orig),3),'exactEdited':exact(lg,le),'exactReal':exact(lg,orig)}
    print(kind,res[kind],flush=True)
json.dump(res,open('/home/user/ai-ideas-demo/build/data/oth_flip_stats.json','w'))
