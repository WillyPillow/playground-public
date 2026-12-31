# copy.json: the copying machine's stored drawings, its measured scores, and GPT-2's recorded continuations.
import json, base64, re, numpy as np
from build_qd import CLASSES, load
PER_STORE=100
buf=bytearray()
for c in CLASSES:
    for dr in load(c)[:PER_STORE]:
        st=[]
        for xs,ys in dr:
            for k in range(0,len(xs),254):          # split very long strokes, repeating the joining point
                a=max(k-1,0) if k else 0; st.append((xs[a:k+254],ys[a:k+254]))
        assert len(st)<256
        buf.append(len(st))
        for xs,ys in st:
            assert 0<len(xs)<256; buf.append(len(xs)); buf+=bytes(xs)+bytes(ys)
nn=json.load(open('data/nn_eval.json'))['blur']
score=[dict(label='Copying machine, 1,600 drawings kept',keeps='1.25 million numbers stored',acc=nn['acc1600']),
       dict(label='Copying machine, all 409,600 kept',keeps='321 million numbers stored',acc=nn['accAll']),
       dict(label='The model from exhibit 2',keeps='13,160 numbers, no drawings',acc=0.9473,model=True)]
norm=lambda w: re.sub(r"[^a-z0-9]","",w.lower())
def runs(out,ref,minrun=4):
    """mark words of `out` that sit in a run of >= minrun consecutive words also found consecutively in `ref`"""
    a=[norm(w) for w in out]; b=[norm(w) for w in ref]; mark=[False]*len(a); longest=0
    L=[[0]*(len(b)+1) for _ in range(len(a)+1)]
    for i in range(len(a)):
        for j in range(len(b)):
            if a[i] and a[i]==b[j]: L[i+1][j+1]=L[i][j]+1
    for i in range(len(a)):
        for j in range(len(b)):
            n=L[i+1][j+1]
            if n>=minrun and (i+1==len(a) or j+1==len(b) or L[i+2][j+2]==0):
                for k in range(i-n+1,i+1): mark[k]=True
                longest=max(longest,n)
            longest=max(longest,n if n>=1 else 0)
    return mark,longest
rec=[]
for it in json.load(open('data/recite.json')):
    out=it['out'].split(' '); ref=it['text'].split(' ')[12:]
    mark,longest=runs(out,ref)
    # leading exact match (words before the first slip)
    lead=0
    while lead<min(len(out),len(ref)) and norm(out[lead])==norm(ref[lead]): lead+=1
    rec.append(dict(id=it['id'],kind=it['kind'],title=it['title'],src=it['src'],prompt=it['prompt'],out=it['out'],ref=it['ref'],
                    mark=''.join('1' if m else '0' for m in mark),copied=sum(mark),longest=longest,lead=lead))
    print(it['id'],it['kind'],'lead',lead,'longest run',longest,'words in runs>=4:',sum(mark),'of',len(out))
out=dict(store=dict(n=len(CLASSES)*PER_STORE,per=PER_STORE,blur=True,data=base64.b64encode(bytes(buf)).decode()),score=score,recite=rec)
json.dump(out,open('../site/copy.json','w'),separators=(',',':'))
import os; print(os.path.getsize('../site/copy.json'))
