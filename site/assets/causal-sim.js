/**
 * Causal-inference simulation for the "causal inference for plants" lesson.
 * Made-up cooling section: product exit temperature Y (°C) after a water-cooled zone.
 * Operators open the cooling valve X (%) more on hot days, at high load and when the supply water is warm,
 * and each of those also heats the product. True effect of the valve: TRUE_BETA °C per % (via heat removed).
 * Methods: naive slope, regression adjustment (Frisch–Waugh residual slope), double ML with cross-fitting,
 * randomised step test, before/after and difference-in-differences on two lines.
 * Seeded, so every visitor sees the same run. Mirrors causal-exercise.py.
 */
(function (root) {
  const TRUE_BETA = -0.30, TRUE_TAU = -2.0;
  const CONTROLS = ["ambient", "load", "water", "heat"];

  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { u, n: () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u()) };
  }

  /** One row per day. c = how strongly operators react to conditions; nonlinear adds a curved ambient effect. */
  function generate({ days = 180, c = 1, noise = 1, nonlinear = false, step = false, seed = 7 }) {
    const g = rng(seed), rows = [];
    for (let t = 0; t < days; t++) {
      const ambient = 25 + 7 * Math.sin((2 * Math.PI * t) / Math.max(days, 120)) + 2 * g.n();
      const load = 10 + 1.5 * g.n();
      const water = 22 + 0.3 * (ambient - 25) + 1.5 * g.n();
      const da = ambient - 25;
      let valve = 40 + c * (0.8 * da + 2 * (load - 10) + 2 * (water - 22)) + 4 * g.n();
      if (nonlinear) valve += c * 0.12 * da * da;
      const offset = step ? (g.u() < 0.5 ? -5 : 5) : 0;     // randomised ±5 % step on top of the operator's choice
      valve = Math.min(100, Math.max(0, valve + offset));
      const heat = 5 * valve + 10 * g.n();                   // heat removed, kW: the path the valve acts through
      let exitT = 60 + 1.0 * da + 1.5 * (load - 10) + 1.2 * (water - 22) + (TRUE_BETA / 5) * heat + noise * g.n();
      if (nonlinear) exitT += 0.15 * da * da;
      rows.push({ t, ambient, load, water, valve, heat, exitT, offset });
    }
    return rows;
  }

  // ---- small linear algebra ----
  function solve(A, b) {                       // Gaussian elimination with partial pivoting
    const n = b.length, M = A.map((r, i) => r.concat([b[i]]));
    for (let i = 0; i < n; i++) {
      let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
      [M[i], M[p]] = [M[p], M[i]];
      const d = M[i][i] || 1e-12;
      for (let k = i + 1; k < n; k++) { const f = M[k][i] / d; for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / (M[i][i] || 1e-12); }
    return x;
  }
  function ols(F, y, ridge = 1e-8) {           // F: rows of features (intercept added here)
    const X = F.map((r) => [1].concat(r)), k = X[0].length;
    const A = Array.from({ length: k }, () => new Array(k).fill(0)), b = new Array(k).fill(0);
    X.forEach((r, i) => { for (let a = 0; a < k; a++) { b[a] += r[a] * y[i]; for (let c = 0; c < k; c++) A[a][c] += r[a] * r[c]; } });
    for (let a = 1; a < k; a++) A[a][a] += ridge;
    const w = solve(A, b);
    return { w, predict: (f) => [1].concat(f).reduce((s, v, j) => s + v * w[j], 0) };
  }
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

  function slope(rx, ry, dof) {                // y-residual on x-residual, with its standard error
    let sxx = 0, sxy = 0; rx.forEach((v, i) => { sxx += v * v; sxy += v * ry[i]; });
    const b = sxy / sxx; let sse = 0; rx.forEach((v, i) => { sse += (ry[i] - b * v) ** 2; });
    return { b, se: Math.sqrt(sse / Math.max(1, rx.length - dof) / sxx) };
  }

  /** Regression adjustment: residualise X and Y on the chosen controls (linear), slope of residuals. */
  function adjust(rows, controls) {
    const F = rows.map((r) => controls.map((c) => r[c]));
    const x = rows.map((r) => r.valve), y = rows.map((r) => r.exitT);
    if (!controls.length) { const mx = mean(x), my = mean(y); const rx = x.map((v) => v - mx), ry = y.map((v) => v - my); return { ...slope(rx, ry, 2), rx, ry }; }
    const fx = ols(F, x), fy = ols(F, y);
    const rx = x.map((v, i) => v - fx.predict(F[i])), ry = y.map((v, i) => v - fy.predict(F[i]));
    return { ...slope(rx, ry, controls.length + 2), rx, ry };
  }

  /** Double ML: flexible nuisance models (cubic + interactions), K-fold cross-fitting, then residual slope. */
  function features(r, controls, sc) {
    const z = controls.map((c) => (r[c] - sc[c].m) / sc[c].s), f = [];
    z.forEach((v) => f.push(v, v * v, v * v * v));
    for (let i = 0; i < z.length; i++) for (let j = i + 1; j < z.length; j++) f.push(z[i] * z[j]);
    return f;
  }
  function dml(rows, controls, folds = 5) {
    const sc = {}; controls.forEach((c) => { const v = rows.map((r) => r[c]), m = mean(v); sc[c] = { m, s: Math.sqrt(mean(v.map((q) => (q - m) ** 2))) || 1 }; });
    const rx = new Array(rows.length), ry = new Array(rows.length);
    for (let k = 0; k < folds; k++) {
      const tr = rows.filter((_, i) => i % folds !== k), te = rows.map((r, i) => [r, i]).filter(([, i]) => i % folds === k);
      const F = tr.map((r) => features(r, controls, sc));
      const fx = ols(F, tr.map((r) => r.valve), 1e-3), fy = ols(F, tr.map((r) => r.exitT), 1e-3);
      te.forEach(([r, i]) => { const f = features(r, controls, sc); rx[i] = r.valve - fx.predict(f); ry[i] = r.exitT - fy.predict(f); });
    }
    return { ...slope(rx, ry, 2), rx, ry };
  }

  /** Step test: compare days with +5 % and −5 % offsets. No controls needed: the coin decided, not the weather. */
  function stepTest(rows) {
    const up = rows.filter((r) => r.offset > 0), dn = rows.filter((r) => r.offset < 0);
    const v = (a) => { const m = mean(a); return a.reduce((s, q) => s + (q - m) ** 2, 0) / (a.length - 1); };
    const dy = mean(up.map((r) => r.exitT)) - mean(dn.map((r) => r.exitT));
    const dx = mean(up.map((r) => r.valve)) - mean(dn.map((r) => r.valve));
    const se = Math.sqrt(v(up.map((r) => r.exitT)) / up.length + v(dn.map((r) => r.exitT)) / dn.length) / Math.abs(dx);
    const x = rows.map((r) => r.offset), y = rows.map((r) => r.exitT), my = mean(y);
    return { b: dy / dx, se, dy, dx, rx: x, ry: y.map((q) => q - my) };
  }

  /** Two lines, one gets a change at the midpoint. Ambient warms through the window. */
  function generateDid({ days = 180, c = 1, noise = 1, parallel = true, seed = 7 }) {
    const g = rng(seed + 101), rows = [], t0 = Math.floor(days / 2);
    for (let t = 0; t < days; t++) {
      const ambient = 20 + 10 * c * (t / days) + 2 * g.n();
      const after = t >= t0;
      const line1 = 60 + 1.0 * (ambient - 25) + (after ? TRUE_TAU : 0) + noise * g.n();
      const line2 = 58 + (parallel ? 1.0 : 0.4) * (ambient - 25) + noise * g.n();
      rows.push({ t, ambient, after, line1, line2 });
    }
    return { rows, t0 };
  }
  function did({ rows }) {
    const m = (f, k) => mean(rows.filter((r) => r.after === f).map((r) => r[k]));
    const b1 = m(false, "line1"), a1 = m(true, "line1"), b2 = m(false, "line2"), a2 = m(true, "line2");
    const v = (a) => { const q = mean(a); return a.reduce((s, z) => s + (z - q) ** 2, 0) / (a.length - 1); };
    const gap = (f) => rows.filter((r) => r.after === f).map((r) => r.line1 - r.line2);   // daily gap, same weather
    const one = (f) => rows.filter((r) => r.after === f).map((r) => r.line1);
    const se = Math.sqrt(v(gap(false)) / gap(false).length + v(gap(true)) / gap(true).length);
    const seBA = Math.sqrt(v(one(false)) / one(false).length + v(one(true)) / one(true).length);
    return { beforeAfter: a1 - b1, did: (a1 - b1) - (a2 - b2), b1, a1, b2, a2, se, seBA };
  }

  /** Everything the page needs for one state. */
  function simulate(s) {
    if (s.method === "did" || s.method === "before") {
      const d = generateDid(s), r = did(d);
      const est = s.method === "did" ? r.did : r.beforeAfter, se = s.method === "did" ? r.se : r.seBA;
      return { kind: "did", data: d, res: r, est, se, truth: TRUE_TAU };
    }
    const rows = generate({ ...s, step: s.method === "step" });
    let fit;
    if (s.method === "naive") fit = adjust(rows, []);
    else if (s.method === "adjust") fit = adjust(rows, s.controls);
    else if (s.method === "dml") fit = dml(rows, s.controls);
    else fit = stepTest(rows);
    const naive = adjust(rows, []).b;
    return { kind: "scatter", rows, fit, est: fit.b, se: fit.se, truth: TRUE_BETA, naive };
  }

  const api = { simulate, generate, generateDid, adjust, dml, stepTest, did, ols, TRUE_BETA, TRUE_TAU, CONTROLS };
  if (typeof module !== "undefined") module.exports = api;
  else root.CausalSim = api;
})(this);
