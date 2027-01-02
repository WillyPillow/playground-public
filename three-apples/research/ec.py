"""Slabs of a unit ball with volume fraction c  <->  rational points on
E_c : y^2 = x^3 + 36 x^2 - 6912 c^2.   (s = v-u = -48c/x, t = u+v = y/(-48c)/(3 s) * x^2 ... see map below)"""
import cypari2
from fractions import Fraction as F
pari = cypari2.Pari()
pari.allocatemem(2*10**9)

def analyse(c):
    a4 = -6912*c*c
    E = pari.ellinit([0, 36, 0, 0, pari(f"{c.numerator}^2*(-6912)/{c.denominator}^2")])
    Em = pari.ellminimalmodel(E)
    print(f"c = {c}")
    print("   minimal model a-invariants:", [Em[i] for i in range(5)], " conductor", pari.ellglobalred(Em)[0])
    print("   torsion:", pari.elltors(E))
    r = pari.ellrank(E)
    print("   ellrank [lower, upper, ...]:", r[0], r[1])
    print("   analytic rank:", pari.ellanalyticrank(E)[0])
    return E

for c in [F(1,7), F(2,7), F(3,7)]:
    analyse(c)
