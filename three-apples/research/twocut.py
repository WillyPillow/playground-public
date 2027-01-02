"""Search for two-cut designs (parallel slabs) whose equations can be solved by
successive square roots ("pair-solvable").

Model: 3 balls, each cut 3 times (2 rounds) at heights h1<h2<h3 -> 4 slabs.
Slab [p,q] has volume G(q)-G(p), G(u)=(3u-u^3)/4 (odd), G(+-1)=+-1/2.
Pieces -> 7 shares, each exactly 3/7.

Each cut occurrence is an edge between the shares of its two adjacent pieces
(left piece gets +e_h, right piece gets -e_h).  Occurrences may share a height
symbol (same height, or mirrored height -> sign flip).  The equations are linear
in Y_s = G(height_s).  A system is pair-solvable if its equations can be ordered
so that each one fixes a combination Y_x +- Y_y of two still-free symbols
(then: pick the width freely, the centre follows from one square root).
"""
import sys, itertools, random, math
import numpy as np
from fractions import Fraction as Fr

A, P, K = 3, 4, 7          # apples, pieces per apple, kids
NP = A * P
THREE7 = Fr(3, 7)

# ---------- exact linear algebra over Q ----------
def rref(rows, ncols):
    M = [list(r) for r in rows]
    piv = []; r = 0
    for c in range(ncols):
        p = next((i for i in range(r, len(M)) if M[i][c] != 0), None)
        if p is None: continue
        M[r], M[p] = M[p], M[r]
        pv = M[r][c]; M[r] = [x / pv for x in M[r]]
        for i in range(len(M)):
            if i != r and M[i][c] != 0:
                f = M[i][c]; M[i] = [a - f * b for a, b in zip(M[i], M[r])]
        piv.append(c); r += 1
        if r == len(M): break
    return [row for row in M[:r]], piv

def rank(rows, ncols):
    return len(rref(rows, ncols)[0]) if rows else 0

def inter_dim(R, W, ncols):
    """dim(span R  cap  span W)"""
    return rank(R, ncols) + rank(W, ncols) - rank(R + W, ncols)

def unit(n, i, v=Fr(1)):
    e = [Fr(0)] * n; e[i] = v; return e

# ---------- partitions of the 12 pieces into exactly 7 shares ----------
def partitions():
    lab = [0] * NP
    def rec(i, m):
        if NP - i < K - m: return
        if i == NP:
            if m == K: yield tuple(lab)
            return
        for b in range(min(m + 1, K)):
            if i % P and lab[i - 1] == b:      # no wasted cut (loop)
                continue
            lab[i] = b
            yield from rec(i + 1, max(m, b + 1))
    yield from rec(0, 0)

def edges_of(lab):
    E = []
    for a in range(A):
        for j in range(P - 1):
            E.append((lab[a * P + j], lab[a * P + j + 1], a, j))   # tail=left, head=right
    return E

def caps_of(lab):
    k = [0] * K
    for a in range(A):
        k[lab[a * P]] += 1; k[lab[a * P + P - 1]] += 1
    return k

# ---------- pair-solvability ----------
def pair_solvable(Mrows, rhs, n):
    """Mrows: K rows of length n (coefficients of Y_s), rhs: 3/7 - caps/2.
    Returns list of (x, y, eps) in solving order, or None."""
    R = [list(r) + [-b] for r, b in zip(Mrows, rhs)]   # row . (Y,1) = 0
    ncol = n + 1
    Rb, _ = rref(R, ncol)
    r = len(Rb)
    if rank([row[:n] for row in Rb], n) != r:   # inconsistent
        return None
    if 2 * r > n: return None
    const = unit(ncol, n)
    def verify(pairs):
        paired = [s for p in pairs for s in p[:2]]
        F = [s for s in range(n) if s not in paired]
        Fv = [unit(ncol, s) for s in F] + [const]
        prev = []
        for i, (x, y, eps) in enumerate(pairs):
            U = Fv + prev
            if inter_dim(Rb, U, ncol) != i: return False
            comb = unit(ncol, x); comb[y] = Fr(eps)
            if inter_dim(Rb, U + [comb], ncol) != i + 1: return False
            prev = prev + [unit(ncol, x), unit(ncol, y)]
        return True
    def search(chosen, used):
        if len(chosen) == r:
            return chosen if verify(chosen) else None
        free = [s for s in range(n) if s not in used]
        for x, y in itertools.combinations(free, 2):
            for eps in (1, -1):
                res = search(chosen + [(x, y, eps)], used + [x, y])
                if res is not None: return res
        return None
    return search([], [])

# ---------- numeric realisation ----------
def G(u): return (3 * u - u ** 3) / 4

def slab_with_volume(T, rng):
    """random slab [lo,hi] in [-1,1] with G(hi)-G(lo)=T>0"""
    for _ in range(40):
        s = rng.uniform(1e-3, 2)
        t2 = (12 * s - s ** 3 - 16 * T) / (3 * s)
        if t2 < 0: continue
        t = math.sqrt(t2) * rng.choice((1, -1))
        lo, hi = (t - s) / 2, (t + s) / 2
        if -1 < lo < hi < 1: return lo, hi
    return None

def realise(Mrows, rhs, n, pairs, occ_sym, tries, rng):
    R = [list(map(float, r)) + [-float(b)] for r, b in zip(Mrows, rhs)]
    R = np.array(R)
    paired = [s for p in pairs for s in p[:2]]
    F = [s for s in range(n) if s not in paired]
    for _ in range(tries):
        h = {}
        for s in F: h[s] = rng.uniform(-0.98, 0.98)
        ok = True
        for x, y, eps in pairs:
            # solve rows for Y_x + eps Y_y using least squares on known values
            known = {s: G(v) for s, v in h.items()}
            # find T: use all rows, unknown combos: pick a row with nonzero (x,y) and only known others
            T = None
            for row in R:
                cx, cy = row[x], row[y]
                if abs(cx) < 1e-12 and abs(cy) < 1e-12: continue
                others = [s for s in range(n) if s not in (x, y) and abs(row[s]) > 1e-12]
                if any(s not in known for s in others): continue
                if abs(cy - eps * cx) > 1e-9: continue
                rest = sum(row[s] * known[s] for s in others) + row[n]
                T = -rest / cx; break
            if T is None: ok = False; break
            # G(x) + eps G(y) = T  ->  G(x) - G(-eps*y... ) : write as G(x) - G(z) = T, z = -eps*y
            if abs(T) < 1e-12: ok = False; break
            sl = slab_with_volume(abs(T), rng)
            if sl is None: ok = False; break
            lo, hi = sl
            X, Z = (hi, lo) if T > 0 else (lo, hi)
            h[x] = X; h[y] = -eps * Z
        if not ok: continue
        # occurrence heights per apple must increase
        good = True
        for a in range(A):
            hs = [occ_sym[a * (P - 1) + j][1] * h[occ_sym[a * (P - 1) + j][0]] for j in range(P - 1)]
            if not all(-1 < hs[j] < hs[j + 1] < 1 for j in range(P - 2)) or not (-1 < hs[0]):
                good = False; break
        if good:
            # verify residuals
            Y = np.array([G(h[s]) for s in range(n)] + [1.0])
            if np.max(np.abs(R @ Y)) < 1e-9:
                return h
    return None

# ---------- driver: groupings restricted to series classes only ----------
def set_partitions(items):
    if not items:
        yield []; return
    first, rest = items[0], items[1:]
    for part in set_partitions(rest):
        yield [[first]] + part
        for i in range(len(part)):
            yield part[:i] + [[first] + part[i]] + part[i + 1:]

def run(maxsym=6, tries=400, seed=1, limit=None):
    rng = random.Random(seed)
    stats = dict(parts=0, graphs=0, groupings=0, solvable=0, realised=0)
    found = []
    for lab in partitions():
        stats['parts'] += 1
        if limit and stats['parts'] > limit: break
        E = edges_of(lab)
        deg = [0] * K
        for t, hd, a, j in E: deg[t] += 1; deg[hd] += 1
        if min(deg) < 2: continue
        N = np.zeros((K, len(E)))
        for i, (t, hd, a, j) in enumerate(E): N[t, i] += 1; N[hd, i] -= 1
        if np.linalg.matrix_rank(N) != K - 1: continue        # connected
        stats['graphs'] += 1
        u, sv, vt = np.linalg.svd(N)
        null = vt[K - 1:].T                                     # cycle space
        classes, sign = [], {}
        for i in range(len(E)):
            v = null[i]
            if np.allclose(v, 0, atol=1e-8):
                continue
            for c in classes:
                w = null[c[0]]
                if np.allclose(v, w, atol=1e-7): c.append(i); sign[i] = 1; break
                if np.allclose(v, -w, atol=1e-7): c.append(i); sign[i] = -1; break
            else:
                classes.append([i]); sign[i] = 1
        bridges = [i for i in range(len(E)) if np.allclose(null[i], 0, atol=1e-8)]
        rhs = [THREE7 - Fr(k, 2) for k in caps_of(lab)]
        class_parts = [list(set_partitions(c)) for c in classes]
        for combo in itertools.product(*class_parts):
            groups = [g for part in combo for g in part] + [[b] for b in bridges]
            n = len(groups)
            if n > maxsym: continue
            bad = False
            occ_sym = [None] * len(E)
            for gi, g in enumerate(groups):
                for e in g: occ_sym[e] = (gi, sign.get(e, 1))
                seen = set()
                for e in g:
                    key = (E[e][2], occ_sym[e][1])
                    if key in seen: bad = True
                    seen.add(key)
            if bad: continue
            stats['groupings'] += 1
            M = [[Fr(0)] * n for _ in range(K)]
            for e, (t, hd, a, j) in enumerate(E):
                gi, sg = occ_sym[e]
                M[t][gi] += sg; M[hd][gi] -= sg
            pairs = pair_solvable(M, rhs, n)
            if pairs is None: continue
            stats['solvable'] += 1
            h = realise(M, rhs, n, pairs, occ_sym, tries, rng)
            if h is not None:
                stats['realised'] += 1
                found.append((lab, groups, occ_sym, pairs, h))
                print('FOUND', lab, groups, pairs, h, flush=True)
    print(stats)
    return found

if __name__ == '__main__':
    lim = int(sys.argv[1]) if len(sys.argv) > 1 else None
    run(limit=lim)
