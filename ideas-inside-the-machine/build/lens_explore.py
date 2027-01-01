import torch, numpy as np
from transformers import GPT2LMHeadModel, GPT2TokenizerFast
torch.set_num_threads(2)
tok=GPT2TokenizerFast.from_pretrained('openai-community/gpt2-large'); model=GPT2LMHeadModel.from_pretrained('openai-community/gpt2-large').eval()
def lens(prompt,show=True):
    ids=tok(prompt,return_tensors='pt').input_ids
    with torch.no_grad():
        out=model(ids,output_hidden_states=True)
        hs=torch.stack([h[0,-1] for h in out.hidden_states])      # 37 x d
        logits=model.lm_head(model.transformer.ln_f(hs)); P=logits.softmax(-1)
    final=P[-1].argmax().item()
    if show:
        print('\n##',prompt,'->',repr(tok.decode(final)),f'{P[-1,final]:.2f}', '| top5:',[ (tok.decode(i),round(p.item(),2)) for p,i in zip(*P[-1].topk(5))])
        for l in range(0,37,3):
            top=P[l].topk(4); print(f'  L{l:2d} p(final)={P[l,final]:.3f} ', [tok.decode(i) for i in top.indices])
    return P,final
for p in ["The Eiffel Tower is located in the city of","The Colosseum is located in the city of","Big Ben is located in the city of","The Kremlin is located in the city of","The opposite of hot is","The capital of France is","The currency used in Japan is the","Water is made of hydrogen and","The first man to walk on the moon was Neil","Michael Jordan plays the sport of","The Great Wall is located in the country of","A baby cat is called a","The Statue of Liberty is located in the city of New","The Golden Gate Bridge is located in the city of San","The Sydney Opera House is located in the country of","Mount Fuji is located in the country of","The Taj Mahal is located in the country of","The pyramids of Giza are located in the country of"]:
    lens(p)
