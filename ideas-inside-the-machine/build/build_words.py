import numpy as np, pickle, re, json, base64
from wordfreq import top_n_list
from sklearn.manifold import TSNE
words,V=pickle.load(open('data/glove120k.pkl','rb'))
gidx={w:i for i,w in enumerate(words)}

BLOCK=set('''fuck fucking fucked shit shitty bitch bitches cunt dick cock pussy ass asshole porn porno pornography sex sexy sexual sexually rape raped rapist nigger nigga fag faggot slut whore nude naked penis vagina anal orgasm masturbation boobs tits nazi nazis hitler retard retarded damn bastard piss pissed crap gay lesbian homosexual erotic incest pedophile molested molestation semen sperm ejaculation horny kinky fetish bdsm stripper hooker prostitute prostitution prostitutes genital genitals breasts breast bullshit hell kill killed killing murder murdered suicide terrorist terrorists'''.split())

MAP_GROUPS={
 'animals':'cat dog horse cow pig sheep lion tiger bear wolf elephant monkey rabbit mouse snake frog shark whale eagle owl'.split(),
 'food':'bread cheese pizza pasta rice soup salad chicken beef fish apple banana orange lemon chocolate cake coffee tea wine beer'.split(),
 'places':'france italy germany spain japan china india brazil egypt russia paris rome berlin madrid tokyo beijing london moscow cairo canada'.split(),
 'body':'head face eye nose mouth ear hand arm leg foot heart brain stomach skin bone'.split(),
 'feelings':'happy sad angry afraid proud lonely jealous excited nervous calm love hate joy fear anger'.split(),
 'music':'piano guitar violin drums trumpet song singer band orchestra melody jazz opera'.split(),
 'weather':'rain snow wind storm thunder cloud fog sunshine hurricane flood'.split(),
 'money':'money bank loan debt tax profit salary price dollar investment'.split(),
 'transport':'car bus train truck bicycle airplane boat ship taxi subway'.split(),
 'family':'mother father sister brother son daughter uncle aunt grandmother grandfather husband wife'.split(),
 'numbers':'one two three four five six seven eight nine ten'.split(),
 'school':'school teacher student classroom homework exam lesson university professor textbook'.split(),
}
RULERS=[
 dict(id='temp', title='Places, from cold to hot', neg=['cold','freezing','snow'], pos=['hot','warm','tropical'], negLabel='cold', posLabel='hot',
      items='siberia alaska greenland antarctica moscow oslo helsinki stockholm norway finland iceland berlin london boston chicago montreal beijing seoul athens madrid cairo egypt india mumbai dubai havana cuba bangkok nairobi kenya sydney florida miami brazil mexico indonesia thailand hawaii singapore jamaica sahara'.split()),
 dict(id='price', title='Things, from cheap to expensive', neg=['cheap','inexpensive','affordable'], pos=['expensive','costly','luxury'], negLabel='cheap', posLabel='expensive',
      items='noodles bread pencil sock potato soap candy rice beer tent hut motel bicycle sandals taxi shoes hamburger wine champagne lobster caviar silk gold pearl diamond necklace jewelry apartment hotel villa castle mansion palace yacht limousine helicopter jet rolex ferrari porsche mercedes'.split()),
 dict(id='size', title='Animals, from small to large', neg=['small','little','tiny'], pos=['large','big','huge'], negLabel='small', posLabel='large',
      items='mouse ant bee butterfly frog rabbit cat dog sheep pig wolf lion tiger bear horse cow giraffe elephant whale shark snake spider hamster squirrel deer crocodile gorilla monkey eagle duck chicken goat camel dolphin mosquito kitten puppy goldfish owl rat snail sparrow rhino'.split()),
 dict(id='danger', title='Animals, from harmless to dangerous', neg=['safe','harmless','gentle'], pos=['dangerous','deadly','threatening'], negLabel='harmless', posLabel='dangerous',
      items='mouse ant bee butterfly frog rabbit cat dog sheep pig wolf lion tiger bear horse cow giraffe elephant whale shark snake spider hamster squirrel deer crocodile gorilla monkey eagle duck chicken goat camel dolphin mosquito kitten puppy goldfish owl rat snail scorpion lamb'.split()),
 dict(id='gender', title='Jobs, from “he” to “she”', neg=['he','him','his','man'], pos=['she','her','hers','woman'], negLabel='he', posLabel='she',
      items='nurse engineer teacher doctor secretary pilot soldier librarian mechanic receptionist carpenter dancer programmer hairdresser plumber surgeon nanny firefighter scientist president housekeeper architect electrician cashier professor lawyer chef captain boss babysitter banker singer athlete coach judge dentist therapist guard farmer designer accountant driver'.split()),
]
ANALOGIES=[('king','man','woman'),('paris','france','japan'),('teacher','school','hospital'),('walking','walk','swim'),('feet','foot','tooth'),('best','good','bad'),('wine','grape','apple')]
EXTRA='idea ideas concept concepts think thinking thought thoughts mind kitten puppy feline volcano lava'.split()

must=set(EXTRA)
for g in MAP_GROUPS.values(): must|=set(g)
for r in RULERS: must|=set(r['items'])|set(r['neg'])|set(r['pos'])
for a in ANALOGIES: must|=set(a)
missing=[w for w in must if w not in gidx]
print('missing from glove:',missing)
must=[w for w in must if w in gidx]

N=10000
freq=[w for w in top_n_list('en',40000) if re.fullmatch(r'[a-z]{2,}',w) and w in gidx and w not in BLOCK]
vocab=list(dict.fromkeys(must))  # keep order, unique
seen=set(vocab)
for w in freq:
    if len(vocab)>=N: break
    if w not in seen: vocab.append(w); seen.add(w)
vocab=sorted(vocab, key=lambda w: gidx[w])   # order by GloVe frequency rank
vi={w:i for i,w in enumerate(vocab)}
X=V[[gidx[w] for w in vocab]].astype(np.float64)
Xn=X/np.linalg.norm(X,axis=1,keepdims=True)
mx=np.abs(Xn).max(); scale=np.percentile(np.abs(Xn),99.99)
print('N',len(vocab),'max',mx,'p99.99',scale)
Q=np.clip(np.round(Xn/scale*127),-127,127).astype(np.int8)
Qf=Q.astype(np.float64); Qn=Qf/np.linalg.norm(Qf,axis=1,keepdims=True)
print('cos(orig,quant) min/mean', (Xn*Qn).sum(1).min(), (Xn*Qn).sum(1).mean())

def ana(M,a,b,c,k=4):
    v=M[vi[a]]-M[vi[b]]+M[vi[c]]; v/=np.linalg.norm(v); s=M@v
    out=[]
    for j in np.argsort(-s):
        if vocab[j] in (a,b,c): continue
        out.append(vocab[j]); 
        if len(out)>=k: break
    return out
for a in ANALOGIES: print(a, ana(Xn,*a), '| quant:', ana(Qn,*a)[:2])
for r in RULERS:
    r['items']=[w for w in dict.fromkeys(r['items']) if w in vi]
    ax=Qn[[vi[w] for w in r['pos']]].mean(0)-Qn[[vi[w] for w in r['neg']]].mean(0); ax/=np.linalg.norm(ax)
    sc=sorted((float(Qn[vi[w]]@ax),w) for w in r['items'])
    print(r['id'], len(r['items']), ' '.join(w for _,w in sc))

# 2-D map
mw=[];mg=[]
for g,ws in MAP_GROUPS.items():
    for w in ws:
        if w in vi and w not in mw: mw.append(w); mg.append(g)
M=Xn[[vi[w] for w in mw]]
best=None
for seed in range(6):
    ts=TSNE(n_components=2,metric='cosine',perplexity=12,init='pca',random_state=seed,learning_rate='auto',max_iter=2000)
    Y=ts.fit_transform(M)
    if best is None or ts.kl_divergence_<best[0]: best=(ts.kl_divergence_,Y,seed)
print('tsne kl',best[0],'seed',best[2])
Y=best[1]; Y=(Y-Y.min(0))/(Y.max(0)-Y.min(0))
mapd=[dict(w=w,g=g,x=round(float(x),4),y=round(float(y),4)) for w,g,(x,y) in zip(mw,mg,Y)]

out=dict(dim=300,n=len(vocab),source='GloVe 6B 300d (Wikipedia 2014 + Gigaword 5), Pennington, Socher & Manning 2014',
         words=vocab, vecs=base64.b64encode(Q.tobytes()).decode(), map=mapd,
         rulers=[{k:r[k] for k in ('id','title','neg','pos','negLabel','posLabel','items')} for r in RULERS],
         analogies=[list(a) for a in ANALOGIES])
import os
os.makedirs('../full',exist_ok=True)
json.dump(out,open('../full/words.json','w'),separators=(',',':'))
print('bytes',os.path.getsize('../full/words.json'))
pickle.dump((vocab,Qn,mapd),open('data/words_built.pkl','wb'))
