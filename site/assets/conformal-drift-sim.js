/**
 * Drifting soft-sensor simulation for the conformal-prediction-under-drift lesson.
 * Same set-up as conformal-drift-exercise.py (made-up data): a frozen model, a plant
 * that drifts between step 1500 and 3500, and three ways to build a 90% interval.
 * Seeded, so every visitor sees the same run.
 */
(function (root) {
  const N_CAL = 500, N_TEST = 5000, DRIFT_START = 1500, DRIFT_END = 3500;
  const WINDOW = 300, LOCAL = 200;

  function rng(seed) {                       // mulberry32 + Box-Muller
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
  }
  const model = (x) => Math.sin(x) + 0.5 * x;

  function quantile(scores, alpha) {         // ceil((n+1)(1-alpha))-th smallest, +inf past n
    const n = scores.length, k = Math.ceil((n + 1) * (1 - alpha));
    if (alpha <= 0 || k > n) return Infinity;
    if (k < 1) return 0;
    return scores.slice().sort((p, q) => p - q)[k - 1];
  }
  function quantileSorted(sorted, alpha) {   // same rule on an already-sorted array
    const n = sorted.length, k = Math.ceil((n + 1) * (1 - alpha));
    if (alpha <= 0 || k > n) return Infinity;
    if (k < 1) return 0;
    return sorted[k - 1];
  }
  function lowerBound(arr, v) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo; }

  // size scales the whole drift (1 = the exercise's default); shape "step" jumps at DRIFT_START.
  function plant(seed, size = 1, shape = "ramp") {
    const g = rng(seed), xs = [], ys = [];
    for (let i = 0; i < N_CAL + N_TEST; i++) {
      const t = i - N_CAL;
      const ramp = shape === "step" ? (t >= DRIFT_START ? 1 : 0) : Math.min(1, Math.max(0, (t - DRIFT_START) / (DRIFT_END - DRIFT_START)));
      const d = size * ramp;
      const x = 1.5 * d + g();
      xs.push(x); ys.push(model(x) + 0.3 * d + 0.2 * (1 + d) * g());
    }
    return { xs, ys };
  }

  /** method: "split" | "rolling" | "aci". Returns per-step covered flags, widths, local coverage, gate state. */
  function simulate({ method, alpha = 0.1, gamma = 0.01, seed = 7, size = 1, shape = "ramp", floor = 0.85 }) {
    const { xs, ys } = plant(seed, size, shape);
    const s = xs.map((x, i) => Math.abs(ys[i] - model(x)));
    const cal = s.slice(0, N_CAL), qSplit = quantile(cal, alpha);
    const recent = cal.slice(-WINDOW), sorted = recent.slice().sort((p, q) => p - q);
    let a = alpha, run = 0;
    const covered = [], width = [], local = [];
    for (let t = 0; t < N_TEST; t++) {
      const st = s[N_CAL + t];
      const q = method === "split" ? qSplit : quantileSorted(sorted, method === "aci" ? a : alpha);
      const hit = st <= q;
      covered.push(hit ? 1 : 0); width.push(2 * q);
      if (method === "aci") a += gamma * (alpha - (hit ? 0 : 1));
      sorted.splice(lowerBound(sorted, recent.shift()), 1); sorted.splice(lowerBound(sorted, st), 0, st); recent.push(st);
      run += covered[t]; if (t >= LOCAL) run -= covered[t - LOCAL];
      local.push(run / Math.min(t + 1, LOCAL));
    }
    const mean = (arr, from, to) => { let c = 0, n = 0; for (let i = from; i < to; i++) if (isFinite(arr[i])) { c += arr[i]; n++; } return c / n; };
    // gate: advice for step t is allowed only if coverage over the previous LOCAL checked guesses >= floor
    const gate = new Array(N_TEST).fill(false); let blocked = 0;
    for (let t = LOCAL; t < N_TEST; t++) if (local[t - 1] < floor) { gate[t] = true; blocked++; }
    return {
      covered, width, local, gate, gateNow: gate[N_TEST - 1], floor,
      covBefore: mean(covered, 0, DRIFT_START), covAfter: mean(covered, DRIFT_END, N_TEST), covAll: mean(covered, 0, N_TEST),
      minLocal: Math.min(...local.slice(LOCAL)),
      widthBefore: mean(width, 0, DRIFT_START), widthAfter: mean(width, DRIFT_END, N_TEST),
      blockedShare: blocked / (N_TEST - LOCAL),
      driftStart: DRIFT_START, driftEnd: DRIFT_END, target: 1 - alpha,
    };
  }

  const api = { simulate, quantile };
  if (typeof module !== "undefined") module.exports = api;
  else root.ConformalDriftSim = api;
})(this);
