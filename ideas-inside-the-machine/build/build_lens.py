import json, os
from lenslib import *
clean=lambda t: t.replace('\n','\\n')
def toks(ids): return [clean(tok.decode(i)) for i in ids]
LENS=["The Eiffel Tower is located in the city of","Michael Jordan plays the sport of","Albert Einstein developed the theory of","The opposite of hot is","Water is made of hydrogen and","Two plus two equals"]
out=dict(model='GPT-2 Large (OpenAI, 2019), 774M parameters, 36 layers',layers=NL,lens=[])
for p in LENS:
    ids,res,logits=run(p); P=lens_probs(res[:,-1]); true=logits[-1].softmax(-1)
    assert (P[-1]-true).abs().max()<1e-4
    f=true.argmax().item()
    depths=[[[clean(tok.decode(i)),round(pp.item(),4)] for pp,i in zip(*P[l].topk(5))] for l in range(NL+1)]
    out['lens'].append(dict(prompt=p,tokens=toks(ids),answer=clean(tok.decode(f)),pAnswer=[round(P[l,f].item(),4) for l in range(NL+1)],depths=depths))
    print(p,'->',tok.decode(f),round(true[f].item(),3),flush=True)
T='The city of {} is the capital of'
REC='Tokyo'; DON=['Paris','Cairo','Oslo']
rids,rres,rlog=run(T.format(REC)); rP=rlog[-1].softmax(-1); ra=rP.argmax().item()
n=len(rids); SP=3
assert tok.decode(rids[SP]).strip()==REC
out['patch']=dict(template=T,subjPos=SP,recipient=dict(word=REC,prompt=T.format(REC),tokens=toks(rids),answer=clean(tok.decode(ra)),baseline=round(rP[ra].item(),4),
                  top=[[clean(tok.decode(i)),round(pp.item(),4)] for pp,i in zip(*rP.topk(4))]),donors=[])
for d in DON:
    dids,dres,dlog=run(T.format(d)); dP=dlog[-1].softmax(-1); da=dP.argmax().item()
    assert len(dids)==n and tok.decode(dids[SP]).strip()==d
    pr=[];pd=[];top=[]
    for pos in range(SP,n):
        a=[];b=[];c=[]
        for L in range(NL+1):
            _,_,pl=run(T.format(REC),(L,pos,dres[L,pos])); P=pl[-1].softmax(-1); t=P.argmax().item()
            a.append(round(P[ra].item(),4)); b.append(round(P[da].item(),4)); c.append([clean(tok.decode(t)),round(P[t].item(),4)])
        pr.append(a);pd.append(b);top.append(c)
        print(d,'pos',pos,repr(tok.decode(rids[pos])),'pDon:',' '.join(f'{v:.2f}' for v in b),flush=True)
    out['patch']['donors'].append(dict(word=d,prompt=T.format(d),tokens=toks(dids),answer=clean(tok.decode(da)),baseline=round(dP[da].item(),4),pRec=pr,pDon=pd,top=top))
json.dump(out,open('../full/lens.json','w'),separators=(',',':'))
print('bytes',os.path.getsize('../full/lens.json'))
