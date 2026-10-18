#!/usr/bin/env python3
"""
E-graphs from scratch: a tiny, pure-Python e-graph you can read in one sitting.

Run:  python3 egraph-exercise.py
No dependencies. Every number printed here is what the lesson's reveals quote.

What is inside:
  1. union-find with path compression
  2. an e-graph: hashcons + e-classes + parent lists
  3. egg-style deferred rebuilding (restores congruence in one batch)
  4. backtracking e-matching
  5. equality saturation  (match -> apply -> rebuild, until nothing changes)
  6. greedy bottom-up extraction with a cost function
  7. why greedy extraction is not optimal once sharing matters
  8. how fast associativity + commutativity blow up
  9. read-only matching can run in parallel and give the same answer
"""
import itertools
import random
from concurrent.futures import ThreadPoolExecutor


# ---------------------------------------------------------------- terms
def parse(src):
    """'(/ (* a 2) 2)' -> ('/', ('*', 'a', '2'), '2');  '?x' stays a string pattern variable."""
    toks = src.replace("(", " ( ").replace(")", " ) ").split()
    pos = 0

    def go():
        nonlocal pos
        t = toks[pos]; pos += 1
        if t == "(":
            op = toks[pos]; pos += 1
            kids = []
            while toks[pos] != ")":
                kids.append(go())
            pos += 1
            return (op, *kids)
        return t
    return go()


def show(t):
    if isinstance(t, str):
        return t
    op, a, b = t
    return f"({show(a)} {op} {show(b)})"


# ---------------------------------------------------------------- 1. union-find
class UnionFind:
    def __init__(self):
        self.parent = []

    def make(self):
        self.parent.append(len(self.parent))
        return len(self.parent) - 1

    def find(self, x):
        root = x
        while self.parent[root] != root:
            root = self.parent[root]
        while self.parent[x] != root:          # path compression: point everything at the root
            self.parent[x], x = root, self.parent[x]
        return root

    def union(self, a, b):
        a, b = self.find(a), self.find(b)
        if a == b:
            return a
        if b < a:
            a, b = b, a
        self.parent[b] = a                     # keep the older id as representative
        return a


# ---------------------------------------------------------------- 2-3. the e-graph
class EGraph:
    def __init__(self):
        self.uf = UnionFind()
        self.nodes = {}       # class id -> set of e-nodes   (e-node = (op, child_class, ...))
        self.parents = {}     # class id -> list of (e-node, class id) that use this class as a child
        self.hashcons = {}    # canonical e-node -> class id
        self.worklist = []
        self.congruent_merges = 0

    def find(self, c):
        return self.uf.find(c)

    def canon(self, node):
        op, *kids = node
        return (op, *[self.find(k) for k in kids])

    def add(self, node):
        node = self.canon(node)
        if node in self.hashcons:              # hashconsing: an identical e-node already exists
            return self.find(self.hashcons[node])
        c = self.uf.make()
        self.nodes[c] = {node}
        self.parents[c] = []
        for k in node[1:]:
            self.parents[self.find(k)].append((node, c))
        self.hashcons[node] = c
        return c

    def add_term(self, t):
        if isinstance(t, str):
            return self.add((t,))
        op, *kids = t
        return self.add((op, *[self.add_term(k) for k in kids]))

    def merge(self, a, b):
        a, b = self.find(a), self.find(b)
        if a == b:
            return False
        r = self.uf.union(a, b)
        o = b if r == a else a
        self.nodes[r] |= self.nodes.pop(o)
        self.parents[r] += self.parents.pop(o)
        self.worklist.append(r)                # defer the repair: that is egg's key trick
        return True

    def rebuild(self):
        while self.worklist:
            todo = {self.find(c) for c in self.worklist}   # dedupe: many merges -> one repair
            self.worklist = []
            for c in todo:
                self.repair(c)
        for c in self.nodes:                   # tidy each class's own e-nodes
            self.nodes[c] = {self.canon(n) for n in self.nodes[c]}

    def repair(self, c):
        c = self.find(c)
        for node, pc in self.parents[c]:
            self.hashcons.pop(node, None)
            self.hashcons[self.canon(node)] = self.find(pc)
        fresh = {}
        for node, pc in self.parents[c]:
            node = self.canon(node)
            if node in fresh:                  # two parents became identical: congruence!
                if self.merge(pc, fresh[node]):
                    self.congruent_merges += 1
            fresh[node] = self.find(pc)
        self.parents[self.find(c)] = list(fresh.items())

    def classes(self):
        return {c: sorted(ns, key=str) for c, ns in self.nodes.items()}

    def size(self):
        return len(self.nodes), sum(len(ns) for ns in self.nodes.values())

    # ------------------------------------------------------------ 4. e-matching
    def ematch(self, pat, c, subst):
        """Yield every substitution under which pattern `pat` matches something in class c."""
        c = self.find(c)
        if isinstance(pat, str) and pat.startswith("?"):
            if pat in subst:
                if self.find(subst[pat]) == c:
                    yield subst
            else:
                yield {**subst, pat: c}
            return
        op, *kids = (pat,) if isinstance(pat, str) else pat
        for node in list(self.nodes[c]):
            if node[0] != op or len(node) - 1 != len(kids):
                continue
            substs = [subst]
            for kp, kc in zip(kids, node[1:]):
                substs = [s2 for s in substs for s2 in self.ematch(kp, kc, s)]
            yield from substs

    def search(self, lhs):
        return [(c, s) for c in sorted(self.nodes) for s in self.ematch(lhs, c, {})]

    def instantiate(self, pat, subst):
        if isinstance(pat, str):
            return self.find(subst[pat]) if pat.startswith("?") else self.add((pat,))
        op, *kids = pat
        return self.add((op, *[self.instantiate(k, subst) for k in kids]))


# ---------------------------------------------------------------- 5. equality saturation
RULES = {
    "mul-shift": ("(* ?x 2)", "(<< ?x 1)"),
    "reassoc":   ("(/ (* ?x ?y) ?z)", "(* ?x (/ ?y ?z))"),
    "div-self":  ("(/ ?x ?x)", "1"),
    "mul-one":   ("(* ?x 1)", "?x"),
    "comm-mul":  ("(* ?x ?y)", "(* ?y ?x)"),
    "comm-add":  ("(+ ?x ?y)", "(+ ?y ?x)"),
    "assoc-add": ("(+ (+ ?x ?y) ?z)", "(+ ?x (+ ?y ?z))"),
    "assoc-add-r": ("(+ ?x (+ ?y ?z))", "(+ (+ ?x ?y) ?z)"),
}
RULES = {k: (parse(l), parse(r)) for k, (l, r) in RULES.items()}


def saturate(g, rule_names, max_iters=10, node_limit=100_000, verbose=False, shuffle=None):
    for it in range(1, max_iters + 1):
        before = g.size()
        matches = [(name, c, s) for name in rule_names for (c, s) in g.search(RULES[name][0])]  # read-only
        if shuffle is not None:
            shuffle.shuffle(matches)
        unions = 0
        for name, c, s in matches:                                                           # write
            new = g.instantiate(RULES[name][1], s)
            unions += g.merge(c, new)
        g.rebuild()                                                                          # repair
        after = g.size()
        if verbose:
            print(f"  iter {it}: {len(matches):3d} matches, {unions} unions -> {after[0]} classes, {after[1]} e-nodes")
        if unions == 0 and after == before:
            return it, "saturated"
        if after[1] > node_limit:
            return it, "node limit"
    return max_iters, "iteration limit"


# ---------------------------------------------------------------- 6. extraction
COSTS = {
    "size":     lambda op: 1,
    "hardware": lambda op: {"*": 4, "/": 8, "<<": 1, "+": 1}.get(op, 0),
}


def extract(g, root, cost="size"):
    """Greedy bottom-up: best[c] = min over e-nodes of op cost + sum of children's best cost."""
    f = COSTS[cost]
    best = {}
    changed = True
    while changed:
        changed = False
        for c, ns in g.nodes.items():
            for n in ns:
                kids = [g.find(k) for k in n[1:]]
                if all(k in best for k in kids):
                    cst = f(n[0]) + sum(best[k][0] for k in kids)
                    if c not in best or cst < best[c][0]:
                        best[c] = (cst, n)
                        changed = True

    def term(c):
        _, n = best[g.find(c)]
        return n[0] if len(n) == 1 else (n[0], *[term(k) for k in n[1:]])
    return best[g.find(root)][0], term(root)


def destructive(src, order, max_steps=12):
    """Rewrite in place: apply the first rule (in priority order) that matches anywhere."""
    def match(p, t, s):
        if isinstance(p, str) and p.startswith("?"):
            if p in s:
                return s if s[p] == t else None
            return {**s, p: t}
        if isinstance(p, str) or isinstance(t, str):
            return s if p == t else None
        if p[0] != t[0] or len(p) != len(t):
            return None
        for pp, tt in zip(p[1:], t[1:]):
            s = match(pp, tt, s)
            if s is None:
                return None
        return s

    def inst(p, s):
        if isinstance(p, str):
            return s[p] if p.startswith("?") else p
        return (p[0], *[inst(k, s) for k in p[1:]])

    def once(t, lhs, rhs):
        s = match(lhs, t, {})
        if s is not None:
            return inst(rhs, s)
        if isinstance(t, str):
            return None
        for i, k in enumerate(t[1:], 1):
            r = once(k, lhs, rhs)
            if r is not None:
                return t[:i] + (r,) + t[i + 1:]
        return None

    t, seen, path = parse(src), set(), []
    for _ in range(max_steps):
        path.append(show(t))
        if t in seen:
            return path, "loops forever"
        seen.add(t)
        for name in order:
            r = once(t, *RULES[name])
            if r is not None:
                t = r
                break
        else:
            return path, "no rule applies"
    return path, "step limit"


# ================================================================= run it
def heading(s):
    print("\n" + s + "\n" + "-" * len(s))


heading("1. Union-find")
uf = UnionFind()
ids = [uf.make() for _ in range(6)]
uf.union(1, 2); uf.union(3, 4); uf.union(2, 4)
print("parents after union(1,2), union(3,4), union(2,4):", uf.parent)
print("find(4) =", uf.find(4), "  find(5) =", uf.find(5))
print("parents after path compression:", uf.parent)

heading("2. Phase ordering with destructive rewriting on (a*2)/2")
E = "(/ (* a 2) 2)"
for order in (["mul-shift", "reassoc", "div-self", "mul-one"],
              ["reassoc", "mul-shift", "div-self", "mul-one"],
              ["comm-mul", "mul-shift", "reassoc", "div-self", "mul-one"]):
    path, end = destructive(E, order)
    print(f"  {order[0]:9s} first: {' => '.join(path)}   [{end}]")

heading("3. Build (a*2)/2 as an e-graph")
g = EGraph()
root = g.add_term(parse(E))
for c, ns in g.classes().items():
    print(f"  e-class {c}: {ns}")
print("  hashcons has", len(g.hashcons), "entries; the two '2's are ONE e-class (sharing)")

heading("4. Congruence: merge a = b, then rebuild")
h = EGraph()
fa = h.add_term(parse("(f a)")); fb = h.add_term(parse("(f b)"))
a, b = h.add(("a",)), h.add(("b",))
h.merge(a, b)
print("  after merge, before rebuild: f(a) and f(b) same class?", h.find(fa) == h.find(fb))
h.rebuild()
print("  after rebuild:               f(a) and f(b) same class?", h.find(fa) == h.find(fb),
      f"(congruent merges: {h.congruent_merges})")

heading("5. Equality saturation on (a*2)/2")
BASE = ["mul-shift", "reassoc", "div-self", "mul-one"]
for iters in (1, 10):
    g = EGraph(); root = g.add_term(parse(E))
    print(f"  max {iters} iteration(s):")
    n, why = saturate(g, BASE, max_iters=iters, verbose=True)
    for cost in ("size", "hardware"):
        c, t = extract(g, root, cost)
        print(f"    extract by {cost:8s}: {show(t):14s} cost {c}")
print("  final e-classes:")
for c, ns in g.classes().items():
    print(f"    e-class {c}: {ns}")

heading("6. Rules matter more than order: drop 'reassoc'")
g = EGraph(); root = g.add_term(parse(E))
print("  ", saturate(g, ["mul-shift", "div-self", "mul-one"]))
print("   best by hardware cost:", show(extract(g, root, "hardware")[1]))

heading("7. Add commutativity: it never saturates")
g = EGraph(); root = g.add_term(parse(E))
n, why = saturate(g, BASE + ["comm-mul"], max_iters=10, verbose=True)
print(f"  stopped: {why}. Still extracts {show(extract(g, root)[1])!r}, but the e-graph keeps growing:")
print("  it has learned a = 2*(a/2) = 2*(2*((a/2)/2)) = ...  (all true, all useless)")

heading("8. Associativity + commutativity blow-up on a1+a2+...+an")
print("   n | iters | e-classes | e-nodes | 3^n - 2^(n+1) + 1 + n")
for n in range(3, 8):
    src = "a1"
    for i in range(2, n + 1):
        src = f"(+ {src} a{i})"
    g = EGraph(); g.add_term(parse(src))
    it, why = saturate(g, ["comm-add", "assoc-add", "assoc-add-r"], max_iters=20)
    cls, nds = g.size()
    print(f"  {n:2d} | {it:5d} | {cls:9d} | {nds:7d} | {3**n - 2**(n+1) + 1 + n}")

heading("9. Greedy extraction vs. sharing")
# root = pair(P, Q). P can be x(S) or p; Q can be y(S) or q. S is expensive but shareable.
g = EGraph()
S = g.add(("S",)); p = g.add(("p",)); q = g.add(("q",))
P = g.add(("x", S)); Q = g.add(("y", S)); g.merge(P, p); g.merge(Q, q); g.rebuild()
R = g.add(("pair", g.find(P), g.find(Q)))
COSTS["share"] = lambda op: {"S": 10, "p": 7, "q": 7, "x": 1, "y": 1, "pair": 1}[op]
tree_cost, t = extract(g, R, "share")
print(f"  greedy (tree cost): {t}  cost {tree_cost}")
# brute force over one e-node choice per class, counting each class once (DAG cost)
choices = {c: sorted(ns, key=str) for c, ns in g.nodes.items()}
best = None
for pick in itertools.product(*choices.values()):
    sel = dict(zip(choices, pick))
    used, stack = set(), [g.find(R)]
    while stack:
        c = stack.pop()
        if c in used:
            continue
        used.add(c); stack += [g.find(k) for k in sel[c][1:]]
    cost = sum(COSTS["share"](sel[c][0]) for c in used)
    if best is None or cost < best[0]:
        best = (cost, {c: sel[c][0] for c in sorted(used)})
print(f"  optimal (DAG cost, S counted once): choose {best[1]}  cost {best[0]}")

heading("10. Matching is read-only, so it can run in parallel")
src = "a1"
for i in range(2, 7):
    src = f"(+ {src} a{i})"
g = EGraph(); g.add_term(parse(src))
saturate(g, ["comm-add", "assoc-add"], max_iters=2)
names = ["comm-add", "assoc-add", "assoc-add-r"]
serial = sorted((n, c, tuple(sorted(s.items()))) for n in names for c, s in g.search(RULES[n][0]))
with ThreadPoolExecutor(max_workers=3) as pool:   # one rule per worker; nobody writes during search
    parts = pool.map(lambda n: [(n, c, tuple(sorted(s.items()))) for c, s in g.search(RULES[n][0])], names)
parallel = sorted(m for part in parts for m in part)
print(f"  serial matches: {len(serial)}, parallel matches: {len(parallel)}, identical: {serial == parallel}")
sizes = set()
for seed in range(5):                              # apply order should not change the final result
    g2 = EGraph(); g2.add_term(parse(src))
    saturate(g2, names, max_iters=20, shuffle=random.Random(seed))
    sizes.add(g2.size())
print(f"  final (classes, e-nodes) over 5 shuffled apply orders: {sizes}")
print("  (CPython's GIL means threads here show correctness, not speed.)")

heading("Your turn")
print("""  a) Add the rule (<< ?x 1) -> (* ?x 2). Does section 5 still saturate? Why is that fine?
  b) In section 9 set S's cost to 4. Does greedy still lose to the DAG optimum?
  c) Make section 8 use only comm-add. Predict e-classes and e-nodes before running.""")
