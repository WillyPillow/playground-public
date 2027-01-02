"""CP-SAT: 3 balls, parallel slabs at heights p/n, each slab to one of 7 kids,
kid gets exactly 3/7 ball, per-ball number of cuts (label changes) <= C."""
import sys
from fractions import Fraction as F
from ortools.sat.python import cp_model

n, C = int(sys.argv[1]), int(sys.argv[2])
tlim = float(sys.argv[3]) if len(sys.argv) > 3 else 300
A, K = 3, 7
W = lambda p: 3*n*n*p - p**3
share = 12*n**3//7
P = list(range(-n, n))
w = {p: W(p+1)-W(p) for p in P}

m = cp_model.CpModel()
Cmax = m.NewIntVar(0, C, "Cmax")
x = {(a,p,k): m.NewBoolVar("") for a in range(A) for p in P for k in range(K)}
for a in range(A):
    for p in P:
        m.AddExactlyOne(x[a,p,k] for k in range(K))
    ch = []
    for p in P[:-1]:
        c = m.NewBoolVar("")
        for k in range(K):
            m.AddImplication(x[a,p,k], c).OnlyEnforceIf(x[a,p+1,k].Not())
        ch.append(c)
    m.Add(sum(ch) <= Cmax)
for k in range(K):
    m.Add(sum(w[p]*x[a,p,k] for a in range(A) for p in P) == share)
# symmetry breaking: kid k's first slab (in apple-major order) precedes kid k+1's
order = [(a,p) for a in range(A) for p in P]
first = {}
for k in range(K):
    f = m.NewIntVar(0, len(order)-1, "")
    for idx,(a,p) in enumerate(order):
        m.Add(f <= idx).OnlyEnforceIf(x[a,p,k])
    first[k] = f
for k in range(K-1):
    m.Add(first[k] < first[k+1])

m.Minimize(Cmax)
s = cp_model.CpSolver()
s.parameters.max_time_in_seconds = tlim
s.parameters.num_workers = 8
st = s.Solve(m)
print(n, C, s.StatusName(st))
if st in (cp_model.OPTIMAL, cp_model.FEASIBLE):
    G = lambda u: (3*u - u**3)/4
    tot = [F(0)]*K
    for a in range(A):
        print(f"ball {a}:")
        cur, start = None, -n
        segs = []
        for p in P:
            k = next(k for k in range(K) if s.Value(x[a,p,k]))
            if cur is None: cur = k
            elif k != cur:
                segs.append((start, p, cur)); start, cur = p, k
        segs.append((start, n, cur))
        for s1, s2, k in segs:
            v = G(F(s2,n)) - G(F(s1,n)); tot[k] += v
            print(f"   [{F(s1,n)}, {F(s2,n)}] -> kid {k}  vol {v}")
    print("totals:", tot)
