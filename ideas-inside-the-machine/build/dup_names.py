# Controlled memorisation experiment: plant one invented name N times in the training list, retrain, and
# compute the exact chance that the model writes that name.
import json, math, pickle, sys
from train_names import *
sp=pickle.load(open('data/names_split.pkl','rb')); full=sp['train']; EP=sp['EP']
PLANT='zorvenquil'; assert PLANT not in set(full) and PLANT not in set(sp['held'])
out=[]
for N in (0,1,3,10,30,100,300,1000):
    net,_=train(full+[PLANT]*N,EP)
    lp=logp(net,PLANT); s=sample(net,20000,1.0,seed=3); cnt=sum(x==PLANT for x in s)
    out.append(dict(n=N,logp=lp,p=math.exp(lp),sampled=cnt,of=len(s))); print(out[-1],flush=True)
json.dump(dict(name=PLANT,runs=out,trainSize=len(full)),open('data/dup_names.json','w'))
