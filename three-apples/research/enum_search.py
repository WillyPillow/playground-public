"""Exhaustive search for 3 balls, each cut by <= C parallel planes at heights p/n.
Weight of slab [a,b] (integers in [-n,n]) = W(b)-W(a), W(p)=3n^2 p - p^3, ball = 4n^3.
Find whether all pieces partition into 7 groups each = 3/7 ball."""
import sys, itertools
from functools import lru_cache

n, C = int(sys.argv[1]), int(sys.argv[2])
W = lambda p: 3*n*n*p - p**3
share = 3*4*n**3//7
inner = range(-n+1, n)

per_apple = []
for r in range(0, C+1):
    for cuts in itertools.combinations(inner, r):
        pts = (-n,) + cuts + (n,)
        ws = tuple(W(pts[i+1]) - W(pts[i]) for i in range(len(pts)-1))
        if max(ws) <= share:
            per_apple.append((pts, tuple(sorted(ws, reverse=True))))
print("per-apple options:", len(per_apple))

def partition(ws, k, target):
    """Can sorted-desc multiset ws be split into k groups each summing to target?"""
    if sum(ws) != k*target: return None
    bins = [0]*k; assign = [None]*len(ws)
    def bt(i):
        if i == len(ws): return all(b == target for b in bins)
        seen = set()
        for j in range(k):
            if bins[j] in seen or bins[j] + ws[i] > target: continue
            seen.add(bins[j])
            bins[j] += ws[i]; assign[i] = j
            if bt(i+1): return True
            bins[j] -= ws[i]
        return False
    return assign[:] if bt(0) else None

found = 0
opts = per_apple
for i in range(len(opts)):
    for j in range(i, len(opts)):
        for l in range(j, len(opts)):
            ws = opts[i][1] + opts[j][1] + opts[l][1]
            if len(ws) < 7: continue
            ws_s = tuple(sorted(ws, reverse=True))
            a = partition(ws_s, 7, share)
            if a is not None:
                found += 1
                if found <= 3:
                    print("FOUND", opts[i][0], opts[j][0], opts[l][0], ws_s, a)
print("solutions:", found)
