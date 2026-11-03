/* Carburising kinetics: 1D Fick diffusion with a mass-transfer surface boundary.
   Same scheme as carburising-exercise.py (backward Euler, lagged D, 61 nodes over 3 mm). */
(function () {
  const C_CORE = 0.2, DEPTH = 3.0, CASE_C = 0.4;
  const D = (T, C) => 0.47 * Math.exp(-1.6 * C) * Math.exp(-(37000 - 6600 * C) / (1.987 * (T + 273.15))) * 1e-4;
  function thomas(a, b, c, d) {
    const n = d.length, cp = new Float64Array(n), dp = new Float64Array(n), x = new Float64Array(n);
    cp[0] = c[0] / b[0]; dp[0] = d[0] / b[0];
    for (let i = 1; i < n; i++) { const m = b[i] - a[i] * cp[i - 1]; cp[i] = i < n - 1 ? c[i] / m : 0; dp[i] = (d[i] - a[i] * dp[i - 1]) / m; }
    x[n - 1] = dp[n - 1]; for (let i = n - 2; i >= 0; i--) x[i] = dp[i] - cp[i] * x[i + 1];
    return x;
  }
  function carburise(o) {
    const T = o.T ?? 925, Cp = o.Cp ?? 0.9, hours = o.hours ?? 4, beta = o.beta ?? 1.5e-7, fD = o.fD ?? 1, n = 61, dt = 30;
    const dx = DEPTH / 1000 / (n - 1), r = dt / (dx * dx), g = 2 * dt / dx;
    let C = new Float64Array(n).fill(C_CORE); const hist = [];
    const steps = Math.round(hours * 3600 / dt);
    for (let k = 0; k < steps; k++) {
      const Dn = C.map((c) => fD * D(T, c)), Df = new Float64Array(n - 1);
      for (let i = 0; i < n - 1; i++) Df[i] = 0.5 * (Dn[i] + Dn[i + 1]);
      const a = new Float64Array(n), b = new Float64Array(n).fill(1), c = new Float64Array(n), d = Float64Array.from(C);
      for (let i = 1; i < n - 1; i++) { a[i] = -r * Df[i - 1]; c[i] = -r * Df[i]; b[i] = 1 + r * (Df[i - 1] + Df[i]); }
      if (o.dirichlet) { b[0] = 1; c[0] = 0; d[0] = Cp; }
      else { b[0] = 1 + g * beta + 2 * r * Df[0]; c[0] = -2 * r * Df[0]; d[0] = C[0] + g * beta * Cp; }
      b[n - 1] = 1; a[n - 1] = 0; d[n - 1] = C_CORE;
      C = thomas(a, b, c, d);
      if (k % 20 === 19) hist.push([(k + 1) * dt / 3600, C[0]]);
    }
    const x = Array.from({ length: n }, (_, i) => i * DEPTH / (n - 1));
    return { x, C: Array.from(C), hist };
  }
  function caseDepth(x, C, lvl) {
    lvl = lvl ?? CASE_C; const i = C.findIndex((v) => v < lvl);
    if (i < 0) return x[x.length - 1]; if (i === 0) return 0;
    return x[i - 1] + (C[i - 1] - lvl) / (C[i - 1] - C[i]) * (x[i] - x[i - 1]);
  }
  window.Carburise = { carburise, caseDepth, D };

  if (typeof document === "undefined" || !document.getElementById("cb-chart")) return;
  const E = window.EqChart;
  const PRESETS = {
    std:    { T: 925, Cp: 0.9, hours: 4, bm: 1 },
    short:  { T: 925, Cp: 0.9, hours: 1, bm: 1 },
    slow:   { T: 925, Cp: 0.9, hours: 4, bm: 0.25 },
    slow12: { T: 925, Cp: 0.9, hours: 12, bm: 0.25 },
    hot:    { T: 950, Cp: 0.9, hours: 4, bm: 1 },
  };
  const lg = (v) => Math.pow(10, (v - 50) / 50);          // slider 0..100 -> beta multiplier 0.1..10
  const ilg = (m) => Math.round(50 + 50 * Math.log10(m));
  E.widget({
    attr: "data-cb-preset", presets: PRESETS, def: "std",
    sliders: [
      { id: "cb-T", key: "T", fmt: (v) => v + " °C" },
      { id: "cb-Cp", key: "Cp", fmt: (v) => v.toFixed(2) + " %C" },
      { id: "cb-h", key: "hours", fmt: (v) => v + " h" },
      { id: "cb-b", key: "bm", from: lg, to: ilg, fmt: (v) => "× " + (v >= 1 ? v.toFixed(1) : v.toFixed(2)) },
    ],
    run(s) {
      const beta = 1.5e-7 * s.bm;
      const a = carburise({ T: s.T, Cp: s.Cp, hours: s.hours, beta }), id = carburise({ T: s.T, Cp: s.Cp, hours: s.hours, dirichlet: true });
      const cd = caseDepth(a.x, a.C), cdi = caseDepth(id.x, id.C);
      const cut = (o) => { const n = o.x.findIndex((v) => v > 2.0); return { x: o.x.slice(0, n), y: o.C.slice(0, n) }; };
      const A = cut(a), I = cut(id);
      E.plot(document.getElementById("cb-chart"), {
        ratio: 0.5, maxH: 330, xlabel: "depth below surface, mm", ylabel: "carbon, wt%", xmin: 0, xmax: 2, ymin: 0.1, ymax: Math.max(1.0, s.Cp + 0.1),
        hlines: [{ y: 0.4, label: "case criterion 0.40 %C", color: "--text-muted" }, { y: s.Cp, label: "carbon potential", color: "--chart-muted" }],
        vlines: [{ x: cd }],
        series: [
          { x: I.x, y: I.y, color: "--chart-muted", width: 1.5, dash: [5, 4], label: "surface fixed at Cp (β → ∞)" },
          { x: A.x, y: A.y, color: "--accent-500", width: 2.5, label: "with mass transfer β" },
        ],
      });
      const gap = s.Cp - a.C[0], share = 1 - cd / cdi;
      const kind = share < 0.08 ? "success" : share < 0.2 ? "warning" : "critical";
      const word = share < 0.08 ? "Diffusion-limited" : share < 0.2 ? "Both matter" : "Surface-limited";
      E.readout("cb-readout", kind, word, `Surface carbon ${a.C[0].toFixed(2)} %C, ${gap.toFixed(2)} below the potential. Case depth ${cd.toFixed(2)} mm, ${Math.round(share * 100)}% shallower than if the surface were held at Cp. ${share < 0.08 ? "β barely matters here, so this profile can't tell you β." : "β is shaping the result, so a profile here carries information about β."}`);
      E.kpis("cb-kpis", [
        ["Case depth", cd.toFixed(2) + " mm", "to 0.40 %C"],
        ["Surface carbon", a.C[0].toFixed(2) + " %C", "after " + s.hours + " h"],
        ["If β → ∞", cdi.toFixed(2) + " mm", "surface fixed at Cp"],
        ["D at surface", (D(s.T, a.C[0]) * 1e11).toFixed(2) + "×10⁻¹¹", "m²/s"],
      ]);
    },
  });
})();
