import numpy as np, torch
K=np.array([1,4,6,4,1],dtype=np.float32)/16
def blur(X):
    """X: [N,28,28] float32. Separable 5-tap binomial blur, zero padded (same as the page's blur28)."""
    P=np.pad(X,((0,0),(0,0),(2,2))); A=sum(K[k]*P[:,:,k:k+28] for k in range(5))
    P=np.pad(A,((0,0),(2,2),(0,0))); return sum(K[k]*P[:,k:k+28,:] for k in range(5))
def unit(X):
    X=X.reshape(len(X),-1); return X/np.maximum(np.linalg.norm(X,axis=1,keepdims=True),1e-9)
def nearest(Qm,Tm,chunk=40000):
    """max cosine neighbour in Tm for each row of Qm (rows already unit length). Returns (best index, best cosine)."""
    Q=torch.from_numpy(Qm); bi=torch.zeros(len(Q),dtype=torch.long); bs=torch.full((len(Q),),-2.0)
    for s in range(0,len(Tm),chunk):
        S=Q@torch.from_numpy(Tm[s:s+chunk]).T; v,i=S.max(1); m=v>bs; bs[m]=v[m]; bi[m]=i[m]+s
    return bi.numpy(),bs.numpy()
