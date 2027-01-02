"""Broader grouping search (3 apples x 3 cuts = 12 slabs).

For every share graph, every subspace C' of its cycle space spanned by small
integer cycle vectors (dim 1, 2, 3), merge the edges C' cannot tell apart,
optionally merge the edges C' ignores, then test pair-solvability exactly and
try to realise numerically.

Usage: python3 twocut2.py NPROC PID     (run NPROC copies with PID = 0..NPROC-1)
"""
import sys, itertools, random, time
import numpy as np
from fractions import Fraction as Fr
import twocut as tc

K, A, P = 7, 3, 4

def signed_partitions(items, maxgroups):
    """set partitions of items into <= maxgroups groups, each item with a sign (first of group +1)"""
    for part in tc.set_partitions(items):
        if len(part) > maxgroups: continue
        rest = [g[1:] for g in part]
        flat = [e for g in rest for e in g]
        for signs in itertools.product((1, -1), repeat=len(flat)):
            sg = dict(zip(flat, signs))
            yield [[(g[0], 1)] + [(e, sg[e]) for e in g[1:]] for g in part]

def fundamental_cycles(E):
    adj = {v: [] for v in range(K)}
    for i, (t, h, a, j) in enumerate(E):
        adj[t].append((h, i, 1)); adj[h].append((t, i, -1))
    parent = {0: None}; order = [0]
    for v in order:
        for w, i, s in adj[v]:
            if w not in parent:
                parent[w] = (v, i, s); order.append(w)
    tree = {parent[v][1] for v in parent if parent[v] is not None}
    def path_to_root(v):
        vec = np.zeros(len(E))
        while parent[v] is not None:
            u, i, s = parent[v]
            vec[i] += s; v = u
        return vec
    cyc = []
    for i, (t, h, a, j) in enumerate(E):
        if i in tree: continue
        vec = path_to_root(t) - path_to_root(h)
        vec[i] += 1
        cyc.append(vec)
    return cyc

def classes_for(Z, nE):
    """Z: list of cycle vectors. Group edges by coefficient tuple up to sign."""
    cols = np.array(Z).T
    zero, cls = [], []
    for e in range(nE):
        v = cols[e]
        if np.allclose(v, 0): zero.append(e); continue
        for c in cls:
            w = cols[c[0][0]]
            if np.allclose(v, w): c.append((e, 1)); break
            if np.allclose(v, -w): c.append((e, -1)); break
        else:
            cls.append([(e, 1)])
    return cls, zero

NPROC, PID = 1, 0

def run(maxsym=6, tries=300, seed=7, coef=(-1, 0, 1)):
    rng = random.Random(seed)
    st = dict(graphs=0, groupings=0, solvable=0, realised=0)
    t0 = time.time()
    for idx, lab in enumerate(tc.partitions()):
        if idx % NPROC != PID: continue
        if idx % 20000 == 0:
            print('progress', idx, st, round(time.time() - t0), flush=True)
        E = tc.edges_of(lab)
        deg = [0] * K
        for t, h, a, j in E: deg[t] += 1; deg[h] += 1
        if min(deg) < 2: continue
        N = np.zeros((K, len(E)))
        for i, (t, h, a, j) in enumerate(E): N[t, i] += 1; N[h, i] -= 1
        if np.linalg.matrix_rank(N) != K - 1: continue
        st['graphs'] += 1
        B = fundamental_cycles(E)
        vecs = [sum(ci * b for ci, b in zip(c, B))
                for c in itertools.product(coef, repeat=len(B)) if any(c)]
        subspaces = [B] + [[v] for v in vecs]
        subspaces += [[v, w] for v, w in itertools.combinations(vecs, 2)
                      if np.linalg.matrix_rank(np.array([v, w])) == 2]
        rhs = [tc.THREE7 - Fr(k, 2) for k in tc.caps_of(lab)]
        tried = set()
        for Z in subspaces:
            cls, zero = classes_for(Z, len(E))
            base = len(cls)
            if base > maxsym: continue
            zopts = [[]] if not zero else list(signed_partitions(zero, maxsym - base))
            for zg in zopts:
                groups = cls + zg
                key = tuple(sorted(tuple(sorted(g)) for g in groups))
                if key in tried: continue
                tried.add(key)
                n = len(groups)
                occ_sym = [None] * len(E); bad = False
                for gi, g in enumerate(groups):
                    seen = set()
                    for e, s in g:
                        occ_sym[e] = (gi, s)
                        k2 = (E[e][2], s)
                        if k2 in seen: bad = True
                        seen.add(k2)
                if bad: continue
                st['groupings'] += 1
                # quick float budget test: rank r must satisfy 2r <= n
                Mf = np.zeros((K, n + 1))
                for e, (t, h, a, j) in enumerate(E):
                    gi, sg = occ_sym[e]; Mf[t, gi] += sg; Mf[h, gi] -= sg
                for S in range(K): Mf[S, n] = -float(rhs[S])
                rf = np.linalg.matrix_rank(Mf)
                if 2 * rf > n or np.linalg.matrix_rank(Mf[:, :n]) != rf: continue
                M = [[Fr(0)] * n for _ in range(K)]
                for e, (t, h, a, j) in enumerate(E):
                    gi, sg = occ_sym[e]; M[t][gi] += sg; M[h][gi] -= sg
                pairs = tc.pair_solvable(M, rhs, n)
                if pairs is None: continue
                st['solvable'] += 1
                hsol = tc.realise(M, rhs, n, pairs, occ_sym, tries, rng)
                if st['solvable'] <= 5:
                    print('solvable', lab, groups, pairs, 'realised' if hsol else 'no-real', flush=True)
                if hsol is not None:
                    st['realised'] += 1
                    print('FOUND', lab, groups, pairs, hsol, flush=True)
    print(st, flush=True)

if __name__ == '__main__':
    if len(sys.argv) > 2:
        NPROC, PID = int(sys.argv[1]), int(sys.argv[2])
    run()
