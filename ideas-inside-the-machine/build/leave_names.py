# Leave-some-out experiment for exhibit 5F. The 5D names model is trained again from the same starting point and with the
# same queue of examples, except that some names have their lessons switched off: they keep their places in the queue,
# so every other step of training is identical. With nothing switched off this must rebuild data/names.pt exactly.
#   python3 -I leave_names.py <tag> [<tag> ...]      (run from the build folder)
# tags: base | s0..s4 (one name out: the 1st..5th name in the scrambled order) | k10 k100 k1000 k10000 (the first k names out)
#       shuf (no name out; the same start, but the list is shuffled differently)
#       swap (no name out; in the first pass, the 1st and the 65th name in the queue trade places, and nothing else changes)
#       w1..w4 (the same kind of swap further along the first pass: queue entries 6400*i+1 and 6400*i+65)
import sys; sys.path.insert(0,'/home/user/ai-ideas-demo/build')
import pickle, time, torch, torch.nn.functional as F
from train_names import NM, enc, nll
from twin_names import mix32, D
def scrambled():
    sp=pickle.load(open(D+'names_split.pkl','rb')); full=sp['train']
    return sorted(full,key=lambda n:(mix32(n),n)),sp
def dropped(tag,order):
    if tag in ('base','shuf','swap') or tag[0]=='w': return []
    if tag[0]=='s': return [order[int(tag[1:])]]
    return order[:int(tag[1:])]
def swap_at(tag):
    if tag=='swap': return (0,64)
    if tag[0]=='w': return (6400*int(tag[1:]),6400*int(tag[1:])+64)
    return None
def train_masked(ns,epochs,seed=0,drop=(),reshuffle=None,swap=None):
    """train_names.train with the lessons of the names in `drop` switched off; same random numbers, same order"""
    torch.manual_seed(seed); net=NM(); X,Ls=enc(ns); opt=torch.optim.AdamW(net.parameters(),lr=4e-3,weight_decay=1e-2)
    BS=64; steps=epochs*((len(ns)+BS-1)//BS); sched=torch.optim.lr_scheduler.OneCycleLR(opt,max_lr=6e-3,total_steps=steps)
    drop=set(drop); keep=torch.tensor([n not in drop for n in ns])
    if reshuffle is not None: torch.manual_seed(reshuffle)
    for ep in range(epochs):
        p=torch.randperm(len(ns))
        if swap is not None and ep==0: i,j=swap; p[[i,j]]=p[[j,i]]
        for i in range(0,len(p),BS):
            b=p[i:i+BS]; x=X[b]; lg=net(x[:,:-1]); tg=x[:,1:]; m=(torch.arange(16)[None,:]<Ls[b][:,None])&keep[b][:,None]
            if m.any():
                loss=F.cross_entropy(lg[m],tg[m]); opt.zero_grad(); loss.backward(); opt.step()
            sched.step()
    return net
if __name__=='__main__':
    order,sp=scrambled(); full=sp['train']; EP=sp['EP']
    for tag in sys.argv[1:]:
        t=time.time(); drop=dropped(tag,order)
        net=train_masked(full,EP,seed=0,drop=drop,reshuffle=777 if tag=='shuf' else None,swap=swap_at(tag))
        torch.save(net.state_dict(),f'{D}leave/{tag}.pt')
        msg=''
        if tag=='base':
            ref=torch.load(D+'names.pt',weights_only=True); sd=net.state_dict()
            msg=' identical to the 5D model: '+str(all(torch.equal(sd[k],ref[k]) for k in ref))+' max gap '+str(max((sd[k]-ref[k]).abs().max().item() for k in ref))
        print(tag,'dropped',len(drop),drop[:3],'hidden nll',round(nll(net,*enc(sp['held'])),5),round(time.time()-t),'s'+msg,flush=True)
