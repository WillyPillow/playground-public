# Canonical (un-augmented) rasters of all 416,000 drawings, exactly as the page's own rasteriser draws them.
import numpy as np, time
from build_qd import CLASSES, PER, load
from raster import rasterize
t=time.time(); X=np.zeros((len(CLASSES)*PER,28,28),dtype=np.uint8)
for ci,c in enumerate(CLASSES):
    for k,dr in enumerate(load(c)): X[ci*PER+k]=np.round(rasterize(dr)*255)
    print(c,time.time()-t,flush=True)
np.save('data/qd_canon.npy',X); print('done',time.time()-t)
