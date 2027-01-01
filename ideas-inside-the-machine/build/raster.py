import numpy as np
G=28
_px=(np.arange(G)+0.5)
PX,PY=np.meshgrid(_px,_px)            # PX[y,x]
PXf=PX.ravel()[:,None]; PYf=PY.ravel()[:,None]
def segments(strokes):
    segs=[]
    for xs,ys in strokes:
        xs=np.asarray(xs,dtype=np.float64); ys=np.asarray(ys,dtype=np.float64)
        if len(xs)==1: segs.append(np.stack([xs,ys,xs,ys],1))
        else: segs.append(np.stack([xs[:-1],ys[:-1],xs[1:],ys[1:]],1))
    return np.concatenate(segs,0)
def rasterize(strokes, r=0.75, size=22.0, dx=0.0, dy=0.0):
    """strokes: list of (xs, ys). Fit bbox so its longer side = `size` px, centre at (14+dx,14+dy).
    intensity = clamp(r + 0.5 - dist_to_nearest_segment, 0, 1)"""
    S=segments(strokes)
    minx=min(S[:,0].min(),S[:,2].min()); maxx=max(S[:,0].max(),S[:,2].max())
    miny=min(S[:,1].min(),S[:,3].min()); maxy=max(S[:,1].max(),S[:,3].max())
    sc=size/max(maxx-minx,maxy-miny,1e-6)
    ox=G/2+dx-(minx+maxx)/2*sc; oy=G/2+dy-(miny+maxy)/2*sc
    x1=S[:,0]*sc+ox; y1=S[:,1]*sc+oy; x2=S[:,2]*sc+ox; y2=S[:,3]*sc+oy
    vx=x2-x1; vy=y2-y1; L2=vx*vx+vy*vy
    wx=PXf-x1[None,:]; wy=PYf-y1[None,:]
    t=np.where(L2>0,(wx*vx+wy*vy)/np.where(L2>0,L2,1),0.0)
    t=np.clip(t,0,1)
    ex=wx-t*vx; ey=wy-t*vy
    d=np.sqrt((ex*ex+ey*ey).min(1))
    return np.clip(r+0.5-d,0,1).reshape(G,G).astype(np.float32)
