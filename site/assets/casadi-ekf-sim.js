/* EKF on the two-state furnace with an augmented efficiency state, as in
   casadi-acados-exercise.py Part 2 (there the Jacobian comes from CasADi; here
   from finite differences). RK4, 10 s steps, furnace TC measured, load hidden. */
(function () {
  const DT = 10, SIG = 5.67e-8, T_AMB = 30, C_G = 2e5, C_L = 6.5e5, A_L = 5.1, H_C = 20, EPS = 0.7, UA = 52;
  function f(x, u) {
    const a = x[0] + 273.15, b = x[1] + 273.15, h = H_C + EPS * SIG * (a * a + b * b) * (a + b), q = h * A_L * (x[0] - x[1]);
    return [(x[2] * u - q - UA * (x[0] - T_AMB)) / C_G, q / C_L, 0];
  }
  const add = (x, k, s) => x.map((v, i) => v + s * k[i]);
  function F(x, u) {
    const k1 = f(x, u), k2 = f(add(x, k1, DT / 2), u), k3 = f(add(x, k2, DT / 2), u), k4 = f(add(x, k3, DT), u);
    return x.map((v, i) => v + DT / 6 * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  }
  function power(k) {
    const t = k * DT / 3600;
    if (t < 1.2) return 150e3; if (t < 3.0) return 60e3 + 40e3 * Math.exp(-(t - 1.2) * 2);
    if (t < 3.5) return 0; if (t < 4.0) return 150e3; return 65e3;
  }
  function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const N = 2160;
  let TRUTH = null;
  function truth() {
    if (TRUTH) return TRUTH;
    const r = mulberry32(7), g = () => Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) * Math.cos(2 * Math.PI * r());
    const X = [[30, 30, 0.85]], y = [30 + 2 * g()];
    for (let k = 0; k < N; k++) { const xn = F(X[k], power(k)); xn[2] = 0.85 - 0.10 * Math.min(1, (k + 1) / N * 1.5); X.push(xn); y.push(xn[0] + 2 * g()); }
    return (TRUTH = { X, y });
  }
  const mm = (A, B) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
  const tr = (A) => A[0].map((_, j) => A.map((r) => r[j]));
  function jac(x, u) {
    const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], hs = [1e-3, 1e-3, 1e-6];
    for (let j = 0; j < 3; j++) { const p = x.slice(), m = x.slice(); p[j] += hs[j]; m[j] -= hs[j]; const fp = F(p, u), fm = F(m, u); for (let i = 0; i < 3; i++) J[i][j] = (fp[i] - fm[i]) / (2 * hs[j]); }
    return J;
  }
  function ekf(o) {
    const { X, y } = truth(), R = o.r * o.r, Q = [[0.05 ** 2, 0, 0], [0, 0.05 ** 2, 0], [0, 0, o.qe * o.qe]];
    let xh = [30, o.tl0, 0.85], P = [[4, 0, 0], [0, Math.max(4, (o.tl0 - 30) ** 2), 0], [0, 0, 1e-4]];
    const out = { t: [0], tl: [xh[1]], sd: [Math.sqrt(P[1][1])], eta: [xh[2]], esd: [Math.sqrt(P[2][2])], nis: [] };
    for (let k = 0; k < N; k++) {
      const A = jac(xh, power(k)); xh = F(xh, power(k));
      P = mm(mm(A, P), tr(A)).map((r, i) => r.map((v, j) => v + Q[i][j]));
      const S = P[0][0] + R, K = [P[0][0] / S, P[1][0] / S, P[2][0] / S], inn = y[k + 1] - xh[0];
      out.nis.push(inn * inn / S);
      xh = xh.map((v, i) => v + K[i] * inn);
      P = P.map((r, i) => r.map((v, j) => v - K[i] * P[0][j]));
      if (k % 6 === 5) { out.t.push((k + 1) * DT / 3600); out.tl.push(xh[1]); out.sd.push(Math.sqrt(Math.max(P[1][1], 0))); out.eta.push(xh[2]); out.esd.push(Math.sqrt(Math.max(P[2][2], 0))); }
    }
    const tt = out.t.map((t) => X[Math.round(t * 360)]);
    out.trueTL = tt.map((x) => x[1]); out.trueEta = tt.map((x) => x[2]);
    let se = 0, n = 0; for (let k = 6; k <= N; k += 6) { const e = out.tl[k / 6] - X[k][1]; se += e * e; n++; }
    out.rmse = Math.sqrt(se / n);
    out.nisMean = out.nis.reduce((a, b) => a + b, 0) / out.nis.length;
    out.inBand = out.nis.filter((v) => v > 0.00098 && v < 5.024).length / out.nis.length;
    let cov = 0; out.t.forEach((_, i) => { if (Math.abs(out.tl[i] - out.trueTL[i]) <= 2 * out.sd[i]) cov++; }); out.cover = cov / out.t.length;
    out.etaEnd = out.eta[out.eta.length - 1];
    return out;
  }
  window.FurnaceEKF = { ekf, truth, F, power };

  if (typeof document === "undefined" || !document.getElementById("ekf-load")) return;
  const E = window.EqChart;
  const PRESETS = {
    tuned:   { r: 2, qe: 2e-4, tl0: 30 },
    restart: { r: 2, qe: 2e-4, tl0: 400 },
    smallR:  { r: 0.5, qe: 2e-4, tl0: 30 },
    frozen:  { r: 2, qe: 1e-6, tl0: 30 },
    jumpy:   { r: 2, qe: 3e-2, tl0: 30 },
  };
  const lq = (v) => Math.pow(10, -6 + 5 * v / 100), ilq = (q) => Math.round(100 * (Math.log10(q) + 6) / 5);
  E.widget({
    attr: "data-ekf-preset", presets: PRESETS, def: "tuned",
    sliders: [
      { id: "ekf-r", key: "r", fmt: (v) => v.toFixed(1) + " °C" },
      { id: "ekf-q", key: "qe", from: lq, to: ilq, fmt: (v) => v.toExponential(0) },
      { id: "ekf-x0", key: "tl0", fmt: (v) => v + " °C" },
    ],
    run(s) {
      const o = ekf(s);
      E.plot(document.getElementById("ekf-load"), {
        ratio: 0.45, maxH: 300, xlabel: "hours", ylabel: "load °C", xmin: 0, xmax: 6, ymin: 0, ymax: 1000,
        bands: [{ x: o.t, lo: o.tl.map((v, i) => v - 2 * o.sd[i]), hi: o.tl.map((v, i) => v + 2 * o.sd[i]), color: "--accent-100", alpha: 0.9 }],
        series: [
          { x: o.t, y: o.trueTL, color: "--chart-muted", width: 1.5, dash: [5, 4], label: "true load (hidden)" },
          { x: o.t, y: o.tl, color: "--accent-500", width: 2, label: "EKF estimate ± 2 sd" },
        ],
      });
      E.plot(document.getElementById("ekf-eta"), {
        ratio: 0.28, maxH: 190, xlabel: "hours", ylabel: "efficiency η", xmin: 0, xmax: 6, ymin: 0.65, ymax: 0.95,
        bands: [{ x: o.t, lo: o.eta.map((v, i) => v - 2 * o.esd[i]), hi: o.eta.map((v, i) => v + 2 * o.esd[i]), color: "--accent-100", alpha: 0.9 }],
        series: [
          { x: o.t, y: o.trueEta, color: "--chart-muted", width: 1.5, dash: [5, 4], label: "true η" },
          { x: o.t, y: o.eta, color: "--accent-500", width: 2, label: "estimated η" },
        ],
      });
      const ok = o.nisMean > 0.7 && o.nisMean < 1.4 && o.cover > 0.85;
      const bad = o.nisMean > 2.5 || o.cover < 0.6;
      const kind = ok ? "success" : bad ? "critical" : "warning";
      const word = ok ? "Consistent" : bad ? "Inconsistent" : "Check the tuning";
      E.readout("ekf-readout", kind, word, `Average NIS ${o.nisMean.toFixed(2)} (a consistent filter averages 1.0), ${Math.round(o.inBand * 100)}% of innovations inside the 95% band. The load estimate is off by ${o.rmse.toFixed(1)} °C RMS, and its ±2 sd band contains the truth ${Math.round(o.cover * 100)}% of the time.`);
      E.kpis("ekf-kpis", [
        ["Load RMSE", o.rmse.toFixed(1) + " °C", "hidden state"],
        ["Mean NIS", o.nisMean.toFixed(2), "ideal 1.00"],
        ["Band coverage", Math.round(o.cover * 100) + "%", "truth inside ± 2 sd"],
        ["η at 6 h", o.etaEnd.toFixed(3), "true 0.750"],
      ]);
    },
  });
})();
