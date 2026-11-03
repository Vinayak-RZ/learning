/* Kennedy-O'Hagan calibration on a straight-line simulator, same maths as
   koh-calibration-exercise.py (flat prior on theta, fixed GP hyperparameters, l = 1.5). */
(function () {
  const THETA = 0.65, L = 1.5;
  function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function gauss(r) { const u = Math.max(r(), 1e-12), v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function data(n, sigma, curve, seed) {
    const r = mulberry32(seed ?? 1), x = [], y = [];
    for (let i = 0; i < n; i++) { const xi = n === 1 ? 0.2 : 0.2 + i * 3.8 / (n - 1); x.push(xi); y.push(THETA * xi / (1 + xi * curve) + sigma * gauss(r)); }
    return { x, y };
  }
  function kcov(a, b, s, constrained) {
    const K = a.map((p) => b.map((q) => s * s * Math.exp(-((p - q) ** 2) / (2 * L * L))));
    if (!constrained) return K;
    // condition on delta(0) = 0, delta'(0) = 0
    return a.map((p, i) => b.map((q, j) => {
      const ep = s * s * Math.exp(-p * p / (2 * L * L)), eq = s * s * Math.exp(-q * q / (2 * L * L));
      return K[i][j] - ep * eq / (s * s) - (ep * p / (L * L)) * (eq * q / (L * L)) / (s * s / (L * L));
    }));
  }
  function chol(A) {
    const n = A.length, Lm = A.map(() => new Float64Array(n));
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      let s = A[i][j]; for (let k = 0; k < j; k++) s -= Lm[i][k] * Lm[j][k];
      Lm[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-14)) : s / Lm[j][j];
    }
    return Lm;
  }
  function solve(Lm, b) {
    const n = b.length, z = new Float64Array(n), x = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= Lm[i][k] * z[k]; z[i] = s / Lm[i][i]; }
    for (let i = n - 1; i >= 0; i--) { let s = z[i]; for (let k = i + 1; k < n; k++) s -= Lm[k][i] * x[k]; x[i] = s / Lm[i][i]; }
    return x;
  }
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  function calibrate(x, y, sigma, method, s) {
    const n = x.length, S = method === "none" ? x.map((_, i) => x.map((_, j) => (i === j ? sigma * sigma : 0))) : kcov(x, x, s, method === "constrained").map((r, i) => r.map((v, j) => v + (i === j ? sigma * sigma : 0)));
    const Lm = chol(S), Six = solve(Lm, x), prec = dot(x, Six), m = dot(Six, y) / prec;
    return { m, sd: 1 / Math.sqrt(prec), Lm };
  }
  function predict(xs, x, y, sigma, method, s) {
    const c = calibrate(x, y, sigma, method, s);
    if (method === "none") return { c, mu: xs.map((v) => c.m * v), sd: xs.map((v) => c.sd * v) };
    const con = method === "constrained", Kxs = kcov(xs, x, s, con), r = y.map((v, i) => v - c.m * x[i]);
    const Sr = solve(c.Lm, r), Sx = solve(c.Lm, x);
    const mu = [], sd = [];
    xs.forEach((v, i) => {
      const k = Kxs[i], kss = kcov([v], [v], s, con)[0][0], Sk = solve(c.Lm, k);
      const A = v - dot(k, Sx);
      mu.push(c.m * v + dot(k, Sr)); sd.push(Math.sqrt(Math.max(kss - dot(k, Sk) + (c.sd * A) ** 2, 0)));
    });
    return { c, mu, sd };
  }
  window.KOHCal = { data, calibrate, predict, THETA };

  if (typeof document === "undefined" || !document.getElementById("koh-fit")) return;
  const E = window.EqChart;
  const PRESETS = {
    right:  { curve: 0, n: 11, sigma: 0.01, s: 0.2, method: "none" },
    wrong:  { curve: 0.05, n: 11, sigma: 0.01, s: 0.2, method: "none" },
    vague:  { curve: 0.05, n: 11, sigma: 0.01, s: 0.2, method: "vague" },
    phys:   { curve: 0.05, n: 11, sigma: 0.01, s: 0.2, method: "constrained" },
    lots:   { curve: 0.05, n: 161, sigma: 0.01, s: 0.2, method: "none" },
  };
  const lg = (v) => Math.pow(10, -1.7 + 1.7 * v / 100), ilg = (s) => Math.round(100 * (Math.log10(s) + 1.7) / 1.7);
  const NAMES = { none: "no discrepancy", vague: "vague GP discrepancy", constrained: "GP with δ(0) = δ′(0) = 0" };
  const mchips = [...document.querySelectorAll("[data-koh-method]")];
  const w = E.widget({
    attr: "data-koh-preset", presets: PRESETS, def: "wrong",
    sliders: [
      { id: "koh-c", key: "curve", fmt: (v) => v.toFixed(3) },
      { id: "koh-n", key: "n", fmt: (v) => String(v) },
      { id: "koh-sig", key: "sigma", fmt: (v) => v.toFixed(3) },
      { id: "koh-s", key: "s", from: lg, to: ilg, fmt: (v) => v.toFixed(2) },
    ],
    run(st) {
      mchips.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kohMethod === st.method)));
      const d = data(st.n, st.sigma, st.curve, 1);
      const xs = Array.from({ length: 41 }, (_, i) => i * 0.2);
      const p = predict(xs, d.x, d.y, st.sigma, st.method, st.s), c = p.c;
      const real = xs.map((v) => THETA * v / (1 + v * st.curve));
      E.plot(document.getElementById("koh-fit"), {
        ratio: 0.5, maxH: 320, xlabel: "input x", ylabel: "output", xmin: 0, xmax: 8, ymin: 0,
        bands: [{ x: xs, lo: p.mu.map((m, i) => m - 2 * p.sd[i]), hi: p.mu.map((m, i) => m + 2 * p.sd[i]), color: "--accent-100", alpha: 0.8 }],
        vlines: [{ x: 4 }],
        series: [
          { x: xs, y: real, color: "--chart-muted", width: 1.5, dash: [5, 4], label: "reality" },
          { x: xs, y: xs.map((v) => c.m * v), color: "--warning", width: 1.5, label: "simulator at θ̂" },
          { x: xs, y: p.mu, color: "--accent-500", width: 2.5, label: "prediction ± 2 sd" },
          { x: d.x, y: d.y, color: "--text-primary", points: true, r: 2.5, label: "field data" },
        ],
      });
      const th = Array.from({ length: 281 }, (_, i) => 0.3 + i * 0.0025);
      const dens = th.map((t) => Math.exp(-0.5 * ((t - c.m) / c.sd) ** 2));
      E.plot(document.getElementById("koh-post"), {
        ratio: 0.28, maxH: 200, xlabel: "θ", ylabel: "posterior (scaled)", xmin: 0.3, xmax: 1.0, ymin: 0, ymax: 1.1,
        vlines: [{ x: THETA, color: "--success" }],
        series: [{ x: th, y: dens, color: "--accent-500", width: 2, label: "posterior for θ; green line = true 0.65" }],
      });
      const z = (THETA - c.m) / c.sd, az = Math.abs(z);
      const kind = az < 2 ? "success" : az < 4 ? "warning" : "critical";
      const word = az < 2 ? "Truth inside the interval" : az < 4 ? "Truth just outside" : "Confidently wrong";
      const p8 = predict([8], d.x, d.y, st.sigma, st.method, st.s), r8 = THETA * 8 / (1 + 8 * st.curve);
      E.readout("koh-readout", kind, word, `With ${NAMES[st.method]}, θ = ${c.m.toFixed(3)} ± ${c.sd.toFixed(3)}. The true 0.65 is ${az.toFixed(1)} standard deviations away. At x = 8, far outside the data, the prediction is ${p8.mu[0].toFixed(2)} ± ${p8.sd[0].toFixed(2)} against reality ${r8.toFixed(2)}.`);
      E.kpis("koh-kpis", [
        ["θ estimate", c.m.toFixed(3), "± " + c.sd.toFixed(3) + " (1 sd)"],
        ["95% interval", (c.m - 1.96 * c.sd).toFixed(3) + "–" + (c.m + 1.96 * c.sd).toFixed(3), "true value 0.65"],
        ["Distance to truth", az.toFixed(1) + " sd", az < 2 ? "consistent" : "inconsistent"],
        ["Predict x = 8", p8.mu[0].toFixed(2), "reality " + r8.toFixed(2)],
      ]);
    },
  });
  mchips.forEach((b) => b.addEventListener("click", () => { w.state.method = b.dataset.kohMethod; w.clearPresets(); w.refresh(); }));
})();
