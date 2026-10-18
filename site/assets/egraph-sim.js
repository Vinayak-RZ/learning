/* A small, honest e-graph engine for the e-graphs lesson.
 * Union-find with path halving, a hashcons, egg-style deferred rebuilding,
 * backtracking e-matching, equality saturation in match / apply / rebuild phases,
 * bottom-up extraction, destructive rewriting for comparison, and an AC "blowup" workload.
 * Works in the browser (window.EGraphSim) and in Node (module.exports). */
(function (root) {
  "use strict";

  // ---------- terms and patterns ----------
  // term:    { op: "a" | "2" | "*" | "/" | "<<" | "+", ch: [term, ...] }
  // pattern: same, or { v: "x" } for a pattern variable
  function parse(src) {
    const toks = src.match(/\(|\)|[^\s()]+/g); let i = 0;
    function go() {
      const t = toks[i++];
      if (t === "(") { const op = toks[i++], ch = []; while (toks[i] !== ")") ch.push(go()); i++; return { op, ch }; }
      if (t[0] === "?") return { v: t.slice(1) };
      return { op: t, ch: [] };
    }
    return go();
  }
  const PREC = { "+": 1, "<<": 1, "*": 2, "/": 2 };
  function show(t, parentPrec = 0, right = false) {
    if (t.v) return "?" + t.v;
    if (!t.ch.length) return t.op;
    const p = PREC[t.op] || 3, sym = t.op === "*" ? "×" : t.op === "/" ? "÷" : t.op;
    const s = show(t.ch[0], p, false) + " " + sym + " " + show(t.ch[1], p, true);
    return p < parentPrec || (right && p === parentPrec) ? "(" + s + ")" : s;
  }
  const size = (t) => 1 + t.ch.reduce((s, c) => s + size(c), 0);
  const eqTerm = (a, b) => a.op === b.op && a.ch.length === b.ch.length && a.ch.every((c, i) => eqTerm(c, b.ch[i]));

  const RULES = {
    "mul-shift": { lhs: "(* ?x 2)", rhs: "(<< ?x 1)", label: "x × 2 → x << 1" },
    "reassoc":   { lhs: "(/ (* ?x ?y) ?z)", rhs: "(* ?x (/ ?y ?z))", label: "(x × y) ÷ z → x × (y ÷ z)" },
    "div-self":  { lhs: "(/ ?x ?x)", rhs: "1", label: "x ÷ x → 1" },
    "mul-one":   { lhs: "(* ?x 1)", rhs: "?x", label: "x × 1 → x" },
    "comm-mul":  { lhs: "(* ?x ?y)", rhs: "(* ?y ?x)", label: "x × y → y × x" },
    "comm-add":  { lhs: "(+ ?x ?y)", rhs: "(+ ?y ?x)", label: "x + y → y + x" },
    "assoc-add": { lhs: "(+ (+ ?x ?y) ?z)", rhs: "(+ ?x (+ ?y ?z))", label: "(x + y) + z → x + (y + z)" },
    "assoc-add-r": { lhs: "(+ ?x (+ ?y ?z))", rhs: "(+ (+ ?x ?y) ?z)", label: "x + (y + z) → (x + y) + z" },
  };
  for (const k in RULES) { RULES[k].L = parse(RULES[k].lhs); RULES[k].R = parse(RULES[k].rhs); RULES[k].name = k; }

  // Cost models for extraction. Leaves cost 1 under "size"; under "hardware" a leaf is free.
  const COSTS = {
    size:     { name: "Term size", op: () => 1 },
    hardware: { name: "Cycles (× 4, ÷ 8, << 1)", op: (o) => ({ "*": 4, "/": 8, "<<": 1, "+": 1 }[o] ?? 0) },
  };

  // ---------- the e-graph ----------
  class EGraph {
    constructor() { this.parent = []; this.classes = new Map(); this.memo = new Map(); this.pending = []; this.work = { visits: 0, adds: 0, unions: 0, repairs: 0 }; }
    find(i) { const p = this.parent; while (p[i] !== i) { p[i] = p[p[i]]; i = p[i]; } return i; }
    canon(n) { return { op: n.op, ch: n.ch.map((c) => this.find(c)) }; }
    key(n) { return n.op + "(" + n.ch.join(",") + ")"; }
    add(n) {
      n = this.canon(n); const k = this.key(n);
      if (this.memo.has(k)) return this.find(this.memo.get(k));
      const id = this.parent.length; this.parent.push(id); this.work.adds++;
      this.classes.set(id, { id, nodes: [n], parents: [] });
      for (const c of n.ch) this.classes.get(this.find(c)).parents.push([n, id]);
      this.memo.set(k, id); return id;
    }
    addTerm(t) { return this.add({ op: t.op, ch: t.ch.map((c) => this.addTerm(c)) }); }
    union(a, b) {
      a = this.find(a); b = this.find(b); if (a === b) return false;
      if (b < a) [a, b] = [b, a];                    // keep the older (smaller) id as the representative
      this.parent[b] = a; this.work.unions++;
      const A = this.classes.get(a), B = this.classes.get(b);
      A.nodes.push(...B.nodes); A.parents.push(...B.parents); this.classes.delete(b);
      this.pending.push(a); return true;
    }
    // egg's rebuild: deduplicate the worklist, repair each class's parents, merge congruent parents.
    rebuild() {
      let rounds = 0, congruent = 0;
      while (this.pending.length) {
        const todo = [...new Set(this.pending.map((c) => this.find(c)))]; this.pending = []; rounds++;
        for (const c of todo) congruent += this.repair(c);
      }
      for (const C of this.classes.values()) {      // canonicalise and dedupe every class's own nodes
        const seen = new Map(); for (const n of C.nodes) { const m = this.canon(n); seen.set(this.key(m), m); }
        C.nodes = [...seen.values()].sort((x, y) => (this.key(x) < this.key(y) ? -1 : 1));
      }
      return { rounds, congruent };
    }
    repair(cid) {
      const C = this.classes.get(this.find(cid)); if (!C) return 0; this.work.repairs++;
      for (const [n] of C.parents) this.memo.delete(this.key(n));
      for (const [n, pc] of C.parents) { const m = this.canon(n); this.memo.set(this.key(m), this.find(pc)); }
      const fresh = new Map(); let merged = 0;
      for (const [n, pc] of C.parents) {
        const m = this.canon(n), k = this.key(m);
        if (fresh.has(k)) { if (this.union(pc, fresh.get(k)[1])) merged++; }
        fresh.set(k, [m, this.find(pc)]);
      }
      const D = this.classes.get(this.find(cid)); D.parents = [...fresh.values()];
      return merged;
    }
    // backtracking e-matching
    match(p, cid, s, out) {
      cid = this.find(cid);
      if (p.v) { if (p.v in s) { if (this.find(s[p.v]) === cid) out.push(s); } else out.push({ ...s, [p.v]: cid }); return; }
      for (const n of this.classes.get(cid).nodes) {
        this.work.visits++;
        if (n.op !== p.op || n.ch.length !== p.ch.length) continue;
        let ss = [s];
        for (let i = 0; i < p.ch.length && ss.length; i++) { const nx = []; for (const t of ss) this.match(p.ch[i], n.ch[i], t, nx); ss = nx; }
        out.push(...ss);
      }
    }
    // per (optional): Map "rule:class" -> e-node visits spent matching there, one unit of parallel work
    search(rule, per) {
      const out = [];
      for (const id of [...this.classes.keys()].sort((a, b) => a - b)) {
        const v0 = this.work.visits, ms = []; this.match(rule.L, id, {}, ms);
        if (per) per.set(rule.name + ":" + id, (per.get(rule.name + ":" + id) || 0) + this.work.visits - v0);
        for (const s of ms) out.push({ rule: rule.name, root: id, subst: s });
      }
      return out;
    }
    inst(p, s) { if (p.v) return this.find(s[p.v]); return this.add({ op: p.op, ch: p.ch.map((c) => this.inst(c, s)) }); }
    stats() { let n = 0; for (const C of this.classes.values()) n += C.nodes.length; return { classes: this.classes.size, nodes: n }; }
    // bottom-up extraction: best[c] = min over e-nodes of opcost + sum of children's best
    extract(costName = "size") {
      const cf = COSTS[costName].op, best = new Map(); let changed = true;
      while (changed) {
        changed = false;
        for (const C of this.classes.values()) for (const n of C.nodes) {
          if (!n.ch.every((c) => best.has(this.find(c)))) continue;
          const cost = cf(n.op) + n.ch.reduce((s, c) => s + best.get(this.find(c)).cost, 0);
          const cur = best.get(C.id);
          if (!cur || cost < cur.cost - 1e-9) { best.set(C.id, { cost, node: n }); changed = true; }
        }
      }
      const term = (c) => { const b = best.get(this.find(c)); return { op: b.node.op, ch: b.node.ch.map(term) }; };
      return { best, term, cost: (c) => best.get(this.find(c)).cost };
    }
  }

  // ---------- equality saturation as explicit phases ----------
  function runner(src, ruleNames, opts = {}) {
    const g = new EGraph(), rootTerm = parse(src), root = g.addTerm(rootTerm), rules = ruleNames.map((r) => RULES[r]);
    const maxIter = opts.maxIter ?? 10, nodeLimit = opts.nodeLimit ?? 50000;
    const st = { g, root, iter: 0, phase: "start", matches: [], log: [], done: false, reason: "", fresh: new Set(), mergedInto: new Set(), history: [] };
    st.history.push({ iter: 0, ...g.stats(), visits: 0, adds: 0, unions: 0, repairs: 0 });
    let w0 = { ...g.work }, before = null;
    st.step = function () {
      if (st.done) return st;
      if (st.phase === "start" || st.phase === "rebuild") {
        if (st.iter >= maxIter) { st.done = true; st.reason = "iteration limit"; return st; }
        st.iter++; w0 = { ...g.work }; before = g.stats();
        st.matches = []; st.perClass = new Map(); for (const r of rules) st.matches.push(...g.search(r, st.perClass));
        st.phase = "match"; st.fresh = new Set(); st.mergedInto = new Set();
        st.log.push(`Iteration ${st.iter} · match: ${st.matches.length} match${st.matches.length === 1 ? "" : "es"} (${countBy(st.matches)}). Read-only: the e-graph is unchanged.`);
      } else if (st.phase === "match") {
        const memo0 = new Set(g.memo.keys()); let unions = 0;
        for (const m of st.matches) { const id = g.inst(RULES[m.rule].R, m.subst); if (g.union(m.root, id)) { unions++; st.mergedInto.add(g.find(m.root)); } }
        for (const k of g.memo.keys()) if (!memo0.has(k)) st.fresh.add(k);
        st.phase = "apply"; st.lastUnions = unions;
        st.log.push(`Iteration ${st.iter} · apply: added ${st.fresh.size} e-node${st.fresh.size === 1 ? "" : "s"}, ${unions} union${unions === 1 ? "" : "s"}. Nothing is deleted; congruence may now be broken.`);
      } else if (st.phase === "apply") {
        const r = g.rebuild(); st.phase = "rebuild";
        const s = g.stats(), wk = { visits: g.work.visits - w0.visits, adds: g.work.adds - w0.adds, unions: g.work.unions - w0.unions, repairs: g.work.repairs - w0.repairs };
        st.history.push({ iter: st.iter, ...s, ...wk, perClass: [...st.perClass.values()] });
        st.log.push(`Iteration ${st.iter} · rebuild: ${r.congruent} congruent merge${r.congruent === 1 ? "" : "s"} in ${r.rounds} worklist round${r.rounds === 1 ? "" : "s"}. Now ${s.classes} e-classes, ${s.nodes} e-nodes.`);
        if (st.fresh.size === 0 && st.lastUnions === 0) { st.done = true; st.reason = "saturated"; st.log.push("Saturated: a full iteration added nothing new."); }
        else if (s.nodes > nodeLimit) { st.done = true; st.reason = "node limit"; }
      }
      return st;
    };
    st.run = function () { let guard = 0; while (!st.done && guard++ < 1000) st.step(); return st; };
    return st;
  }
  function countBy(ms) { const c = {}; ms.forEach((m) => (c[m.rule] = (c[m.rule] || 0) + 1)); return Object.entries(c).map(([k, v]) => `${k} ×${v}`).join(", ") || "none"; }

  // ---------- destructive (in-place) rewriting, for comparison ----------
  function matchTerm(p, t, s) {
    if (p.v) { if (p.v in s) return eqTerm(s[p.v], t) ? s : null; return { ...s, [p.v]: t }; }
    if (p.op !== t.op || p.ch.length !== t.ch.length) return null;
    for (let i = 0; i < p.ch.length; i++) { s = matchTerm(p.ch[i], t.ch[i], s); if (!s) return null; }
    return s;
  }
  const instTerm = (p, s) => (p.v ? s[p.v] : { op: p.op, ch: p.ch.map((c) => instTerm(c, s)) });
  function rewriteOnce(t, rule) {               // first match, outermost-leftmost
    const s = matchTerm(rule.L, t, {}); if (s) return instTerm(rule.R, s);
    for (let i = 0; i < t.ch.length; i++) { const r = rewriteOnce(t.ch[i], rule); if (r) { const ch = t.ch.slice(); ch[i] = r; return { op: t.op, ch }; } }
    return null;
  }
  function destructive(src, order, maxSteps = 12) {
    let t = parse(src); const steps = [{ term: t, rule: null }], seen = new Set([show(t)]);
    for (let k = 0; k < maxSteps; k++) {
      let next = null, used = null;
      for (const r of order) { next = rewriteOnce(t, RULES[r]); if (next) { used = r; break; } }
      if (!next) return { steps, end: "stuck", term: t };
      t = next; steps.push({ term: t, rule: used });
      const s = show(t); if (seen.has(s)) return { steps, end: "loop", term: t }; seen.add(s);
    }
    return { steps, end: "limit", term: t };
  }

  // ---------- AC blowup workload ----------
  function sumChain(n) { let s = "a1"; for (let i = 2; i <= n; i++) s = `(+ ${s} a${i})`; return s; }
  function blowup(n, ruleNames, maxIter = 12) { const r = runner(sumChain(n), ruleNames, { maxIter, nodeLimit: 60000 }); r.run(); return r; }

  // How many distinct terms does class c represent? Exact for acyclic e-graphs; Infinity if a cycle is reachable.
  function countTerms(g, c) {
    const memo = new Map(), onStack = new Set();
    function go(id) {
      id = g.find(id); if (memo.has(id)) return memo.get(id); if (onStack.has(id)) return Infinity;
      onStack.add(id); let total = 0;
      for (const n of g.classes.get(id).nodes) total += n.ch.reduce((p, k) => p * go(k), 1);
      onStack.delete(id); memo.set(id, total); return total;
    }
    return go(c);
  }

  // ---------- a cost model for parallel saturation ----------
  // Work units: 1 per e-node visited while matching, wA per add or union while applying, wR per class repaired.
  // Matching is split across P threads in chunks of one (rule, e-class) each, largest first onto the least-loaded
  // thread. A fraction f of the apply work can be spread across threads; rebuild stays serial. Each extra thread
  // costs s units per iteration (spawn, hand-off, barrier). A model, not a benchmark.
  function lanes(chunks, P) {
    const load = new Array(P).fill(0), parts = Array.from({ length: P }, () => []);
    [...chunks].sort((a, b) => b - a).forEach((w) => { let k = 0; for (let i = 1; i < P; i++) if (load[i] < load[k]) k = i; load[k] += w; parts[k].push(w); });
    return { load, parts };
  }
  function parallelModel(history, P, f, s = 8, wA = 2, wR = 2) {
    let T1 = 0, TP = 0, V = 0, busiest = null; const its = [];
    for (const h of history.slice(1)) {
      const apply = wA * (h.adds + h.unions), rebuild = wR * h.repairs, serial = h.visits + apply + rebuild;
      const L = lanes(h.perClass, P), match = Math.max(...L.load);
      const par = match + apply * (1 - f) + (apply * f) / P + rebuild + s * (P - 1);
      T1 += serial; TP += par; V += h.visits;
      const it = { iter: h.iter, serial, par, matchSerial: h.visits, match, apply, rebuild, lanes: L, biggest: Math.max(0, ...h.perClass) };
      its.push(it); if (!busiest || serial > busiest.serial) busiest = it;
    }
    const serialOnly = its.reduce((a, i) => a + (1 - f) * i.apply + i.rebuild, 0);   // what no number of threads removes
    return { T1, TP, speedup: T1 / TP, matchShare: V / T1, ceiling: T1 / serialOnly, its, busiest };
  }

  const api = { parse, show, size, RULES, COSTS, EGraph, runner, destructive, blowup, sumChain, countTerms, parallelModel, lanes };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.EGraphSim = api;
})(typeof window !== "undefined" ? window : this);
