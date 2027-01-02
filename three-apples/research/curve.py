"""Rational slabs [u,v] (−1<=u<v<=1) of a unit ball with volume fraction exactly c.
With s=v−u, t=u+v:  t^2 = (12 s − s^3 − 16 c) / (3 s).  Search small-height s."""
import sys
from fractions import Fraction as F
from math import isqrt

def is_sq(q):
    if q < 0: return None
    a, b = q.numerator, q.denominator
    ra, rb = isqrt(a), isqrt(b)
    return F(ra, rb) if ra*ra == a and rb*rb == b else None

def search(c, B):
    out = set()
    for b in range(1, B+1):
        for a in range(1, 2*b+1):
            s = F(a, b)
            if s.denominator != b: continue
            t = is_sq((12*s - s**3 - 16*c) / (3*s))
            if t is None: continue
            for tt in {t, -t}:
                u, v = (tt - s)/2, (tt + s)/2
                if -1 <= u and v <= 1:
                    out.add((u, v))
    return sorted(out, key=lambda p: max(p[0].denominator, p[1].denominator))

G = lambda u: (3*u - u**3)/4
for c in [F(1,7), F(2,7), F(3,7)]:
    sols = search(c, int(sys.argv[1]))
    print(f"c={c}: {len(sols)} slabs found")
    for u, v in sols[:6]:
        assert G(v) - G(u) == c
        print(f"   [{u}, {v}]")
