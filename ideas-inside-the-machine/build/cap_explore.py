from lenslib import *
C='Tokyo Cairo Moscow Berlin Rome Madrid London Paris Beijing Athens Dublin Vienna Lima Havana Nairobi Bangkok Baghdad Tehran Ottawa Stockholm Oslo Warsaw Lisbon Seoul Delhi'.split()
for name,T in (('V1','{} is the capital of'),('V2','The city of {} is the capital of'),('V3','{} is the capital city of')):
    print('\n',name,T)
    for c in C:
        p=T.format(c); ids,res,logits=run(p); P=logits[-1].softmax(-1)
        n=len(tok(' '+c if name=='V2' else c).input_ids)
        print(f"  {c:10s} ntok={n} ",[(tok.decode(i),round(pp.item(),2)) for pp,i in zip(*P.topk(3))])
