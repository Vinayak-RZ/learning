// Process-optimisation sandbox for the "process optimisation" lesson.
// One decision: the tempering temperature x (550-700 °C) of a heat-treatment line.
// Hotter = faster line = more profit per hour, but softer steel. Spec: hardness >= spec (HB).
// Strategies: optimise the model once; RTO with constraint-value modifier adaptation;
// Bayesian optimisation with constrained expected improvement; a simplified safe BO.
// All numbers are made up.
(function () {
  const XMIN = 550, XMAX = 700, X0 = 600, GRID = 151;
  const z = (x) => (x - XMIN) / (XMAX - XMIN);
  const profitTrue = (x) => { const s = z(x); return 1000 + 1200 * s - 500 * s * s; };       // €/h
  const hardTrue = (x) => { const s = z(x); return 340 - 70 * s - 30 * s * s; };             // HB
  const hardModel = (x, bias) => hardTrue(x) + bias - 8 * z(x);                               // model is optimistic by bias - 8z
  const grid = Array.from({ length: GRID }, (_, i) => XMIN + (i * (XMAX - XMIN)) / (GRID - 1));

  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const n = () => { let p = 0, q = 0; while (p === 0) p = u(); q = u(); return Math.sqrt(-2 * Math.log(p)) * Math.cos(2 * Math.PI * q); };
    return { u, n };
  }
  function erf(x) { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return s * y; }
  const Phi = (v) => 0.5 * (1 + erf(v / Math.SQRT2));
  const phi = (v) => Math.exp(-0.5 * v * v) / Math.sqrt(2 * Math.PI);

  // true constrained optimum (by grid search, fine resolution)
  function trueOptimum(spec) {
    let best = null;
    for (let x = XMIN; x <= XMAX + 1e-9; x += 0.05) if (hardTrue(x) >= spec && (!best || profitTrue(x) > profitTrue(best))) best = x;
    return best;
  }
  // best x for the (corrected) model: max profit s.t. model hardness + eps >= spec + backoff
  function modelOptimum(bias, eps, spec, backoff) {
    let best = XMIN;
    for (let x = XMIN; x <= XMAX + 1e-9; x += 0.05) if (hardModel(x, bias) + eps >= spec + backoff) best = x; // profit increases with x
    return best;
  }

  // 1-D GP with squared-exponential kernel and constant mean
  function gp(X, Y, ell, sf, sn) {
    const n = X.length, m = Y.reduce((s, v) => s + v, 0) / n;
    const k = (a, b) => sf * sf * Math.exp(-0.5 * ((a - b) / ell) ** 2);
    const K = X.map((a, i) => X.map((b, j) => k(a, b) + (i === j ? sn * sn : 0)));
    // Cholesky
    const L = K.map((r) => r.map(() => 0));
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let s = K[i][j]; for (let p = 0; p < j; p++) s -= L[i][p] * L[j][p];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
    const solveL = (b) => { const y = []; for (let i = 0; i < n; i++) { let s = b[i]; for (let p = 0; p < i; p++) s -= L[i][p] * y[p]; y.push(s / L[i][i]); } return y; };
    const solveLT = (y) => { const x = new Array(n); for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let p = i + 1; p < n; p++) s -= L[p][i] * x[p]; x[i] = s / L[i][i]; } return x; };
    const alpha = solveLT(solveL(Y.map((v) => v - m)));
    return (x) => {
      const ks = X.map((a) => k(a, x));
      const mu = m + ks.reduce((s, v, i) => s + v * alpha[i], 0);
      const v = solveL(ks);
      const var_ = Math.max(1e-9, sf * sf - v.reduce((s, q) => s + q * q, 0));
      return { mu, sd: Math.sqrt(var_) };
    };
  }

  // o: { method: "model"|"rto"|"bo"|"safe", bias, noise, trials, spec, backoff, seed }
  function run(o) {
    const R = rng(o.seed || 11), spec = o.spec, trials = o.trials;
    const measure = (x) => ({ x, profit: profitTrue(x) + 6 * o.noise * R.n(), hard: hardTrue(x) + o.noise * R.n() });
    const runs = [];
    let gpP = null, gpH = null, epsEnd = 0;
    if (o.method === "model") {
      const x = modelOptimum(o.bias, 0, spec, o.backoff);
      for (let k = 0; k < trials; k++) runs.push(measure(x));
    } else if (o.method === "rto") {
      let x = X0, eps = 0;
      for (let k = 0; k < trials; k++) {
        const m = measure(x); runs.push(m);
        eps = eps + 0.8 * ((m.hard - hardModel(x, o.bias)) - eps);   // filtered constraint-value modifier
        x = modelOptimum(o.bias, eps, spec, o.backoff);
      }
      epsEnd = eps;
    } else {
      runs.push(measure(X0));
      for (let k = 1; k < trials; k++) {
        const X = runs.map((r) => r.x);
        gpP = gp(X, runs.map((r) => r.profit), 25, 300, Math.max(6 * o.noise, 3));
        gpH = gp(X, runs.map((r) => r.hard), 25, 40, Math.max(o.noise, 0.5));
        const feas = runs.filter((r) => r.hard >= spec);
        const best = feas.length ? Math.max(...feas.map((r) => r.profit)) : Math.min(...runs.map((r) => r.profit));
        let xBest = null, score = -Infinity;
        for (const x of grid) {
          const p = gpP(x), h = gpH(x);
          let s;
          if (o.method === "bo") {
            const zz = (p.mu - best) / p.sd, ei = (p.mu - best) * Phi(zz) + p.sd * phi(zz);
            s = ei * Phi((h.mu - spec) / h.sd);                                 // constrained expected improvement
          } else {
            if (h.mu - 2 * h.sd < spec + o.backoff) continue;                   // only where hardness is surely in spec
            s = p.mu + 2 * p.sd;                                                // optimistic profit inside the safe set
          }
          if (s > score) { score = s; xBest = x; }
        }
        if (xBest === null) xBest = runs[runs.length - 1].x;
        runs.push(measure(xBest));
      }
      const X = runs.map((r) => r.x);
      gpP = gp(X, runs.map((r) => r.profit), 25, 300, Math.max(6 * o.noise, 3));
      gpH = gp(X, runs.map((r) => r.hard), 25, 40, Math.max(o.noise, 0.5));
    }
    const xOpt = trueOptimum(spec), pOpt = profitTrue(xOpt);
    const offSpec = runs.filter((r) => hardTrue(r.x) < spec).length;
    // what you'd recommend at the end: the best run that measured in spec (BO), or the last setpoint (model, RTO)
    let rec;
    if (o.method === "bo" || o.method === "safe") { const f = runs.filter((r) => r.hard >= spec); rec = f.length ? f.reduce((a, b) => (b.profit > a.profit ? b : a)).x : X0; }
    else rec = runs[runs.length - 1].x;
    // an off-spec batch is downgraded: it earns 600 €/h less
    const value = (x) => profitTrue(x) - (hardTrue(x) < spec ? 600 : 0);
    const lost = runs.reduce((s, r) => s + (pOpt - value(r.x)), 0);
    return {
      runs, xOpt, pOpt, offSpec, rec, recProfit: profitTrue(rec), recHard: hardTrue(rec), recFeasible: hardTrue(rec) >= spec,
      gap: (pOpt - profitTrue(rec)) / pOpt, lost,
      curves: grid.map((x) => ({ x, p: profitTrue(x), h: hardTrue(x), hm: hardModel(x, o.bias), hmc: hardModel(x, o.bias) + epsEnd, gp: gpP ? gpP(x) : null, gh: gpH ? gpH(x) : null })),
    };
  }

  window.OptimSim = { run, XMIN, XMAX, X0, profitTrue, hardTrue, hardModel, trueOptimum, modelOptimum };
})();
