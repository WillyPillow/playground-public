# What a flip does under the hood, measured on the same 1,494 fresh edits as oth_final.py:
# how big the push is next to the numbers it is added to, and what the read-out says straight after it and two layers on.
import sys, json, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from oth_interv import *
LAYER=4; ALPHA=4.0
G,C=cases(250,seed=4242); n=len(C); print(n,'edits',flush=True)
toks=torch.tensor([[TOK[sq] for sq in G[gi][0][:59]] for gi,_,_,_ in C]); ts=torch.tensor([c[1] for c in C]); sqs=torch.tensor([c[2] for c in C]); rows=torch.arange(n)
def read(res,L):                                  # class per square at each case's position: 0 empty, 1 mine, 2 theirs
    return (res[L][rows,ts]@P[L]['W']+P[L]['b']).view(n,64,3).argmax(-1)
with torch.no_grad():
    _,r0=m.forward(toks)
    _,r1=m.forward(toks,make_edit(ts,sqs,[LAYER],ALPHA))
v0=r0[LAYER+1][rows,ts]; v1=r1[LAYER+1][rows,ts]; step=v1-v0
W=P[LAYER+1]['W']; b=P[LAYER+1]['b']; d=(W[:,sqs*3+1]-W[:,sqs*3+2]).T; bd=b[sqs*3+1]-b[sqs*3+2]
m0=(v0*d).sum(1)+bd; m1=(v1*d).sum(1)+bd
q=lambda x:[round(float(t),3) for t in torch.quantile(x,torch.tensor([.1,.5,.9]))]
out={'n':n}
out['ratio_after_over_before']=q(m1/m0)
rel=step.norm(dim=1)/v0.norm(dim=1); out['push_size_rel']=q(rel)
cos=torch.nn.functional.cosine_similarity(v0,v1,dim=1); out['cos_before_after']=q(cos)
# earlier positions and other layers untouched?
out['max_change_before_edit_layer']=float((r1[:LAYER+1]-r0[:LAYER+1]).abs().max())
mask=torch.ones(n,59,dtype=torch.bool); mask[rows,ts]=False
out['max_change_other_positions_at_edit_layer']=float((r1[LAYER+1]-r0[LAYER+1])[mask].abs().max())
truth=torch.tensor([[0 if G[gi][1][t][s]==0 else 1 if G[gi][1][t][s]==G[gi][2][t] else 2 for s in range(64)] for gi,t,_,_ in C])
want=truth.clone(); want[rows,sqs]=3-truth[rows,sqs]                      # the edited board, in mine/theirs terms
for name,L in (('layer5',LAYER+1),('layer6',6),('layer7',7),('layer8',8)):
    a=read(r0,L); e=read(r1,L)
    tgt=e[rows,sqs]==want[rows,sqs]; before_ok=a[rows,sqs]==truth[rows,sqs]
    others=(e!=a); others[rows,sqs]=False; oc=others.sum(1).float()
    out[name]={'flipped_square_reads_flipped':round(float(tgt.float().mean()),4),'it_read_right_before':round(float(before_ok.float().mean()),4),
               'other_squares_changed_mean':round(float(oc.mean()),3),'cases_no_other_change':round(float((oc==0).float().mean()),4),
               'whole_board_matches_edited':round(float((e==want).all(1).float().mean()),4),'whole_board_matched_real_before':round(float((a==truth).all(1).float().mean()),4)}
print(json.dumps(out,indent=1)); json.dump(out,open('/home/user/ai-ideas-demo/build/data/oth_hood.json','w'))
