# Record fresh random Othello games through Othello-GPT for the page: its next-move predictions, the board read out of its
# activations after every layer, and its predictions after flipping each disc in turn inside it.
import sys, json, base64, math, torch, numpy as np
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from oth_interv import *                      # m (model), P (probes), make_edit, Board, full_games, STOI, TOK
NG=int(sys.argv[1]) if len(sys.argv)>1 else 6; SEED=20261218; LAYER=4; ALPHA=4.0
G=full_games(NG,seed=SEED); B=Board(); out=[]; chk=[]
def entries(logits,n_legal):
    p=logits[1:].softmax(0); order=p.argsort(descending=True).tolist()
    k=min(40,max(n_legal,int((p>=0.01).sum())))
    rec=[k]
    for i in order[:k]: rec+=[STOI[i],max(1,min(255,round(float(p[i])*255)))]
    return rec
tot_rec=0; top1=0; exact=0; npos=0
for gi,(mv,bs,pl,lg) in enumerate(G):
    toks=torch.tensor([[TOK[s] for s in mv[:59]]])
    with torch.no_grad(): logits,res=m.forward(toks)
    # the board read out of the activations after every layer: class (0 empty, 1 mine, 2 theirs) and how sure
    read=np.zeros((9,59,64),dtype=np.uint8); right=[]
    for L in range(9):
        z=(res[L][0]@P[L]['W']+P[L]['b']).view(59,64,3).softmax(-1); conf,cls=z.max(-1)
        lvl=(conf>=0.6).int()+(conf>=0.8).int()+(conf>=0.95).int()
        read[L]=(cls+4*lvl).numpy().astype(np.uint8)
        truth=torch.tensor([[0 if bs[t][s]==0 else 1 if bs[t][s]==pl[t] else 2 for s in range(64)] for t in range(59)])
        right.append((cls==truth).sum(1).tolist())
    nib=read.reshape(-1); packed=(nib[0::2]|(nib[1::2]<<4)).astype(np.uint8)
    flips=[]; ways=4.0; logways=math.log10(4)
    for t in range(59):
        b=bs[t]; p=pl[t]; legal=lg[t]; logways+=math.log10(len(legal)) if t<59 else 0
        flips+=entries(logits[0,t],len(legal)); tot_rec+=1
        n=len(legal); top=set(STOI[i-1] for i in logits[0,t,1:].topk(n).indices.add(1).tolist())
        npos+=1; exact+=top==set(legal); top1+=STOI[int(logits[0,t,1:].argmax())] in legal
        occ=[s for s in range(64) if b[s]!=0]
        with torch.no_grad():
            lg2=m.forward(toks[:,:t+1].repeat(len(occ),1),make_edit([t]*len(occ),occ,[LAYER],ALPHA))[0][:,t]
        for j,s in enumerate(occ):
            e=list(b); e[s]=-e[s]; flips+=entries(lg2[j],len(B.legal(p,e))); tot_rec+=1
    # note: the last log10 term above counts the choice at each of moves 2..60; move 1 has 4 choices
    out.append({'moves':mv,'read':base64.b64encode(packed.tobytes()).decode(),'flips':base64.b64encode(bytes(flips)).decode(),'log10ways':round(logways,1)})
    chk.append({'boards':bs[:59],'player':pl[:59],'legal':lg[:59],'right':right})
    print('game',gi,'flip bytes',len(flips),'1 in 10^',round(logways,1),flush=True)
st=json.load(open('/home/user/ai-ideas-demo/build/data/oth_flip_stats.json'))
D={'games':out,'editLayer':LAYER+1,
   'probe':[{'sq':round(float(P[L]['acc']),4),'board':round(float(P[L]['exact']),4)} for L in range(9)],
   'probeTrain':5000,'probeTest':500,
   'legal':{'n':3540,'ok':3540,'games':60},
   'flip':{'n':st['n'],'exact':st['flip']['exactEdited'],'exactNone':st['none']['exactEdited'],'exactRand':st['rand']['exactEdited'],
           'err':st['flip']['errEdited'],'errNone':st['none']['errEdited'],'errRand':st['rand']['errEdited'],'stillReal':st['rand']['exactReal']},
   'here':{'positions':npos,'top1':top1,'exact':exact},'params':int(sum(v.numel() for k,v in m.sd.items() if 'mask' not in k and 'IGNORE' not in k))}
s=json.dumps(D,separators=(',',':')); open('/home/user/ai-ideas-demo/site/othello.json','w').write(s)
json.dump(chk,open('/tmp/claude-0/s/943586826871/scratchpad/oth_chk.json','w'))
print('othello.json',len(s),'bytes; records',tot_rec,'; here',D['here'],'; params',D['params'])
