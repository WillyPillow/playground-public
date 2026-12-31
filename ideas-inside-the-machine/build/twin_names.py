# Twin experiment for exhibit 5F. The 5D training list is cut into two halves with no name in common.
# Twin A is trained only on names from one half, twin B only on names from the other, from different random starts.
# For each list size n, twin A gets the first n names of half A and twin B the first n names of half B.
# Every twin gets the same amount of training: as many steps as 24 passes over a full half.
#   python3 -I twin_names.py <n> [<n> ...]        (run from the build folder)
import sys; sys.path.insert(0,'/home/user/ai-ideas-demo/build')
import pickle, time, torch
from train_names import train, nll, enc
D='/home/user/ai-ideas-demo/build/data/'
def mix32(s):
    """FNV-1a, then a final scramble; the page repeats this to rebuild the same split"""
    h=2166136261
    for c in s.encode(): h=((h^c)*16777619)&0xffffffff
    h^=h>>16; h=(h*0x85ebca6b)&0xffffffff; h^=h>>13; h=(h*0xc2b2ae35)&0xffffffff; h^=h>>16
    return h
def halves():
    sp=pickle.load(open(D+'names_split.pkl','rb')); full=sp['train']
    order=sorted(full,key=lambda n:(mix32(n),n))
    return order[0::2],order[1::2],sp
SIZES=(30,100,300,1000,3000,13247); SEED=dict(A=11,B=22)
if __name__=='__main__':
    A,B,sp=halves(); assert len(A)==len(B)==13247 and not set(A)&set(B) and not (set(A)|set(B))&set(sp['held'])
    STEPS=sp['EP']*((13247+63)//64)
    for n in map(int,sys.argv[1:]):
        for tag,half in (('A',A),('B',B)):
            ns=half[:n]; ep=max(1,round(STEPS/((n+63)//64))); t=time.time()
            net,_=train(ns,ep,seed=SEED[tag])
            torch.save(net.state_dict(),f'{D}twins/{tag}_{n}.pt')
            print(tag,n,'epochs',ep,'steps',ep*((n+63)//64),'own nll',round(nll(net,*enc(ns)),4),'hidden nll',round(nll(net,*enc(sp['held'])),4),round(time.time()-t),'s',flush=True)
