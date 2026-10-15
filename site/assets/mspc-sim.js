/**
 * Multivariate SPC simulation for the multivariate-spc lesson. ALL DATA IS MADE UP.
 * Part A: two correlated tags (CP probe and IR CO2, standardised) -> univariate "box" vs Hotelling T² ellipse.
 * Part B: six furnace tags driven by two hidden causes -> PCA monitoring with T², SPE (Q) and contributions.
 * Limits are the textbook ones: Phase II T² from the F distribution, Q from Jackson & Mudholkar (1979).
 * Mirrors mspc-exercise.py. Seeded.
 */
(function (root) {
  // ---------- random numbers ----------
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
  }

  // ---------- distributions (no libraries) ----------
  function lnGamma(x) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp); let ser = 1.000000000190015;
    for (const k of c) ser += k / ++y;
    return -tmp + Math.log(2.5066282746310005 * ser / x);
  }
  function betacf(a, b, x) {
    let qab = a + b, qap = a + 1, qam = a - 1, c = 1, d = 1 - (qab * x) / qap;
    if (Math.abs(d) < 1e-30) d = 1e-30; d = 1 / d; let h = d;
    for (let m = 1; m <= 300; m++) {
      const m2 = 2 * m; let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; h *= d * c;
      aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
      d = 1 + aa * d; if (Math.abs(d) < 1e-30) d = 1e-30; c = 1 + aa / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d;
      const del = d * c; h *= del; if (Math.abs(del - 1) < 3e-12) break;
    }
    return h;
  }
  function ibeta(x, a, b) {                       // regularised incomplete beta I_x(a, b)
    if (x <= 0) return 0; if (x >= 1) return 1;
    const bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? (bt * betacf(a, b, x)) / a : 1 - (bt * betacf(b, a, 1 - x)) / b;
  }
  const fCdf = (f, d1, d2) => ibeta((d1 * f) / (d1 * f + d2), d1 / 2, d2 / 2);
  function invert(cdf, p, lo, hi) { for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (cdf(m) < p) lo = m; else hi = m; } return (lo + hi) / 2; }
  const fQuantile = (p, d1, d2) => invert((f) => fCdf(f, d1, d2), p, 0, 1e4);
  const betaQuantile = (p, a, b) => invert((x) => ibeta(x, a, b), p, 0, 1);
  const normQuantile = (p) => invert((z) => 0.5 * (1 + erf(z / Math.SQRT2)), p, -10, 10);
  function erf(x) { // Abramowitz-Stegun 7.1.26 is too coarse for tails; use series/continued fraction via ibeta
    const s = Math.sign(x), t = x * x; return s * ibetaGammaP(0.5, t);
  }
  function ibetaGammaP(a, x) {                     // regularised lower incomplete gamma P(a, x)
    if (x <= 0) return 0;
    if (x < a + 1) { let ap = a, sum = 1 / a, del = sum; for (let n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-14) break; }
      return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a)); }
    let b = x + 1 - a, c = 1e30, d = 1 / b, h = d;
    for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-30) d = 1e-30; c = b + an / c; if (Math.abs(c) < 1e-30) c = 1e-30; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break; }
    return 1 - Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
  }

  /** Hotelling T² limits for individual observations, m Phase I points, p variables (Montgomery §11.3). */
  const t2LimitPhase2 = (p, m, alpha) => ((p * (m + 1) * (m - 1)) / (m * m - m * p)) * fQuantile(1 - alpha, p, m - p);
  const t2LimitPhase1 = (p, m, alpha) => (((m - 1) ** 2) / m) * betaQuantile(1 - alpha, p / 2, (m - p - 1) / 2);
  /** Jackson & Mudholkar (1979) limit for Q = SPE, from the discarded eigenvalues. */
  function qLimit(discarded, alpha) {
    const th = [1, 2, 3].map((i) => discarded.reduce((s, l) => s + l ** i, 0));
    const h0 = 1 - (2 * th[0] * th[2]) / (3 * th[1] ** 2), c = normQuantile(1 - alpha);
    return th[0] * Math.pow((c * Math.sqrt(2 * th[1] * h0 * h0)) / th[0] + 1 + (th[1] * h0 * (h0 - 1)) / (th[0] ** 2), 1 / h0);
  }

  // ---------- linear algebra ----------
  const meanCols = (X) => X[0].map((_, j) => X.reduce((s, r) => s + r[j], 0) / X.length);
  function cov(X, mu = meanCols(X)) {
    const p = mu.length, S = mu.map(() => new Array(p).fill(0));
    for (const r of X) for (let a = 0; a < p; a++) for (let b = a; b < p; b++) S[a][b] += (r[a] - mu[a]) * (r[b] - mu[b]);
    for (let a = 0; a < p; a++) for (let b = a; b < p; b++) S[b][a] = S[a][b] /= X.length - 1;
    return S;
  }
  function jacobiEigen(A) {
    const n = A.length, a = A.map((r) => r.slice()), v = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
    for (let sweep = 0; sweep < 80; sweep++) {
      let off = 0; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
      if (off < 1e-18) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-18) continue;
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
  const inv2 = (S) => { const d = S[0][0] * S[1][1] - S[0][1] * S[1][0]; return [[S[1][1] / d, -S[0][1] / d], [-S[1][0] / d, S[0][0] / d]]; };

  // ---------- Part A: two tags, box vs ellipse ----------
  const A_M = 50, A_N = 50, ALPHA = 0.01;
  /** fault: "none" | "along" | "break" | "single". size in sigma units. */
  function twoTags({ rho = 0.9, fault = "break", size = 1.5, seed = 4 }) {
    const g = rng(seed), pts = [];
    const L = [[1, 0], [rho, Math.sqrt(1 - rho * rho)]];
    for (let i = 0; i < A_M + A_N; i++) {
      const e1 = g(), e2 = g();
      let x = [L[0][0] * e1, L[1][0] * e1 + L[1][1] * e2];
      if (i >= A_M + 20) {
        if (fault === "along") x = [x[0] + 2 * size, x[1] + 2 * size];
        if (fault === "break") x = [x[0] + size, x[1] - size];
        if (fault === "single") x = [x[0] + size * 2, x[1]];
      }
      pts.push(x);
    }
    const p1 = pts.slice(0, A_M), mu = meanCols(p1), S = cov(p1, mu), Si = inv2(S);
    const sd = [Math.sqrt(S[0][0]), Math.sqrt(S[1][1])];
    const lim = t2LimitPhase2(2, A_M, ALPHA), boxZ = normQuantile(1 - ALPHA / 4); // Bonferroni-matched box, same overall false-alarm rate
    const t2 = pts.map((x) => { const d = [x[0] - mu[0], x[1] - mu[1]]; return d[0] * (Si[0][0] * d[0] + Si[0][1] * d[1]) + d[1] * (Si[1][0] * d[0] + Si[1][1] * d[1]); });
    const box = pts.map((x) => Math.abs(x[0] - mu[0]) / sd[0] > boxZ || Math.abs(x[1] - mu[1]) / sd[1] > boxZ);
    const ell = t2.map((v) => v > lim);
    const live = (arr, from, to) => arr.slice(from, to).filter(Boolean).length;
    const faultFrom = A_M + 20;
    return { pts, mu, S, sd, t2, lim, boxZ, box, ell, m: A_M, faultFrom,
      counts: { boxFault: live(box, faultFrom, pts.length), ellFault: live(ell, faultFrom, pts.length), nFault: pts.length - faultFrom,
        boxFalse: live(box, A_M, faultFrom), ellFalse: live(ell, A_M, faultFrom), nNormal: faultFrom - A_M } };
  }

  // ---------- Part B: six furnace tags, PCA monitoring ----------
  const TAGS = ["Temperature", "Heater power", "CP probe", "Gas flow", "CO₂ (IR)", "Dew point"];
  // loadings of the six tags on two hidden causes: heat demand, carbon demand
  const LOAD = [[0.9, 0.0], [0.85, 0.15], [0.1, 0.9], [0.2, 0.85], [0.0, -0.9], [0.0, -0.8]];
  const NOISE = 0.3, B_M = 200, B_N = 120, B_FAULT = 60;
  /** fault: "none" | "load" (big but normal-shaped move) | "bias" (CP probe reads low) | "break" (probe stops tracking CO₂) | "drift" (slow ramp on gas flow) */
  function furnace(g, n, fault, size, faultFrom) {
    const X = [];
    for (let i = 0; i < n; i++) {
      const on = i >= faultFrom, f1 = g(), f2 = g(), x = LOAD.map((l) => l[0] * f1 + l[1] * f2 + NOISE * g());
      if (on && fault === "load") { const k = 3 * size; LOAD.forEach((l, j) => (x[j] += l[1] * k)); }
      if (on && fault === "bias") x[2] -= 1.2 * size;
      if (on && fault === "break") x[2] = 0.9 * g() + NOISE * g();          // probe now follows nothing
      if (on && fault === "drift") x[3] += 1.5 * size * Math.min(1, (i - faultFrom + 1) / 40);
      X.push(x);
    }
    return X;
  }
  function pcaModel(X, k) {
    const mu = meanCols(X), S = cov(X, mu), sd = S.map((r, i) => Math.sqrt(r[i]));
    const Z = X.map((r) => r.map((v, j) => (v - mu[j]) / sd[j]));
    const { values, vectors } = jacobiEigen(cov(Z, new Array(mu.length).fill(0)));
    return { mu, sd, values, P: vectors.slice(0, k), lam: values.slice(0, k), k, m: X.length,
      t2Lim: t2LimitPhase2(k, X.length, ALPHA), qLim: qLimit(values.slice(k), ALPHA),
      explained: values.slice(0, k).reduce((s, v) => s + v, 0) / values.reduce((s, v) => s + v, 0) };
  }
  function score(model, x) {
    const z = x.map((v, j) => (v - model.mu[j]) / model.sd[j]);
    const t = model.P.map((pc) => pc.reduce((s, w, j) => s + w * z[j], 0));
    const zhat = z.map((_, j) => t.reduce((s, ta, a) => s + ta * model.P[a][j], 0));
    const e = z.map((v, j) => v - zhat[j]);
    const t2 = t.reduce((s, ta, a) => s + (ta * ta) / model.lam[a], 0);
    // contributions: SPE splits exactly into e_j²; T² contribution of tag j = z_j Σ_a t_a p_aj / λ_a (sums to T²)
    const cT2 = z.map((zj, j) => zj * t.reduce((s, ta, a) => s + (ta * model.P[a][j]) / model.lam[a], 0));
    return { t2, spe: e.reduce((s, v) => s + v * v, 0), cSpe: e.map((v) => v * v), cT2 };
  }
  function pcaMonitor({ k = 2, fault = "bias", size = 1, seed = 5 }) {
    const g = rng(seed), model = pcaModel(furnace(g, B_M, "none", 0, Infinity), k);
    const X = furnace(g, B_N, fault, size, B_FAULT), s = X.map((x) => score(model, x));
    const t2 = s.map((r) => r.t2), spe = s.map((r) => r.spe);
    const alarm = s.map((r) => r.t2 > model.t2Lim || r.spe > model.qLim);
    let first = -1; for (let i = B_FAULT; i < B_N; i++) if (alarm[i]) { first = i; break; }
    const cnt = (arr, lim, a, b) => arr.slice(a, b).filter((v) => v > lim).length;
    return { model, t2, spe, first, faultFrom: B_FAULT, n: B_N, contrib: first >= 0 ? s[first] : null,
      t2Rate: cnt(t2, model.t2Lim, B_FAULT, B_N) / (B_N - B_FAULT), speRate: cnt(spe, model.qLim, B_FAULT, B_N) / (B_N - B_FAULT),
      t2False: cnt(t2, model.t2Lim, 0, B_FAULT), speFalse: cnt(spe, model.qLim, 0, B_FAULT) };
  }

  const api = { twoTags, pcaMonitor, pcaModel, score, t2LimitPhase1, t2LimitPhase2, qLimit, fQuantile, betaQuantile, normQuantile, TAGS };
  if (typeof module !== "undefined") module.exports = api;
  else root.MspcSim = api;
})(this);
