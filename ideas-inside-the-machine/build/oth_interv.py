# Does editing the board inside Othello-GPT change the moves it predicts? Flip one disc's colour in the model's
# activations (along the probe's mine-vs-theirs direction) and compare its predictions with the rules applied to the edited board.
import sys, time, random, torch, numpy as np
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from othlib import *
torch.set_num_threads(4)
m=OthelloGPT(); P=torch.load('/home/user/ai-ideas-demo/build/data/oth_probes.pt')
def make_edit(ts,sqs,layers,alpha):
    """ts, sqs: per-row position and square. layers: block indices (0..7) after which to edit."""
    rows=torch.arange(len(ts)); ts=torch.as_tensor(ts); sqs=torch.as_tensor(sqs)
    def edit(l,x):
        if l not in layers: return x
        W=P[l+1]['W']; b=P[l+1]['b']
        d=(W[:,sqs*3+1]-W[:,sqs*3+2]).T; bd=b[sqs*3+1]-b[sqs*3+2]          # [B,512]
        v=x[rows,ts]; mgn=(v*d).sum(1)+bd
        x=x.clone(); x[rows,ts]=v-((1+alpha)*mgn/(d*d).sum(1))[:,None]*d
        return x
    return edit
def cases(n_games,seed,per=6):
    rng=random.Random(seed); G=full_games(n_games,seed=seed); out=[]
    B=Board()
    for gi,g in enumerate(G):
        for t in rng.sample(range(4,57),per):
            b=g[1][t]; p=g[2][t]; occ=[s for s in range(64) if b[s]!=0]; rng.shuffle(occ)
            for s in occ:
                e=list(b); e[s]=-e[s]; le=B.legal(p,e)
                if le and set(le)!=set(g[3][t]): out.append((gi,t,s,le)); break
    return G,out
def errors(logits,case_legal):
    tot=0
    for lg,le in zip(logits,case_legal):
        n=len(le); top=set(STOI[i-1] for i in lg[1:].topk(n).indices.add(1).tolist()); tot+=2*(n-len(top&set(le)))
    return tot/len(case_legal)
if __name__=='__main__':
    G,C=cases(120,seed=999); print(len(C),'test edits',flush=True)
    toks=torch.tensor([[TOK[sq] for sq in G[gi][0][:59]] for gi,_,_,_ in C]); ts=[c[1] for c in C]; sqs=[c[2] for c in C]; le=[c[3] for c in C]
    rows=torch.arange(len(C))
    def run(edit):
        out=[]
        with torch.no_grad():
            for i in range(0,len(C),120):
                e=None if edit is None else make_edit(ts[i:i+120],sqs[i:i+120],*edit)
                out.append(m.forward(toks[i:i+120],e)[0][torch.arange(len(ts[i:i+120])),torch.tensor(ts[i:i+120])])
        return torch.cat(out)
    base=run(None); print('no edit: average errors against the edited board',round(errors(base,le),3),flush=True)
    orig=[G[gi][3][t] for gi,t,_,_ in C]; print('no edit: average errors against the real board',round(errors(base,orig),3),flush=True)
    t0=time.time()
    for layers in ([4],[5],[3,4,5,6,7],[4,5,6,7],[5,6,7],[2,3,4,5,6,7],[4,5,6]):
        for alpha in (1.0,2.0,4.0):
            lg=run((layers,alpha)); print('edit after layers',[l+1 for l in layers],'alpha',alpha,'-> average errors',round(errors(lg,le),3),' t',round(time.time()-t0),flush=True)
