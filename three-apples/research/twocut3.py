"""Same search as twocut2.py for apples cut fewer times (11, 10 or 9 slabs).
Also counts groupings that pass the budget test 2r <= n."""
import itertools, random
import numpy as np
from fractions import Fraction as Fr
import twocut as tc
import twocut2 as t2

K = 7

def parts(sizes):
    NP = sum(sizes); starts = np.cumsum([0] + list(sizes))[:-1]
    first = set(starts); lab = [0] * NP
    def rec(i, m):
        if NP - i < K - m: return
        if i == NP:
            if m == K: yield tuple(lab)
            return
        for b in range(min(m + 1, K)):
            if i not in first and lab[i - 1] == b: continue
            lab[i] = b
            yield from rec(i + 1, max(m, b + 1))
    yield from rec(0, 0)

def edges(lab, sizes):
    E = []; s = 0
    for a, p in enumerate(sizes):
        for j in range(p - 1): E.append((lab[s + j], lab[s + j + 1], a, j))
        s += p
    return E

def caps(lab, sizes):
    k = [0] * K; s = 0
    for p in sizes:
        k[lab[s]] += 1; k[lab[s + p - 1]] += 1; s += p
    return k

def run(sizes, maxsym=6):
    st = dict(graphs=0, groupings=0, budget=0, solvable=0)
    for lab in parts(sizes):
        E = edges(lab, sizes)
        deg = [0] * K
        for t, h, a, j in E: deg[t] += 1; deg[h] += 1
        if min(deg) < 2: continue
        N = np.zeros((K, len(E)))
        for i, (t, h, a, j) in enumerate(E): N[t, i] += 1; N[h, i] -= 1
        if np.linalg.matrix_rank(N) != K - 1: continue
        st['graphs'] += 1
        B = t2.fundamental_cycles(E)
        vecs = [sum(c * b for c, b in zip(cs, B))
                for cs in itertools.product((-1, 0, 1), repeat=len(B)) if any(cs)]
        subs = ([B] if B else []) + [[v] for v in vecs]
        subs += [[v, w] for v, w in itertools.combinations(vecs, 2)
                 if np.linalg.matrix_rank(np.array([v, w])) == 2]
        rhs = [tc.THREE7 - Fr(k, 2) for k in caps(lab, sizes)]
        tried = set()
        for Z in subs:
            cls, zero = t2.classes_for(Z, len(E))
            if len(cls) > maxsym: continue
            for zg in ([[]] if not zero else t2.signed_partitions(zero, maxsym - len(cls))):
                groups = cls + zg
                key = tuple(sorted(tuple(sorted(g)) for g in groups))
                if key in tried: continue
                tried.add(key); n = len(groups)
                occ = [None] * len(E); bad = False
                for gi, g in enumerate(groups):
                    seen = set()
                    for e, s in g:
                        occ[e] = (gi, s); k2 = (E[e][2], s)
                        if k2 in seen: bad = True
                        seen.add(k2)
                if bad: continue
                st['groupings'] += 1
                Mf = np.zeros((K, n + 1))
                for e, (t, h, a, j) in enumerate(E):
                    gi, sg = occ[e]; Mf[t, gi] += sg; Mf[h, gi] -= sg
                for S in range(K): Mf[S, n] = -float(rhs[S])
                rf = np.linalg.matrix_rank(Mf)
                if np.linalg.matrix_rank(Mf[:, :n]) != rf or 2 * rf > n: continue
                st['budget'] += 1
                M = [[Fr(0)] * n for _ in range(K)]
                for e, (t, h, a, j) in enumerate(E):
                    gi, sg = occ[e]; M[t][gi] += sg; M[h][gi] -= sg
                pr = tc.pair_solvable(M, rhs, n)
                if pr is None: continue
                st['solvable'] += 1
                print('solvable', sizes, lab, groups, pr, flush=True)
    print(sizes, st, flush=True)

if __name__ == '__main__':
    for sizes in [(4, 4, 3), (4, 3, 3), (4, 4, 2), (3, 3, 3), (4, 3, 2)]:
        run(sizes)
