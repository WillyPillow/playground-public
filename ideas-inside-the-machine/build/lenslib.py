import torch
from transformers import GPT2LMHeadModel, GPT2TokenizerFast
torch.set_num_threads(4)
tok=GPT2TokenizerFast.from_pretrained('openai-community/gpt2-large'); model=GPT2LMHeadModel.from_pretrained('openai-community/gpt2-large').eval()
NL=36
def run(prompt, patch=None):
    """Returns ids, residual stream [37 x seq x d] (0 = embeddings, k = after block k, all pre-ln_f), final logits.
    patch=(depth,pos,vec) overwrites the residual stream at that depth/position."""
    ids=tok(prompt,return_tensors='pt').input_ids
    res=[None]*(NL+1); hooks=[]
    def mk(k):
        def hk(m,i,o):
            if patch is not None and patch[0]==k:
                o=o.clone(); o[0,patch[1]]=patch[2]
                res[k]=o[0].detach().clone(); return o
            res[k]=o[0].detach().clone()
        return hk
    hooks.append(model.transformer.drop.register_forward_hook(mk(0)))
    for k in range(NL): hooks.append(model.transformer.h[k].register_forward_hook(mk(k+1)))
    with torch.no_grad(): out=model(ids)
    for h in hooks: h.remove()
    return ids[0], torch.stack(res), out.logits[0]
def lens_probs(resid_last):
    with torch.no_grad(): return model.lm_head(model.transformer.ln_f(resid_last)).softmax(-1)
