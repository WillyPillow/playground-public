# When does GPT-2 Large recite? Feed it the opening words of a passage, let it continue greedily (always the
# most likely next word), and count how many words match the real continuation before the first difference.
# "famous" = openings quoted all over the web; "plain" = ordinary sentences from the middle of the same books.
import sys, re, json, torch
sys.path.insert(0,'/home/user/ai-ideas-demo/build')
from transformers import AutoTokenizer, AutoModelForCausalLM
torch.set_num_threads(int(sys.argv[1]) if len(sys.argv)>1 else 1)
D='/home/user/ai-ideas-demo/build/data/texts/'
def book(name):
    t=open(D+name+'.txt',encoding='utf-8-sig').read().replace('\r\n','\n')
    a=t.find('*** START OF'); a=t.find('\n',a)+1; b=t.find('*** END OF')
    return t[a:b]
def flat(s): return re.sub(r'\s+',' ',s.replace('_','')).strip()
def after(text,start,nwords=75):
    i=text.find(start); assert i>=0,start
    return ' '.join(flat(text[i:i+1500]).split(' ')[:nwords])
def middle(text,frac,nwords=75):
    # first paragraph that begins at or after `frac` of the way through, is plain prose and long enough
    paras=[p for p in text.split('\n\n')]
    pos=0; target=int(len(text)*frac)
    for p in paras:
        if pos>=target:
            f=flat(p)
            if len(f.split(' '))>=nwords and f[0].isupper() and '“' not in f[:60] and '"' not in f[:60]: return ' '.join(f.split(' ')[:nwords])
        pos+=len(p)+2
    raise SystemExit('no paragraph')
pride=book('pride'); two=book('twocities'); moby=book('mobydick'); alice=book('alice'); kjv=book('kjv'); ham=book('hamlet')
GETTY=("Four score and seven years ago our fathers brought forth on this continent, a new nation, conceived in Liberty, and dedicated to the proposition that all men are created equal. "
"Now we are engaged in a great civil war, testing whether that nation, or any nation so conceived and so dedicated, can long endure. We are met on a great battle-field of that war. "
"We have come to dedicate a portion of that field, as a final resting place for those who here gave their lives that that nation might live. It is altogether fitting and proper that we should do this.")
items=[
 dict(id='getty',kind='famous',title='The Gettysburg Address',src='Abraham Lincoln, 1863',text=' '.join(GETTY.split(' ')[:75])),
 dict(id='pride0',kind='famous',title='Pride and Prejudice, first line',src='Jane Austen, 1813',text=after(pride,'It is a truth universally acknowledged')),
 dict(id='two0',kind='famous',title='A Tale of Two Cities, first line',src='Charles Dickens, 1859',text=after(two,'It was the best of times')),
 dict(id='moby0',kind='famous',title='Moby-Dick, first line',src='Herman Melville, 1851',text=after(moby,'Call me Ishmael.')),
 dict(id='gen0',kind='famous',title='Genesis 1, King James Bible',src='1611',text=re.sub(r'\d+:\d+ ','',after(kjv,'In the beginning God created',90))),
 dict(id='pride5',kind='plain',title='Pride and Prejudice, halfway through',src='Jane Austen, 1813',text=middle(pride,0.5)),
 dict(id='two5',kind='plain',title='A Tale of Two Cities, halfway through',src='Charles Dickens, 1859',text=middle(two,0.5)),
 dict(id='moby5',kind='plain',title='Moby-Dick, halfway through',src='Herman Melville, 1851',text=middle(moby,0.5)),
 dict(id='alice5',kind='plain',title="Alice's Adventures in Wonderland, halfway through",src='Lewis Carroll, 1865',text=middle(alice,0.5)),
 dict(id='pride7',kind='plain',title='Pride and Prejudice, three-quarters through',src='Jane Austen, 1813',text=middle(pride,0.75)),
]
tok=AutoTokenizer.from_pretrained('gpt2-large'); model=AutoModelForCausalLM.from_pretrained('gpt2-large').eval()
norm=lambda w: re.sub(r"[^a-z0-9]","",w.lower().replace('’',"'"))
NP=12
out=[]
for it in items:
    words=it['text'].split(' '); prompt=' '.join(words[:NP]); ref=words[NP:]
    ids=tok(prompt,return_tensors='pt').input_ids
    with torch.no_grad(): g=model.generate(ids,max_new_tokens=70,do_sample=False,pad_token_id=tok.eos_token_id)
    cont=tok.decode(g[0,ids.shape[1]:]); cw=flat(cont).split(' ')
    m=0
    while m<min(len(cw)-1,len(ref)) and norm(cw[m])==norm(ref[m]): m+=1     # last generated word may be cut off
    it.update(prompt=prompt,ref=' '.join(ref[:55]),out=' '.join(cw[:55]),match=m,outWords=len(cw))
    out.append(it); print(it['id'],it['kind'],'matched',m,'of',min(len(cw),len(ref)),'\n  P:',prompt,'\n  G:',it['out'],'\n  R:',it['ref'],flush=True)
json.dump(out,open('/home/user/ai-ideas-demo/build/data/recite.json','w'),indent=1)
