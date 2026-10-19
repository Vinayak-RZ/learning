// Forecasting sandbox for the "time-series forecasting for plants" lesson.
// Made-up hourly steam demand of a heat-treatment shop: daily cycle, quieter weekends,
// a production schedule known in advance, autocorrelated noise, optional regime shift.
// Methods: naive (last value), seasonal naive (same hour last week), Holt-Winters (additive ETS), direct lag regression (ridge).
// Evaluation: rolling-origin backtest (weeks 3-6), then a "live" period (weeks 7-8).
// Intervals: split conformal from the backtest's absolute errors at the chosen horizon.
(function () {
  const H = 24, WEEK = 168, N = 8 * WEEK, TRAIN_END = 2 * WEEK, LIVE_START = 6 * WEEK, SHIFT_AT = 6 * WEEK + 48;

  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const n = () => { let x = 0, y = 0; while (x === 0) x = u(); y = u(); return Math.sqrt(-2 * Math.log(x)) * Math.cos(2 * Math.PI * y); };
    return { u, n };
  }

  // schedEffect: t/h of steam per running line; shift: regime change size after SHIFT_AT
  function makeData(o) {
    const R = rng(o.seed || 7);
    const y = new Float64Array(N), sched = new Float64Array(N), base = new Float64Array(N);
    let run = 0, left = 0;
    for (let t = 0; t < N; t++) {
      if (left <= 0) { run = R.u() < 0.55 ? 1 : 0; left = 4 + Math.floor(R.u() * 9); }
      sched[t] = run; left--;
    }
    let e = 0;
    for (let t = 0; t < N; t++) {
      const hr = t % H, day = Math.floor(t / H) % 7, after = t >= SHIFT_AT ? 1 : 0;
      const s = o.shift * after;
      e = 0.7 * e + 1.5 * (1 + 0.5 * s) * R.n();
      base[t] = 40 + 6 * Math.sin(2 * Math.PI * (hr - 8) / H) - (day >= 5 ? 5 : 0) + 6 * s;
      y[t] = base[t] + o.schedEffect * 12 * (1 + 0.3 * s) * sched[t] + e;
    }
    return { y, sched };
  }

  // centred 7-hour mean: the leaky feature. At time t it needs y[t-3..t+3].
  function cma(y, t) { let s = 0, c = 0; for (let j = t - 3; j <= t + 3; j++) if (j >= 0 && j < y.length) { s += y[j]; c++; } return s / c; }

  function features(d, t, h, leak, live) {
    const y = d.y, o = t - h, k = Math.ceil(h / H) * H, hr = t % H, day = Math.floor(t / H) % 7;
    const f = [1, y[o], y[o - 1], y[t - k], y[t - WEEK], d.sched[t], d.sched[t - 1] || 0,
      Math.sin(2 * Math.PI * hr / H), Math.cos(2 * Math.PI * hr / H), day >= 5 ? 1 : 0];
    // backtest pipeline computes the smoothed signal from the stored history (which includes the future);
    // the live pipeline can only compute it up to the forecast origin.
    if (leak) f.push(live ? cma(y, o - 3) : cma(y, t));
    return f;
  }

  function ridge(X, Y, lam) {
    const p = X[0].length, A = Array.from({ length: p }, () => new Float64Array(p)), b = new Float64Array(p);
    for (let i = 0; i < X.length; i++) { const x = X[i]; for (let a = 0; a < p; a++) { b[a] += x[a] * Y[i]; for (let c = 0; c < p; c++) A[a][c] += x[a] * x[c]; } }
    for (let a = 1; a < p; a++) A[a][a] += lam;
    // Gaussian elimination
    const M = A.map((r, i) => [...r, b[i]]);
    for (let i = 0; i < p; i++) {
      let piv = i; for (let r = i + 1; r < p; r++) if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
      [M[i], M[piv]] = [M[piv], M[i]];
      for (let r = i + 1; r < p; r++) { const f = M[r][i] / M[i][i]; for (let c = i; c <= p; c++) M[r][c] -= f * M[i][c]; }
    }
    const w = new Float64Array(p);
    for (let i = p - 1; i >= 0; i--) { let s = M[i][p]; for (let c = i + 1; c < p; c++) s -= M[i][c] * w[c]; w[i] = s / M[i][i]; }
    return w;
  }
  const dot = (w, x) => x.reduce((s, v, i) => s + v * w[i], 0);

  // Holt-Winters additive; returns a function giving the h-step forecast made at origin o
  function holtWinters(y, alpha, beta, gamma) {
    const n = y.length, L = new Float64Array(n), B = new Float64Array(n), S = new Float64Array(n);
    let l = 0; for (let i = 0; i < H; i++) l += y[i] / H;
    let l2 = 0; for (let i = H; i < 2 * H; i++) l2 += y[i] / H;
    let b = (l2 - l) / H;
    for (let i = 0; i < H; i++) S[i] = y[i] - l;
    for (let i = 0; i < H; i++) { L[i] = l; B[i] = b; }
    for (let t = H; t < n; t++) {
      const lp = L[t - 1], bp = B[t - 1];
      L[t] = alpha * (y[t] - S[t - H]) + (1 - alpha) * (lp + bp);
      B[t] = beta * (L[t] - lp) + (1 - beta) * bp;
      S[t] = gamma * (y[t] - L[t]) + (1 - gamma) * S[t - H];
    }
    return (o, h) => L[o] + h * B[o] + S[o - H + 1 + ((h - 1) % H)];
  }

  function quantile(arr, q) { const s = Array.from(arr).sort((a, b) => a - b); const k = Math.min(s.length - 1, Math.ceil((s.length + 1) * q) - 1); return s[Math.max(0, k)]; }

  const METHODS = ["naive", "snaive", "ets", "lag"];

  // o: { h, schedEffect, shift, leak, seed }
  function run(o) {
    const d = makeData(o), y = d.y, h = o.h, k = Math.ceil(h / H) * H;
    const hw = holtWinters(y, 0.25, 0.005, 0.2);
    const start = Math.max(TRAIN_END, WEEK + h + 2);
    const out = {};
    // MASE scale: in-sample MAE of the one-week seasonal naive on the training weeks
    let sc = 0, nc = 0; for (let t = WEEK; t < TRAIN_END; t++) { sc += Math.abs(y[t] - y[t - WEEK]); nc++; } const scale = sc / nc;
    // lag model: refit once a day on everything before the origin
    function lagPreds(leak) {
      const pred = new Float64Array(N).fill(NaN);
      let w = null;
      for (let t = start; t < N; t++) {
        const origin = t - h;
        if (w === null || (t - start) % H === 0) {
          const X = [], Y = [];
          for (let s = WEEK + h + 2; s <= origin; s++) { X.push(features(d, s, h, leak, false)); Y.push(y[s]); }
          w = ridge(X, Y, 1.0);
        }
        pred[t] = dot(w, features(d, t, h, leak, t >= LIVE_START));
      }
      return pred;
    }
    const lag = lagPreds(o.leak);
    for (const m of METHODS) {
      const pred = new Float64Array(N).fill(NaN);
      for (let t = start; t < N; t++) {
        const origin = t - h;
        pred[t] = m === "naive" ? y[origin] : m === "snaive" ? y[t - Math.ceil(h / WEEK) * WEEK] : m === "ets" ? hw(origin, h) : lag[t];
      }
      const bt = [], lv = [];
      for (let t = start; t < N; t++) (t < LIVE_START ? bt : lv).push(y[t] - pred[t]);
      const q = quantile(bt.map(Math.abs), 0.9);
      let cover = 0; for (let t = LIVE_START; t < N; t++) if (Math.abs(y[t] - pred[t]) <= q) cover++;
      const mae = (a) => a.reduce((s, v) => s + Math.abs(v), 0) / a.length;
      out[m] = { pred, maeBack: mae(bt), maeLive: mae(lv), maseLive: mae(lv) / scale, q, coverLive: cover / (N - LIVE_START) };
    }
    return { y, sched: d.sched, out, LIVE_START, SHIFT_AT, N, WEEK, H };
  }

  window.ForecastSim = { run, METHODS, N, WEEK, H, LIVE_START, SHIFT_AT, TRAIN_END };
})();
