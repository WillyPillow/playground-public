import torch, torch.nn as nn, torch.nn.functional as F
Q=64; END=2*Q; BOS=2*Q+1; YNONE=Q; CV=16; NS=32     # CV: the "where have I drawn" map is CV x CV cells; NS: samples along each pen move
def marks(x0,y0,x1,y1):
    """Cells of the CV x CV map touched by a straight pen move from (x0,y0) to (x1,y1), coordinates 0..63.
    Integer arithmetic only, so the page's JavaScript can reproduce it exactly. Returns indices [...,NS+1]."""
    k=torch.arange(NS+1)
    sx=(x0[...,None]*NS+(x1-x0)[...,None]*k)//(NS*Q//CV); sy=(y0[...,None]*NS+(y1-y0)[...,None]*k)//(NS*Q//CV)
    return sy*CV+sx
def canvas_feats(x,y):
    """x: [B,L] x tokens (0..63 same stroke, 64..127 new stroke, END after the drawing), y: [B,L] rows.
    Returns [B,L,CV*CV]: at position j, which cells the pen has touched up to and including point j."""
    valid=x<END; px=(x%Q)*valid; py=y*valid; new=(x>=Q)
    px0=torch.cat([px[:,:1],px[:,:-1]],1); py0=torch.cat([py[:,:1],py[:,:-1]],1)
    px0=torch.where(new,px,px0); py0=torch.where(new,py,py0)
    m=torch.zeros(x.shape[0],x.shape[1],CV*CV).scatter_(2,marks(px0,py0,px,py),1.0)*valid[:,:,None]
    return m.cummax(1)[0]
class Gen2(nn.Module):
    """Class-conditional recurrent network that writes a drawing one pen point at a time.
    Inputs at each step: the previous pen point, the word, and a coarse map of where the pen has already been.
    Two stacked GRU layers. Each step predicts the x token (64 levels x {same stroke, new stroke}, or END), then y given x."""
    def __init__(s,E=96,C=32,H=256,M=192,NC=16):
        super().__init__()
        s.ex=nn.Embedding(2*Q+2,E); s.ey=nn.Embedding(Q+1,E); s.ec=nn.Embedding(NC,C)
        s.gru=nn.GRU(E+C+CV*CV,H,batch_first=True); s.gru2=nn.GRU(H,H,batch_first=True); s.mix=nn.Linear(H,H,bias=False)
        s.hx=nn.Linear(H,2*Q+1)
        s.a=nn.Linear(H,M); s.ux=nn.Embedding(2*Q+1,M); s.hy=nn.Linear(M,Q)
    def feats(s,inp,st=None):
        h1,s1=s.gru(inp,None if st is None else st[0]); h2,s2=s.gru2(h1,None if st is None else st[1])
        return h1+s.mix(h2),(s1,s2)
    def forward(s,xin,yin,cv,cls,xtgt):
        c=s.ec(cls)[:,None,:].expand(-1,xin.shape[1],-1)
        o,_=s.feats(torch.cat([s.ex(xin)+s.ey(yin),c,cv],2))
        return s.hx(o),s.hy(F.relu(s.a(o)+s.ux(xtgt)))
    def warm_start(s,old):
        """Start from the one-layer model: same behaviour at first, with the new parts switched off."""
        with torch.no_grad():
            own=s.state_dict()
            for k,v in old.items():
                if k=='gru.weight_ih_l0': own[k].zero_(); own[k][:,:v.shape[1]]=v
                else: own[k].copy_(v)
            s.mix.weight.zero_()
def batch_inputs(x,y):
    """Teacher-forcing inputs for a batch of token sequences: previous x token, previous y, and the map before each point."""
    B=x.shape[0]; cv=canvas_feats(x,y)
    xin=torch.cat([torch.full((B,1),BOS),x[:,:-1]],1); yin=torch.cat([torch.full((B,1),YNONE),y[:,:-1]],1)
    cvin=torch.cat([torch.zeros(B,1,CV*CV),cv[:,:-1]],1)
    return xin,yin,cvin
def trunc(p,top_p):
    """Keep the most likely outcomes that together hold top_p of the probability; drop the rest and renormalise."""
    if top_p>=1: return p
    sp,si=p.sort(1,descending=True); keep=(sp.cumsum(1)-sp)<top_p
    out=torch.zeros_like(p).scatter(1,si,sp*keep); return out/out.sum(1,keepdim=True)
def sharpen(lx,temp):
    """Chances for the x token. The three-way choice (carry on the stroke, start a new stroke, stop) keeps the model's own odds;
    only the choice of where, within a kind, is sharpened by the temperature."""
    p=F.softmax(lx,1); out=torch.zeros_like(p)
    for g in (slice(0,Q),slice(Q,2*Q)): out[:,g]=p[:,g].sum(1,keepdim=True)*F.softmax(lx[:,g]/temp,1)
    out[:,END]=p[:,END]; return out
def sample(net,cls,temp=0.7,seed=0,T=96,top_p=1.0,struct=False):
    """Draw one drawing per entry of cls. Returns x tokens and y rows, END-padded."""
    g=torch.Generator().manual_seed(seed); B=len(cls)
    with torch.no_grad():
        c=net.ec(cls); xt=torch.full((B,),BOS); yt=torch.full((B,),YNONE); st=None; cv=torch.zeros(B,CV*CV)
        px=torch.zeros(B,dtype=torch.long); py=torch.zeros(B,dtype=torch.long)
        XS=torch.full((B,T+1),END); YS=torch.zeros((B,T+1),dtype=torch.long); alive=torch.ones(B,dtype=torch.bool)
        for t in range(T+1):
            o,st=net.feats(torch.cat([net.ex(xt)+net.ey(yt),c,cv],1)[:,None,:],st); o=o[:,0]
            lx=net.hx(o)
            if t==0: lx[:,:Q]=-1e9; lx[:,END]=-1e9        # the first point always starts a stroke
            if t==T: lx[:,:END]=-1e9
            x=torch.multinomial(trunc(sharpen(lx,temp) if struct else F.softmax(lx/temp,1),top_p),1,generator=g)[:,0]
            y=torch.multinomial(trunc(F.softmax(net.hy(F.relu(net.a(o)+net.ux(x)))/temp,1),top_p),1,generator=g)[:,0]
            x=torch.where(alive,x,torch.full_like(x,END)); XS[:,t]=x; YS[:,t]=y
            alive=alive&(x!=END)
            if not alive.any(): break
            nx=x%Q; new=(x>=Q); x0=torch.where(new,nx,px); y0=torch.where(new,y,py)
            add=torch.zeros(B,CV*CV).scatter_(1,marks(x0,y0,nx,y),1.0)*alive[:,None]
            cv=torch.maximum(cv,add); px=nx; py=y
            xt=torch.where(x==END,torch.full_like(x,BOS),x); yt=torch.where(x==END,torch.full_like(y,YNONE),y)
    return XS.numpy(),YS.numpy()
