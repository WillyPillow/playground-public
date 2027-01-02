"""CP-SAT with cut heights on the 1/21 grid plus the four special heights
±u, ±v where [u,v] is the rational slab of volume exactly 3/7 (5P on E_{3/7}).
G(u)=phi is treated as an independent symbol: G(v)=phi+3/7, G(-x)=-G(x).
A share is valid iff its rational part is 3/7 and its phi-coefficient is 0
(this is sufficient for exact validity).  Cuts per ball <= C."""
import sys
from fractions import Fraction as F
from ortools.sat.python import cp_model

U = F(-1474980934324424517883889819, 4434563289967511208712286187)
V = F(1138458227430975849467540119, 4434563289967511208712286187)
Gx = lambda x: (3*x - x**3)/4
assert Gx(V) - Gx(U) == F(3, 7)

C = int(sys.argv[1]); tlim = float(sys.argv[2]); N = int(sys.argv[3]) if len(sys.argv) > 3 else 21
# points: (position, rational part of G, phi coefficient)
pts = [(F(k, N), Gx(F(k, N)), 0) for k in range(-N, N+1)]
pts += [(U, F(0), 1), (V, F(3, 7), 1), (-U, F(0), -1), (-V, F(-3, 7), -1)]
pts.sort(key=lambda p: p[0])
D = 4*N**3*7
iv = []  # elementary intervals: (left, right, rational weight * D, phi coef)
for (x1, r1, c1), (x2, r2, c2) in zip(pts, pts[1:]):
    wr = (r2 - r1)*D; assert wr.denominator == 1
    iv.append((x1, x2, int(wr), c2 - c1))
share = 3*D//7
A, K, L = 3, 7, len(iv)

m = cp_model.CpModel()
x = {(a,i,k): m.NewBoolVar("") for a in range(A) for i in range(L) for k in range(K)}
for a in range(A):
    for i in range(L):
        m.AddExactlyOne(x[a,i,k] for k in range(K))
    ch = []
    for i in range(L-1):
        c = m.NewBoolVar("")
        for k in range(K):
            m.AddImplication(x[a,i,k], c).OnlyEnforceIf(x[a,i+1,k].Not())
        ch.append(c)
    m.Add(sum(ch) <= C)
for k in range(K):
    m.Add(sum(iv[i][2]*x[a,i,k] for a in range(A) for i in range(L)) == share)
    m.Add(sum(iv[i][3]*x[a,i,k] for a in range(A) for i in range(L)) == 0)
m.Add(x[0,0,0] == 1)

s = cp_model.CpSolver(); s.parameters.max_time_in_seconds = tlim; s.parameters.num_workers = 8
st = s.Solve(m); print("C =", C, s.StatusName(st))
if st in (cp_model.OPTIMAL, cp_model.FEASIBLE):
    name = {U: "u", V: "v", -U: "-u", -V: "-v"}
    nm = lambda z: name.get(z, str(z))
    tot = [F(0)]*K
    for a in range(A):
        segs = []; cur = None; start = iv[0][0]
        for i in range(L):
            k = next(k for k in range(K) if s.Value(x[a,i,k]))
            if cur is None: cur = k
            elif k != cur: segs.append((start, iv[i][0], cur)); start, cur = iv[i][0], k
        segs.append((start, iv[-1][1], cur))
        print(f"ball {a}:")
        for l, r, k in segs:
            vol = Gx(r) - Gx(l); tot[k] += vol
            print(f"   [{nm(l)}, {nm(r)}] -> kid {k}   vol ≈ {float(vol):.6f}")
    print("exact totals all 3/7:", all(t == F(3,7) for t in tot))
