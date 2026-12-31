import torch, torch.nn as nn, torch.nn.functional as F
Q=64; END=2*Q; BOS=2*Q+1; YNONE=Q
class Gen(nn.Module):
    """Class-conditional GRU that writes a drawing one pen point at a time.
    Each step predicts the x token (64 levels x {same stroke, new stroke}, or END), then y given x."""
    def __init__(s,E=96,C=32,H=256,M=192,NC=16):
        super().__init__()
        s.ex=nn.Embedding(2*Q+2,E); s.ey=nn.Embedding(Q+1,E); s.ec=nn.Embedding(NC,C)
        s.gru=nn.GRU(E+C,H,batch_first=True)
        s.hx=nn.Linear(H,2*Q+1)
        s.a=nn.Linear(H,M); s.ux=nn.Embedding(2*Q+1,M); s.hy=nn.Linear(M,Q)
    def forward(s,xin,yin,cls,xtgt):
        c=s.ec(cls)[:,None,:].expand(-1,xin.shape[1],-1)
        h,_=s.gru(torch.cat([s.ex(xin)+s.ey(yin),c],2))
        lx=s.hx(h)
        ly=s.hy(F.relu(s.a(h)+s.ux(xtgt)))
        return lx,ly
    def step(s,xt,yt,c,st):
        """One pen point for sampling. Returns (features the output heads read, recurrent state)."""
        o,st=s.gru(torch.cat([s.ex(xt)+s.ey(yt),c],1)[:,None,:],st); return o[:,0],st
