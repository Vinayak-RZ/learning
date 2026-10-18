/**
 * Coil soft-sensor simulation for the hidden-temperature soft-sensors lesson.
 * Made-up but physically shaped data: the wall of a steel coil in a bell furnace, heated from both
 * faces, so the cold spot is the middle of the wall. "Truth" is a 1-D finite-difference conduction
 * model whose effective conductivity rises with temperature (radiation across the gaps between
 * wraps). Every estimator only sees the noisy surface thermocouple. Training data = 3 annealing
 * cycles; the test cycle can differ in ramp rate, hold temperature and coil thickness.
 * Estimators: the surface reading itself, physics (constant assumed k; "calibrated" = k fitted on the
 * training cycles), k-NN on the current surface reading, k-NN with 2 h and 5 h history, and a hybrid
 * (physics with the same k + a 4-coefficient linear residual fitted on the training cycles).
 * Seeded; mirrors coil-softsensor-exercise.py.
 */
(function (root) {
  const RHO_C = 7850 * 600;             // J/(m^3 K), steel
  const DT_OUT = 0.25;                  // h between logged samples
  const M = 12;                         // grid segments across the half-wall
  const T0 = 30, T_END = 200, COOL = 40, HOLD_H = 12, BAND = 20, SOAK_TOL = 0.5;
  const K_TRUE = 23.5;                  // W/(m K) at 700 C-ish reference
  const L_BASE = 0.30;                  // m, half-wall thickness
  const NOISE = 2;                      // C, surface thermocouple noise
  const TRAIN = [ { ramp: 45, hold: 670 }, { ramp: 60, hold: 690 }, { ramp: 75, hold: 710 } ];
  const LAGS = [0, 8, 20];              // samples: now, 2 h ago, 5 h ago
  const KNN_K = 5;

  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
  }

  /** Furnace programme = surface temperature: ramp, 12 h hold, cool at 40 C/h to 200 C. */
  function programme(ramp, hold) {
    const tUp = (hold - T0) / ramp, tHoldEnd = tUp + HOLD_H, tEnd = tHoldEnd + (hold - T_END) / COOL;
    const n = Math.floor(tEnd / DT_OUT) + 1, t = [], ts = [];
    for (let i = 0; i < n; i++) {
      const h = i * DT_OUT; t.push(h);
      ts.push(h < tUp ? T0 + ramp * h : h < tHoldEnd ? hold : hold - COOL * (h - tHoldEnd));
    }
    return { t, ts, tUp };
  }

  /** k(T): constant, or rising with temperature (the "truth"). */
  const kTrue = (T) => K_TRUE * (0.6 + 0.6 * T / 700);

  /**
   * Explicit FDM across the half-wall (node 0 = centre, symmetry; node M = surface, Dirichlet).
   * Returns the centre temperature at every logged sample. kFun(T) gives conductivity.
   */
  function conduct(ts, L, kFun, kMax) {
    const dx = L / M, out = [ts[0]];
    const alphaMax = kMax / RHO_C * 3600;                       // m^2/h
    const nSub = Math.max(1, Math.ceil(DT_OUT / (0.4 * dx * dx / alphaMax)));
    const dt = DT_OUT / nSub, c = dt * 3600 / (RHO_C * dx * dx);
    let T = new Float64Array(M + 1).fill(ts[0]), N = new Float64Array(M + 1);
    for (let s = 1; s < ts.length; s++) {
      for (let j = 0; j < nSub; j++) {
        const sb = ts[s - 1] + (ts[s] - ts[s - 1]) * (j + 1) / nSub;
        T[M] = sb;
        // centre: symmetry => ghost node T[-1] = T[1]
        const k0 = kFun(0.5 * (T[0] + T[1]));
        N[0] = T[0] + c * 2 * k0 * (T[1] - T[0]);
        for (let i = 1; i < M; i++) {
          const kp = kFun(0.5 * (T[i] + T[i + 1])), km = kFun(0.5 * (T[i] + T[i - 1]));
          N[i] = T[i] + c * (kp * (T[i + 1] - T[i]) - km * (T[i] - T[i - 1]));
        }
        N[M] = sb; const tmp = T; T = N; N = tmp;
      }
      out.push(T[0]);
    }
    return out;
  }

  function cycle({ ramp, hold, thick = 1, seed }) {
    const p = programme(ramp, hold), L = L_BASE * thick, g = rng(seed);
    const truth = conduct(p.ts, L, kTrue, K_TRUE * 1.25);
    const meas = p.ts.map((v) => v + NOISE * g());
    return { ...p, L, truth, meas, ramp, hold, thick };
  }

  const physics = (c, k) => conduct(c.meas, c.L, () => k, k);

  // ---------- data-driven pieces ----------
  function lagFeatures(meas, lags) {
    return meas.map((_, i) => lags.map((l) => meas[Math.max(0, i - l)]));
  }
  function standardiser(rows) {
    const d = rows[0].length, mu = new Array(d).fill(0), sd = new Array(d).fill(0);
    rows.forEach((r) => r.forEach((v, j) => (mu[j] += v / rows.length)));
    rows.forEach((r) => r.forEach((v, j) => (sd[j] += (v - mu[j]) ** 2 / rows.length)));
    return (r) => r.map((v, j) => (v - mu[j]) / (Math.sqrt(sd[j]) || 1));
  }
  /** k-NN regression, Euclidean on standardised features, inverse-distance weights (as in the paper). */
  function knn(trainX, trainY, testX, k = KNN_K) {
    const z = standardiser(trainX), A = trainX.map(z), out = [];
    const d = new Float64Array(A.length);
    for (const row of testX) {
      const q = z(row);
      for (let i = 0; i < A.length; i++) { let s = 0; for (let j = 0; j < q.length; j++) s += (A[i][j] - q[j]) ** 2; d[i] = Math.sqrt(s); }
      const idx = []; // partial selection of k smallest
      for (let i = 0; i < A.length; i++) {
        if (idx.length < k) { idx.push(i); idx.sort((a, b) => d[a] - d[b]); }
        else if (d[i] < d[idx[k - 1]]) { idx[k - 1] = i; idx.sort((a, b) => d[a] - d[b]); }
      }
      if (d[idx[0]] < 1e-9) { out.push(trainY[idx[0]]); continue; }
      let ws = 0, s = 0; idx.forEach((i) => { const w = 1 / d[i]; ws += w; s += w * trainY[i]; });
      out.push(s / ws);
    }
    return out;
  }
  /** Ordinary least squares via normal equations (small d). */
  function ols(X, y) {
    const d = X[0].length, A = Array.from({ length: d }, () => new Float64Array(d + 1));
    X.forEach((r, n) => { for (let i = 0; i < d; i++) { for (let j = 0; j < d; j++) A[i][j] += r[i] * r[j]; A[i][d] += r[i] * y[n]; } });
    for (let i = 0; i < d; i++) {               // Gauss-Jordan with partial pivoting
      let p = i; for (let r = i + 1; r < d; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]];
      for (let r = 0; r < d; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= d; c++) A[r][c] -= f * A[i][c]; }
    }
    return A.map((row, i) => row[d] / row[i]);
  }
  const hybridRow = (P, m) => [1, P / 100, (m - P) / 100, (P / 100) * ((m - P) / 100)];

  // ---------- metrics ----------
  function metrics(y, yhat, hold, t) {
    const n = y.length; let se = 0, maxDev = 0, my = 0, mh = 0;
    for (let i = 0; i < n; i++) { const e = yhat[i] - y[i]; se += e * e; maxDev = Math.max(maxDev, Math.abs(e)); my += y[i] / n; mh += yhat[i] / n; }
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (y[i] - my) * (yhat[i] - mh); sxx += (y[i] - my) ** 2; syy += (yhat[i] - mh) ** 2; }
    const rmse = Math.sqrt(se / n), r = sxy / Math.sqrt(sxx * syy), rrmse = 100 * rmse / my;
    const first = (arr) => { for (let i = 0; i < arr.length; i++) if (arr[i] >= hold - BAND) return t[i]; return null; };
    return { rmse, maxDev, r, rrmse, pi: rrmse / (1 + r), soakTrue: first(y), soakEst: first(yhat) };
  }

  // ---------- training (cached) ----------
  let cache = null;
  function trained() {
    if (cache) return cache;
    const cycles = TRAIN.map((c, i) => cycle({ ...c, seed: 11 + i }));
    const X0 = [], X1 = [], Y = [];
    cycles.forEach((c) => { lagFeatures(c.meas, [0]).forEach((r) => X0.push(r)); lagFeatures(c.meas, LAGS).forEach((r) => X1.push(r)); c.truth.forEach((v) => Y.push(v)); });
    // calibrate a constant k on the training cycles: minimise mean absolute error (the paper's Eq. 4 idea)
    const mae = (k) => { let s = 0, n = 0; cycles.forEach((c) => { const p = physics(c, k); p.forEach((v, i) => { s += Math.abs(v - c.truth[i]); n++; }); }); return s / n; };
    let lo = 5, hi = 60;                        // golden-section search
    const gr = (Math.sqrt(5) - 1) / 2; let a = hi - gr * (hi - lo), b = lo + gr * (hi - lo), fa = mae(a), fb = mae(b);
    for (let it = 0; it < 30; it++) { if (fa < fb) { hi = b; b = a; fb = fa; a = hi - gr * (hi - lo); fa = mae(a); } else { lo = a; a = b; fa = fb; b = lo + gr * (hi - lo); fb = mae(b); } }
    cache = { cycles, X0, X1, Y, kCal: (a + b) / 2, maeCal: Math.min(fa, fb), hyb: {} };
    return cache;
  }
  function hybridCoefs(kAssumed) {
    const tr = trained(), key = kAssumed.toFixed(2);
    if (tr.hyb[key]) return tr.hyb[key];
    const X = [], y = [];
    tr.cycles.forEach((c) => { const P = physics(c, kAssumed); P.forEach((p, i) => { X.push(hybridRow(p, c.meas[i])); y.push(c.truth[i] - p); }); });
    return (tr.hyb[key] = ols(X, y));
  }

  const MODELS = ["surface", "physics", "knn", "knnHist", "hybrid"];
  /** Run every estimator on one test cycle. kAssumed = the constant conductivity the physics core uses. */
  function simulate({ ramp = 60, hold = 690, thick = 1, kAssumed = 45, seed = 101 } = {}) {
    const tr = trained(), c = cycle({ ramp, hold, thick, seed });
    const est = {};
    est.surface = c.meas.slice();
    est.physics = physics(c, kAssumed);
    est.knn = knn(tr.X0, tr.Y, lagFeatures(c.meas, [0]));
    est.knnHist = knn(tr.X1, tr.Y, lagFeatures(c.meas, LAGS));
    const w = hybridCoefs(kAssumed);
    est.hybrid = est.physics.map((p, i) => { const r = hybridRow(p, c.meas[i]); return p + r.reduce((s, v, j) => s + v * w[j], 0); });
    const m = {}; MODELS.forEach((k) => (m[k] = metrics(c.truth, est[k], hold, c.t)));
    const trainMax = Math.max(...tr.Y);
    return { cycle: c, est, metrics: m, kCal: tr.kCal, trainMax, band: BAND, soakTol: SOAK_TOL, hybridW: w };
  }

  const api = { simulate, programme, conduct, cycle, knn, ols, metrics, trained, kTrue, MODELS, TRAIN, LAGS, K_TRUE, L_BASE, NOISE, BAND, SOAK_TOL, HOLD_H };
  if (typeof module !== "undefined") module.exports = api;
  else root.CoilSoftSensorSim = api;
})(this);
