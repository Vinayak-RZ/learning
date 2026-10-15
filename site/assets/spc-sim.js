/**
 * Univariate SPC simulation for the statistical-process-control lesson.
 * Made-up furnace data: temperature at a 930 °C setpoint, sampled in subgroups of n (or n = 1).
 * Phase I (first 25 points) estimates the centre line and sigma; Phase II monitors 50 more points,
 * with an optional injected change. Charts: Shewhart (with Western Electric / Nelson run rules),
 * EWMA and tabular CUSUM. Also capability indices against spec limits, and Monte Carlo ARL.
 * Seeded, so every visitor sees the same run. Mirrors spc-exercise.py.
 */
(function (root) {
  const PHASE1 = 25, PHASE2 = 50, SHIFT_AT = 10;           // shift starts at Phase II point 10
  const TARGET = 930, SIGMA = 1.5, LSL = 924, USL = 936;    // °C; spec 930 ± 6
  const D2 = { 2: 1.128, 3: 1.693, 4: 2.059, 5: 2.326 };    // unbiasing constants for R / MR

  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
  }

  /** Raw individual readings, grouped. kind: "mean" | "spread" | "trend" | "none". phi = AR(1) autocorrelation. */
  function generate({ n = 5, kind = "mean", delta = 1, phi = 0, offset = 0.5, seed = 3 }) {
    const g = rng(seed), groups = [];
    let e = 0;
    const innov = Math.sqrt(1 - phi * phi);                 // keeps the overall sigma at SIGMA
    for (let i = 0; i < PHASE1 + PHASE2; i++) {
      const k = i - PHASE1 - SHIFT_AT, on = k >= 0;
      let mu = TARGET + offset * SIGMA, sd = SIGMA;
      if (on && kind === "mean") mu += delta * SIGMA;
      if (on && kind === "trend") mu += delta * SIGMA * Math.min(1, (k + 1) / 20);
      if (on && kind === "spread") sd *= 1 + delta;
      const grp = [];
      for (let j = 0; j < n; j++) { e = phi * e + innov * g(); grp.push(mu + sd * e); }
      groups.push(grp);
    }
    return groups;
  }

  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const sdev = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)); };

  /** Phase I estimates. n = 1 uses the average moving range; n > 1 the average range. */
  function phaseOne(groups, n) {
    const p1 = groups.slice(0, PHASE1), xbar = p1.map(mean), centre = mean(xbar);
    let sigma;
    if (n === 1) { const x = p1.map((g) => g[0]); const mr = x.slice(1).map((v, i) => Math.abs(v - x[i])); sigma = mean(mr) / D2[2]; }
    else sigma = mean(p1.map((g) => Math.max(...g) - Math.min(...g))) / D2[n];
    const all = p1.flat();
    return { centre, sigma, sigmaPoint: sigma / Math.sqrt(n), overallSd: sdev(all) };
  }

  /** Western Electric rules 1-4 plus Nelson's trend rule (6 in a row rising or falling). Returns {i: [rule numbers]} */
  function runRules(z, useRules) {
    const hits = z.map(() => []);
    z.forEach((v, i) => {
      if (Math.abs(v) > 3) hits[i].push(1);
      if (!useRules) return;
      const last = (k) => z.slice(Math.max(0, i - k + 1), i + 1);
      for (const s of [1, -1]) {
        const l3 = last(3), l5 = last(5), l8 = last(8);
        if (l3.length === 3 && l3.filter((x) => s * x > 2).length >= 2 && s * v > 2) hits[i].push(2);
        if (l5.length === 5 && l5.filter((x) => s * x > 1).length >= 4 && s * v > 1) hits[i].push(3);
        if (l8.length === 8 && l8.every((x) => s * x > 0)) hits[i].push(4);
      }
      const l7 = last(7);
      if (l7.length === 7 && (l7.every((x, k) => !k || x > l7[k - 1]) || l7.every((x, k) => !k || x < l7[k - 1]))) hits[i].push(5);
    });
    return hits.map((h) => [...new Set(h)]);
  }

  function ewma(x, mu, s, lambda = 0.2, L = 3) {
    let z = mu; const out = [], ucl = [], lcl = [];
    x.forEach((v, i) => {
      z = lambda * v + (1 - lambda) * z; out.push(z);
      const w = L * s * Math.sqrt((lambda / (2 - lambda)) * (1 - (1 - lambda) ** (2 * (i + 1))));
      ucl.push(mu + w); lcl.push(mu - w);
    });
    return { z: out, ucl, lcl, signal: out.map((v, i) => v > ucl[i] || v < lcl[i]) };
  }
  function cusum(x, mu, s, k = 0.5, h = 5) {
    let cp = 0, cm = 0; const hi = [], lo = [];
    x.forEach((v) => { cp = Math.max(0, v - (mu + k * s) + cp); cm = Math.max(0, (mu - k * s) - v + cm); hi.push(cp); lo.push(cm); });
    return { hi, lo, H: h * s, signal: hi.map((v, i) => v > h * s || lo[i] > h * s) };
  }

  function capability(est, overallSd) {
    const { centre, sigma } = est;
    return {
      Cp: (USL - LSL) / (6 * sigma), Cpk: Math.min(USL - centre, centre - LSL) / (3 * sigma),
      Pp: (USL - LSL) / (6 * overallSd), Ppk: Math.min(USL - centre, centre - LSL) / (3 * overallSd),
    };
  }

  function simulate(opts) {
    const n = opts.n || 5, useRules = opts.rules !== false;
    const groups = generate(opts), est = phaseOne(groups, n);
    const x = groups.map(mean), s = est.sigmaPoint;
    const z = x.map((v) => (v - est.centre) / s);
    const rules = runRules(z, useRules);
    const ew = ewma(x, est.centre, s, opts.lambda || 0.2), cu = cusum(x, est.centre, s);
    const shiftIdx = PHASE1 + SHIFT_AT;
    const first = (flags) => { for (let i = PHASE1; i < flags.length; i++) if (flags[i]) return i; return -1; };
    const shew = rules.map((h) => h.length > 0);
    const firstAfter = (flags) => { for (let i = shiftIdx; i < flags.length; i++) if (flags[i]) return i; return -1; };
    const falseAlarms = (flags) => flags.slice(PHASE1, shiftIdx).filter(Boolean).length;
    const mrs = x.slice(1).map((v, i) => Math.abs(v - x[i]));
    return {
      x, z, rules, ewma: ew, cusum: cu, est, cap: capability(est, est.overallSd), n,
      phase1: PHASE1, shiftIdx, total: x.length, lsl: LSL, usl: USL, target: TARGET, mrs,
      detect: {
        shewhart: { first: firstAfter(shew), any: first(shew), falseAlarms: falseAlarms(shew) },
        ewma: { first: firstAfter(ew.signal), any: first(ew.signal), falseAlarms: falseAlarms(ew.signal) },
        cusum: { first: firstAfter(cu.signal), any: first(cu.signal), falseAlarms: falseAlarms(cu.signal) },
      },
    };
  }

  /** Average run length with KNOWN parameters (mu 0, sigma 1 per plotted point), mean shift delta from the start. */
  function arl({ delta = 1, runs = 400, cap = 3000, seed = 99, rules = false, lambda = 0.2 }) {
    const g = rng(seed), res = { shewhart: 0, ewma: 0, cusum: 0 };
    for (let r = 0; r < runs; r++) {
      let zE = 0, cp = 0, cm = 0, done = { shewhart: 0, ewma: 0, cusum: 0 }, hist = [];
      for (let i = 1; i <= cap && (!done.shewhart || !done.ewma || !done.cusum); i++) {
        const v = delta + g();
        if (!done.shewhart) {
          hist.push(v); if (hist.length > 8) hist.shift();
          let hit = Math.abs(v) > 3;
          if (rules && !hit) hit = runRules(hist, true).pop().length > 0;
          if (hit) done.shewhart = i;
        }
        zE = lambda * v + (1 - lambda) * zE;
        if (!done.ewma && Math.abs(zE) > 3 * Math.sqrt((lambda / (2 - lambda)) * (1 - (1 - lambda) ** (2 * i)))) done.ewma = i;
        cp = Math.max(0, v - 0.5 + cp); cm = Math.max(0, -0.5 - v + cm);
        if (!done.cusum && (cp > 5 || cm > 5)) done.cusum = i;
      }
      for (const k in res) res[k] += (done[k] || cap) / runs;
    }
    return res;
  }

  const api = { simulate, arl, generate, phaseOne, runRules, ewma, cusum, PHASE1, PHASE2, SHIFT_AT, LSL, USL, TARGET, SIGMA };
  if (typeof module !== "undefined") module.exports = api;
  else root.SpcSim = api;
})(this);
