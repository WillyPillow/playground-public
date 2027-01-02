"""3 identical balls lined up, k parallel planes cut all three identically at heights
p/n. Can the 3*(k+1) slabs be grouped into 7 shares of exactly 3/7 ball each?"""
import sys, itertools
from fractions import Fraction as F

def partition(ws, k, target):
    ws = sorted(ws, reverse=True)
    if sum(ws) != k*target or ws[0] > target: return None
    bins = [0]*k; assign = [None]*len(ws)
    def bt(i):
        if i == len(ws): return True
        seen = set()
        for j in range(k):
            if bins[j] in seen or bins[j] + ws[i] > target: continue
            seen.add(bins[j]); bins[j] += ws[i]; assign[i] = j
            if bt(i+1): return True
            bins[j] -= ws[i]
        return False
    return (ws, assign) if bt(0) else None

def run(n, kmax):
    W = lambda p: 3*n*n*p - p**3
    total = 4*n**3
    share = 3*total//7
    for k in range(1, kmax+1):
        hits = []
        for cuts in itertools.combinations(range(-n+1, n), k):
            pts = (-n,) + cuts + (n,)
            ws = [W(pts[i+1]) - W(pts[i]) for i in range(k+1)]
            if max(ws) > share: continue
            r = partition(ws*3, 7, share)
            if r: hits.append((cuts, r))
        print(f"n={n} k={k}: {len(hits)} solutions")
        for cuts, (ws, asg) in hits[:4]:
            print("   heights", [str(F(c, n)) for c in cuts],
                  "slabs", [str(F(x, total)) for x in ws[:k+1]] , "...")
        if hits: return hits
    return []

if __name__ == "__main__":
    for n in map(int, sys.argv[2:]):
        run(n, int(sys.argv[1]))
