"""Search: 3 unit balls, cut by planes perpendicular to a fixed axis at rational
heights u = p/n (u in [-1,1], radius 1). Slab [u1,u2] has volume fraction
G(u2)-G(u1), G(u) = (3u - u^3)/4.  With integer grid p: weight W(p) = 3n^2 p - p^3,
total 4n^3 per ball.  Assign every unit slab to one of 7 kids; each kid must get
exactly 3/7 of a ball; per-ball number of label changes (= cuts) <= C."""
import sys, pulp
from fractions import Fraction as F

def solve(n, C, apples=3, kids=7, cuts_per_apple=None):
    W = lambda p: 3*n*n*p - p**3
    total = 4*n**3
    assert (3*total) % 7 == 0, "need 7 | n"
    share = 3*total//7
    P = list(range(-n, n))
    w = {p: W(p+1)-W(p) for p in P}
    m = pulp.LpProblem("slabs", pulp.LpMinimize)
    x = {(a,p,k): pulp.LpVariable(f"x_{a}_{p+n}_{k}", cat="Binary")
         for a in range(apples) for p in P for k in range(kids)}
    c = {(a,p): pulp.LpVariable(f"c_{a}_{p+n}", lowBound=0, upBound=1)
         for a in range(apples) for p in P[:-1]}
    m += pulp.lpSum(c.values())
    for a in range(apples):
        for p in P:
            m += pulp.lpSum(x[a,p,k] for k in range(kids)) == 1
        for p in P[:-1]:
            for k in range(kids):
                m += c[a,p] >= x[a,p,k] - x[a,p+1,k]
        lim = C if cuts_per_apple is None else cuts_per_apple[a]
        m += pulp.lpSum(c[a,p] for p in P[:-1]) <= lim
    for k in range(kids):
        m += pulp.lpSum(w[p]*x[a,p,k] for a in range(apples) for p in P) == share
    # symmetry breaking: kid 0 gets the bottom slab of apple 0
    m += x[0,-n,0] == 1
    status = m.solve(pulp.HiGHS(msg=False, timeLimit=600))
    if pulp.LpStatus[status] != "Optimal":
        return pulp.LpStatus[status], None
    res = []
    for a in range(apples):
        pieces = []; cur = None; start = -n
        for p in P:
            k = max(range(kids), key=lambda k: x[a,p,k].value())
            if cur is None: cur = k
            elif k != cur:
                pieces.append((F(start,n), F(p,n), cur)); start = p; cur = k
        pieces.append((F(start,n), F(n,n), cur))
        res.append(pieces)
    return "Optimal", res

if __name__ == "__main__":
    n, C = int(sys.argv[1]), int(sys.argv[2])
    st, res = solve(n, C)
    print(n, C, st)
    if res:
        G = lambda u: (3*u - u**3)/4
        tot = [F(0)]*7
        for a, pieces in enumerate(res):
            print(f"apple {a}:")
            for u1,u2,k in pieces:
                v = G(u2)-G(u1); tot[k] += v
                print(f"   [{u1}, {u2}] -> kid {k}, volume {v}")
        print("kid totals:", tot)
