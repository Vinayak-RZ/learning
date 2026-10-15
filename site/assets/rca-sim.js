/**
 * Toy carburising-furnace simulation for the evidence-grounded RCA agents lesson.
 * Same made-up physics as rca-evidence-tools.py: five tags, two operating regimes, three faults.
 * Builds normal baselines (per regime, or one pooled across both), then runs the deterministic
 * evidence tools an agent would call: signed mean / variance z-scores, correlation breaks,
 * Hotelling T² and SPE from a 2-component PCA, and a rule-based stand-in for the LLM ranker.
 * ALL DATA IS SYNTHETIC. Seeded, so every visitor sees the same windows.
 */
(function (root) {
  const VARS = ["temp", "cp_probe", "gas_flow", "co2_ir", "heater"];
  const LABELS = { temp: "Temperature", cp_probe: "CP (probe)", gas_flow: "Gas flow", co2_ir: "CO₂ (IR)", heater: "Heater power" };
  const REGIMES = { boost: [930, 1.10], diffuse: [880, 0.80] };
  const FAULTS = ["normal", "probe_drift", "air_leak", "heater_element"];
  const T = 60, N_TRAIN = 150, K = 2, P = VARS.length;

  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { n: () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u()), u };
  }

  function simulateWindow(g, regime, fault = "normal", severity = 0.3) {
    const [tsp, csp] = REGIMES[regime];
    const hot = (tsp - 880) / 50, noise = 1 + 1.5 * hot;
    let drive = 0;
    const rows = [];
    for (let i = 0; i < T; i++) {
      drive += g.n() * 0.05;
      let temp = tsp + 1.5 * noise * g.n();
      let heater = 60 + 0.4 * (tsp - 880) + 2 * g.n();
      let cp = csp + 0.015 * drive + 0.01 * noise * g.n();
      let gas = 2 + 3 * (csp - 0.8) + 0.05 * noise * g.n();
      let bias = 0;
      const f = i / T;
      if (fault === "probe_drift") { bias = -0.08 * severity * f; cp -= bias; gas += 1.2 * severity * f; }
      else if (fault === "air_leak") { const b = 0.06 * severity * Math.abs(g.n()); cp += -b + 0.04 * severity; gas += 0.6 * severity + 3 * b; }
      else if (fault === "heater_element") { heater += 8 * severity + 2.5 * severity * g.n(); temp += 4 * severity * g.n(); }
      const probe = cp + bias + 0.005 * g.n();
      const co2 = 0.6 - 0.45 * (cp - 0.8) + 0.004 * g.n();
      rows.push([temp, probe, gas, co2, heater]);
    }
    return rows;
  }

  // ---------- small linear-algebra helpers ----------
  const colMean = (X) => VARS.map((_, j) => X.reduce((s, r) => s + r[j], 0) / X.length);
  const colVar = (X, m = colMean(X)) => VARS.map((_, j) => X.reduce((s, r) => s + (r[j] - m[j]) ** 2, 0) / (X.length - 1));
  function corr(X) {
    const m = colMean(X), sd = colVar(X, m).map(Math.sqrt);
    const R = VARS.map(() => new Array(P).fill(0));
    for (let a = 0; a < P; a++) for (let b = a; b < P; b++) {
      let s = 0; for (const r of X) s += (r[a] - m[a]) * (r[b] - m[b]);
      R[a][b] = R[b][a] = s / (X.length - 1) / (sd[a] * sd[b] || 1e-12);
    }
    return R;
  }
  function jacobiEigen(A) {               // symmetric 5x5: eigenvalues + vectors (columns)
    const n = A.length, a = A.map((r) => r.slice()), v = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
      if (off < 1e-14) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const kp = a[k][p], kq = a[k][q]; a[k][p] = c * kp - s * kq; a[k][q] = s * kp + c * kq; }
        for (let k = 0; k < n; k++) { const pk = a[p][k], qk = a[q][k]; a[p][k] = c * pk - s * qk; a[q][k] = s * pk + c * qk; }
        for (let k = 0; k < n; k++) { const kp = v[k][p], kq = v[k][q]; v[k][p] = c * kp - s * kq; v[k][q] = s * kp + c * kq; }
      }
    }
    const idx = [...Array(n).keys()].sort((i, j) => a[j][j] - a[i][i]);
    return { values: idx.map((i) => a[i][i]), vectors: idx.map((i) => v.map((r) => r[i])) };
  }
  const quantile = (arr, q) => { const s = arr.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

  // T² and SPE for one window, averaged over its samples
  function mspc(X, b) {
    let t2 = 0, spe = 0;
    for (const r of X) {
      const z = r.map((x, j) => (x - b.mu[j]) / b.sigma[j]);
      const scores = b.pcs.map((pc) => pc.reduce((s, w, j) => s + w * z[j], 0));
      scores.forEach((s, k) => (t2 += (s * s) / b.lambdas[k]));
      const recon = z.map((_, j) => scores.reduce((s, sc, k) => s + sc * b.pcs[k][j], 0));
      spe += z.reduce((s, x, j) => s + (x - recon[j]) ** 2, 0);
    }
    return { t2: t2 / X.length, spe: spe / X.length };
  }

  function baselineFrom(windows, setpoints) {
    const all = windows.flat();
    const mu = colMean(all), sigma = colVar(all, mu).map(Math.sqrt);
    const wMean = windows.map((w) => colMean(w)), wVar = windows.map((w) => colVar(w));
    const R = corr(all);
    const dev = windows.map((w) => { const r = corr(w); return r.map((row, i) => row.map((x, j) => Math.abs(x - R[i][j]))); });
    const dR99 = R.map((row, i) => row.map((_, j) => quantile(dev.map((d) => d[i][j]), 0.99) + 1e-9));
    const Z = all.map((r) => r.map((x, j) => (x - mu[j]) / sigma[j]));
    const { values, vectors } = jacobiEigen(corr(Z));
    const b = { setpoints, mu, sigma, R, dR99, pcs: vectors.slice(0, K), lambdas: values.slice(0, K),
      var_mu: colMean(wVar), var_sd: colVar(wVar).map(Math.sqrt) };
    const stats = windows.map((w) => mspc(w, b));
    b.t2Lim = quantile(stats.map((s) => s.t2), 0.99);
    b.speLim = quantile(stats.map((s) => s.spe), 0.99);
    return b;
  }

  let cache = null;
  function baselines() {
    if (cache) return cache;
    const g = rng(11), wins = {};
    for (const r in REGIMES) wins[r] = Array.from({ length: N_TRAIN }, () => simulateWindow(g, r));
    cache = {
      boost: baselineFrom(wins.boost, REGIMES.boost),
      diffuse: baselineFrom(wins.diffuse, REGIMES.diffuse),
      pooled: baselineFrom(wins.boost.concat(wins.diffuse), null),
    };
    return cache;
  }

  // ---------- the evidence tools ----------
  function shiftScores(X, b) {
    const m = colMean(X), v = colVar(X, m);
    return { mean: m.map((x, j) => (x - b.mu[j]) / b.sigma[j]), variance: v.map((x, j) => (x - b.var_mu[j]) / b.var_sd[j]) };
  }
  function correlationBreaks(X, b) {
    const R = corr(X), out = [];
    for (let i = 0; i < P; i++) for (let j = i + 1; j < P; j++)
      out.push({ a: VARS[i], b: VARS[j], ratio: Math.abs(R[i][j] - b.R[i][j]) / b.dR99[i][j], normal: b.R[i][j], now: R[i][j] });
    return out.sort((p, q) => q.ratio - p.ratio);
  }
  const ev = (x, thr = 2) => Math.min(2, Math.max(0, (x - 1) / thr));
  function hypothesisTable(shift, breaks) {
    const z = {}, v = {};
    VARS.forEach((k, j) => { z[k] = shift.mean[j]; v[k] = shift.variance[j]; });
    const pi = breaks.find((x) => x.a === "cp_probe" && x.b === "co2_ir");
    const split = ev(pi ? pi.ratio : 0, 1);
    const rows = [
      { h: "probe_drift", score: ev(z.gas_flow) + ev(-z.co2_ir) + split,
        why: `gas ${fmt(z.gas_flow)}σ, CO₂ ${fmt(z.co2_ir)}σ, probe↔IR break ${pi.ratio.toFixed(1)}×` },
      { h: "air_leak", score: ev(z.gas_flow) + ev(v.cp_probe) - split,
        why: `gas ${fmt(z.gas_flow)}σ, CP variance ${fmt(v.cp_probe)}, probe↔IR ${split > 0 ? "broken (against)" : "still agree"}` },
      { h: "heater_element", score: ev(z.heater) + ev(v.temp), why: `heater ${fmt(z.heater)}σ, temp variance ${fmt(v.temp)}` },
    ];
    const worst = Math.max(...shift.mean.map(Math.abs), ...shift.variance.map(Math.abs));
    rows.push({ h: "normal", score: 1.5 - ev(worst), why: `largest shift anywhere ${worst.toFixed(1)}` });
    return rows.sort((p, q) => q.score - p.score);
  }
  const fmt = (x) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(1);

  function matchRegime(setpoints) {
    const B = baselines(), scale = [Math.abs(REGIMES.boost[0] - REGIMES.diffuse[0]) / 2, Math.abs(REGIMES.boost[1] - REGIMES.diffuse[1]) / 2];
    const d = (r) => Math.hypot((B[r].setpoints[0] - setpoints[0]) / scale[0], (B[r].setpoints[1] - setpoints[1]) / scale[1]);
    return d("boost") <= d("diffuse") ? "boost" : "diffuse";
  }

  /** One diagnosis. useRegime=false judges the window against the pooled baseline. */
  function diagnose({ regime = "boost", fault = "normal", severity = 0.3, useRegime = true, seed = 1 }) {
    const X = simulateWindow(rng(seed * 7919 + 13), regime, fault, severity);
    const matched = matchRegime(REGIMES[regime]);
    const b = baselines()[useRegime ? matched : "pooled"];
    const shift = shiftScores(X, b), breaks = correlationBreaks(X, b), m = mspc(X, b);
    const table = hypothesisTable(shift, breaks);
    return { X, matched, shift, breaks, t2: m.t2, spe: m.spe, t2Lim: b.t2Lim, speLim: b.speLim, table, top: table[0].h };
  }

  /** Top-1 hit rate over n random windows (all four conditions, both regimes). */
  function accuracy({ severity = 0.3, useRegime = true, n = 200, seed = 1000 }) {
    let hits = 0, alarms = 0, normals = 0;
    for (let i = 0; i < n; i++) {
      const fault = FAULTS[i % 4], regime = i % 8 < 4 ? "boost" : "diffuse";
      const d = diagnose({ regime, fault, severity, useRegime, seed: seed + i });
      hits += d.top === fault;
      if (fault === "normal") { normals++; alarms += d.t2 > d.t2Lim || d.spe > d.speLim; }
    }
    return { top1: hits / n, falseAlarm: alarms / normals };
  }

  const api = { VARS, LABELS, REGIMES, FAULTS, diagnose, accuracy, baselines };
  if (typeof module !== "undefined") module.exports = api;
  else root.RcaSim = api;
})(this);
