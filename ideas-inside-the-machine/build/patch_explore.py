import torch, numpy as np, sys
from transformers import GPT2LMHeadModel, GPT2TokenizerFast
torch.set_num_threads(4)
tok=GPT2TokenizerFast.from_pretrained('openai-community/gpt2-large'); model=GPT2LMHeadModel.from_pretrained('openai-community/gpt2-large').eval()
def run(prompt, patch=None):
    ids=tok(prompt,return_tensors='pt').input_ids
    hooks=[]
    if patch is not None:
        L,pos,vec=patch
        if L==0:
            def hk(m,i,o): o=o.clone(); o[0,pos]=vec; return o
            hooks.append(model.transformer.drop.register_forward_hook(hk))
        else:
            def hk(m,i,o):
                if isinstance(o,tuple):
                    h=o[0].clone(); h[0,pos]=vec; return (h,)+tuple(o[1:])
                h=o.clone(); h[0,pos]=vec; return h
            hooks.append(model.transformer.h[L-1].register_forward_hook(hk))
    with torch.no_grad(): out=model(ids,output_hidden_states=True)
    for h in hooks: h.remove()
    return ids[0],out
def subj_last(prompt,subj):
    ids=tok(prompt).input_ids
    n=len(tok(subj).input_ids)
    return n-1, [tok.decode(i) for i in ids]
def exp(rec,rsub,don,dsub):
    rp,rt=subj_last(rec,rsub); dp,dt=subj_last(don,dsub)
    _,ro=run(rec); _,do=run(don)
    ra=ro.logits[0,-1].argmax().item(); da=do.logits[0,-1].argmax().item()
    print('\nREC',rt,'pos',rp,repr(tok.decode(ra)),'| DON',dt,'pos',dp,repr(tok.decode(da)))
    line=[]
    for L in range(0,37):
        vec=do.hidden_states[L][0,dp]
        _,po=run(rec,(L,rp,vec)); P=po.logits[0,-1].softmax(-1)
        line.append((L,round(P[ra].item(),2),round(P[da].item(),2),tok.decode(P.argmax().item())))
    print(' '.join(f'L{L}:{a:.2f}/{b:.2f}{t}' for L,a,b,t in line))
T='{} is located in the country of'
TA='{} are located in the country of'
S={'fuji':'Mount Fuji','giza':'The pyramids of Giza','wall':'The Great Wall','eiffel':'The Eiffel Tower','col':'The Colosseum','ben':'Big Ben','krem':'The Kremlin','opera':'The Sydney Opera House'}
for k in ('eiffel','col','ben','krem'):
    ids,o=run(T.format(S[k])); P=o.logits[0,-1].softmax(-1); print(k,[(tok.decode(i),round(p.item(),2)) for p,i in zip(*P.topk(4))])
exp(T.format(S['fuji']),S['fuji'],TA.format(S['giza']),S['giza'])
exp(T.format(S['fuji']),S['fuji'],T.format(S['wall']),S['wall'])
exp(TA.format(S['giza']),S['giza'],T.format(S['fuji']),S['fuji'])
exp(T.format(S['eiffel']),S['eiffel'],TA.format(S['giza']),S['giza'])
exp(T.format(S['fuji']),S['fuji'],T.format(S['eiffel']),S['eiffel'])
exp(T.format(S['eiffel']),S['eiffel'],T.format(S['fuji']),S['fuji'])
C='{} is located in the city of'
exp(C.format(S['eiffel']),S['eiffel'],C.format(S['col']),S['col'])
exp(C.format(S['col']),S['col'],C.format(S['eiffel']),S['eiffel'])
