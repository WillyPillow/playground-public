"""Find rational slabs [u,v] of volume exactly c via points on E_c."""
import sys, cypari2
from fractions import Fraction as F
pari = cypari2.Pari(); pari.allocatemem(2*10**9)

def fr(z):  # pari rational -> Fraction
    return F(int(pari.numerator(z)), int(pari.denominator(z)))

def slabs(c, N):
    a = -48*c
    E = pari.ellinit([0, 36, 0, 0, pari(f"-6912*{c.numerator}^2/{c.denominator}^2")])
    r = pari.ellrank(E)
    gens = r[3]
    P = gens[0]
    print(f"c={c}: generator x = {P[0]}")
    found = []
    G = lambda u: (3*u - u**3)/4
    for k in range(1, N+1):
        for sgn in (1, -1):
            Q = pari.ellmul(E, P, sgn*k)
            if len(Q) < 2: continue
            x, y = fr(Q[0]), fr(Q[1])
            s = a / x
            if not (0 < s <= 2): continue
            X, Y = x / a, y / a
            yq = Y / X**2
            t = yq / (3*s)
            u, v = (t - s)/2, (t + s)/2
            assert G(v) - G(u) == c
            if -1 <= u and v <= 1:
                found.append((k*sgn, u, v))
    return found

c = F(int(sys.argv[1]), 7)
for k, u, v in slabs(c, int(sys.argv[2])):
    du, dv = u.denominator, v.denominator
    print(f"  {k:+d}P: [{u}, {v}]   (denominators {du}, {dv}; approx [{float(u):.5f}, {float(v):.5f}])")
