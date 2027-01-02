# Three apples, seven kids

A puzzle write-up (in Traditional Chinese) with three animations:

> Seven kids share three apples, and you may cut only four times. How do you split them evenly?

The joke answer is to juice them. `index.html` works through what happens if you insist on cutting:
which cutting rules make it impossible, why a solution that measures arbitrary real lengths is
"too strong", and a straightedge-and-compass solution for spherical apples that needs only
**three cuts**.

## The three-cut solution

Cut each apple perpendicular to one diameter at heights −5/7, −3/7, −2/7, −1/7, 0, 2/7, 4/7
(radius 1). A slab from height u to v holds G(v) − G(u) of the apple, with G(u) = (3u − u³)/4, so
the 8 slabs hold 38, 98, 64, 70, 73, 143, 119 and 81 parts in 686:

- slabs 1, 3, 5, 7: 38 + 64 + 73 + 119 = 294 = 3/7
- slabs 4, 6, 8: 70 + 143 + 81 = 294 = 3/7
- slab 2: 98 = 1/7, and the seventh kid gets one from each apple.

Rearranging the pieces between cuts turns the 7 cuts per apple into 3 strokes (8 = 2³). All
heights are rational, so they can be marked with straightedge and compass.

`NOTES.md` (Traditional Chinese) has the material that didn't make it onto the page: the
graph-theoretic form of the two-cut argument, the genus-10 curve behind the most natural
two-cut plan, open directions, a list of corrections made along the way, construction
details, and a log of every search run.

## Viewing the page

Open `index.html` in a browser. It loads three.js and Google Fonts from CDNs, so it needs a
network connection. The 2D animation works without WebGL; the two 3D ones need it.

## `research/`

The scripts behind the numbers on the page. Python 3; dependencies in brackets.

| Script | What it does |
| --- | --- |
| `slabs.py` | First ILP attempt at a grid of rational cut heights [`pulp`, `highspy`]. |
| `enum_search.py` | Exhaustive search for two rounds of cuts on a 1/n grid. |
| `cpsat.py` | CP-SAT search: 3 balls, slabs on a 1/n grid, at most C cuts per ball [`ortools`]. |
| `cpsat_min.py` | The same, minimising the cuts per ball. `python3 cpsat_min.py 7 13 540` finds the three-cut solution above. |
| `aligned.py` | Balls kept in a row and cut identically by ≤ k parallel planes. |
| `curve.py`, `ec.py`, `ec_points.py` | Rational slabs of volume exactly c ↔ rational points on E_c: y² = x³ + 36x² − 6912c²; ranks, torsion and explicit points [`cypari2`]. |
| `mixed.py` | CP-SAT with the 28-digit rational 3/7 slab added to the grid [`ortools`]. |
| `twocut.py` | Two-cut designs with shared heights, solvable by successive square roots (groupings within series classes) [`numpy`]. |
| `twocut2.py` | Broader grouping search for 12 slabs. `python3 twocut2.py 2 0` and `python3 twocut2.py 2 1` split the work over two processes; about an hour in total. |
| `twocut3.py` | The same search when some apples are cut fewer times. |

## Status of the two-cut question

Two cuts are the lower bound, and two cuts would need a piece of exactly 3/7. Such slabs are
easy with a square root (for example width 2/3 centred at 2√105/63), so that is not the
obstruction. The `twocut*.py` searches found **no** two-cut design with parallel cuts that can be
solved by successive square roots (about 24k share graphs and 31.5M ways of sharing heights for 12
slabs, none for fewer). This is evidence, not a proof: it covers only that solving strategy and
only parallel cuts.

`twocut.py`, `twocut2.py` and `twocut3.py` were reconstructed after the original working copies
were lost; the logic is the same as the runs reported above.
