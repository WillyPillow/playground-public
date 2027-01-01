# Tidy the pen paths for the drawing generator: within a stroke, skip a point that lands in the same grid square as the
# last kept point or in one of its eight neighbours. That removes jitter too fine for the 64 by 64 grid to show, and with it
# the tiny scribbled knots. No drawing is dropped: all 416,000 stay, in the same order and with the same split.
import numpy as np, time
Q=64; END=128; t0=time.time()
d=np.load('data/qd_tok.npz'); XT=d['XT']; YT=d['YT']; LEN=d['LEN']; NP=d['NP']
N,W=XT.shape; X2=np.full((N,W),255,dtype=np.uint8); Y2=np.zeros((N,W),dtype=np.uint8); L2=np.zeros(N,dtype=np.int16); dropped=0; total=0
for i in range(N):
    n=int(LEN[i]); xs=XT[i,:n].tolist(); ys=YT[i,:n].tolist(); ox=[]; oy=[]; kx=ky=-9
    for x,y in zip(xs,ys):
        if x==255: ox.append(255); oy.append(0); break          # END
        px=x&63; total+=1
        if x<Q and abs(px-kx)<=1 and abs(y-ky)<=1: dropped+=1; continue
        ox.append(x); oy.append(y); kx=px; ky=y
    m=len(ox); X2[i,:m]=ox; Y2[i,:m]=oy; L2[i]=m
    if i%100000==0: print(i,time.time()-t0,flush=True)
np.savez_compressed('data/qd_tok2.npz',XT=X2,YT=Y2,LEN=L2,NP=NP)
print('points skipped',dropped,'of',total,round(dropped/total,4),'mean length',L2.mean(),'time',time.time()-t0)
