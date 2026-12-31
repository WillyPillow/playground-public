# Othello rules, and a plain re-implementation of the forward pass of the public Othello-GPT weights
# (TransformerLens layout with layer norm folded in: 8 layers, 8 heads, 512 wide, 59 positions, 61 tokens).
import random, numpy as np, torch, torch.nn.functional as F
DIRS=[(-1,-1),(-1,0),(-1,1),(0,-1),(0,1),(1,-1),(1,0),(1,1)]
STOI=[i for i in range(64) if i not in (27,28,35,36)]          # token t (1..60) <-> square STOI[t-1]
TOK={sq:i+1 for i,sq in enumerate(STOI)}
class Board:
    def __init__(s,swap=False):
        s.b=[0]*64; w=-1 if not swap else 1
        s.b[27]=w; s.b[36]=w; s.b[28]=-w; s.b[35]=-w        # 1 = black, -1 = white
        s.player=1                                          # black moves first
    def flips(s,sq,p,b=None):
        b=s.b if b is None else b
        if b[sq]!=0: return []
        r,c=divmod(sq,8); out=[]
        for dr,dc in DIRS:
            rr,cc=r+dr,c+dc; run=[]
            while 0<=rr<8 and 0<=cc<8 and b[rr*8+cc]==-p: run.append(rr*8+cc); rr+=dr; cc+=dc
            if run and 0<=rr<8 and 0<=cc<8 and b[rr*8+cc]==p: out+=run
        return out
    def legal(s,p=None,b=None):
        p=s.player if p is None else p
        return [sq for sq in range(64) if s.flips(sq,p,b)]
    def play(s,sq):
        f=s.flips(sq,s.player); assert f, 'illegal'
        s.b[sq]=s.player
        for k in f: s.b[k]=s.player
        if s.legal(-s.player): s.player=-s.player
        elif not s.legal(s.player): s.player=0             # nobody can move: game over
        return f
def random_game(rng,swap=False):
    """returns (moves, boards after each move, player to move after each move, legal moves after each move)"""
    B=Board(swap); mv=[]; bs=[]; pl=[]; lg=[]
    while B.player!=0:
        sq=rng.choice(B.legal()); B.play(sq); mv.append(sq); bs.append(list(B.b)); pl.append(B.player); lg.append(B.legal() if B.player else [])
    return mv,bs,pl,lg
def full_games(n,seed=0,swap=False):
    rng=random.Random(seed); out=[]
    while len(out)<n:
        g=random_game(rng,swap)
        if len(g[0])==60: out.append(g)
    return out
class OthelloGPT:
    def __init__(s,path='/home/user/ai-ideas-demo/build/data/othello_dl/synthetic_model.pth'):
        s.sd=torch.load(path,map_location='cpu',weights_only=True); s.L=8
    @staticmethod
    def ln(x):
        x=x-x.mean(-1,keepdim=True); return x/(x.pow(2).mean(-1,keepdim=True)+1e-5).sqrt()
    def forward(s,toks,edit=None):
        """toks: LongTensor [B,T]. edit(layer, resid) -> resid may change the stream after any layer (layer -1 = embeddings).
        Returns logits [B,T,61] and the residual stream after the embeddings and after each layer: [9,B,T,512]."""
        sd=s.sd; B,T=toks.shape
        x=sd['embed.W_E'][toks]+sd['pos_embed.W_pos'][:T]
        if edit: x=edit(-1,x)
        res=[x]; mask=torch.tril(torch.ones(T,T,dtype=torch.bool))
        for l in range(s.L):
            p=f'blocks.{l}.'; h=s.ln(x)
            q=torch.einsum('btd,hde->bhte',h,sd[p+'attn.W_Q'])+sd[p+'attn.b_Q'][None,:,None,:]
            k=torch.einsum('btd,hde->bhte',h,sd[p+'attn.W_K'])+sd[p+'attn.b_K'][None,:,None,:]
            v=torch.einsum('btd,hde->bhte',h,sd[p+'attn.W_V'])+sd[p+'attn.b_V'][None,:,None,:]
            a=(q@k.transpose(-1,-2))/8.0
            a=a.masked_fill(~mask,-1e9).softmax(-1)
            z=a@v
            x=x+torch.einsum('bhte,hed->btd',z,sd[p+'attn.W_O'])+sd[p+'attn.b_O']
            h=s.ln(x)
            x=x+F.gelu(h@sd[p+'mlp.W_in']+sd[p+'mlp.b_in'])@sd[p+'mlp.W_out']+sd[p+'mlp.b_out']
            if edit: x=edit(l,x)
            res.append(x)
        return s.ln(x)@sd['unembed.W_U']+sd['unembed.b_U'], torch.stack(res)
