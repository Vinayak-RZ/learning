/* Grey-box furnace + load model for the thermal lesson. Same equations as
   greybox-thermal-exercise.py: furnace gas and wall nodes (explicit), steel slab
   load as one lumped node or 11 conduction nodes (implicit). Synthetic numbers. */
(function () {
  const SIGMA = 5.67e-8, RHO = 7850, CP = 650, K = 28, T_AMB = 30;
  const BASE = { C_g: 2e5, C_w: 3e6, UA_w: 400, UA_amb: 60, eta: 0.85, eps: 0.7, h_c: 20, P_max: 300e3, m_L: 1000, L: 0.025, T_sp: 900, hours: 5, dt: 10 };
  const hrad = (a, b, eps) => { a += 273.15; b += 273.15; return eps * SIGMA * (a * a + b * b) * (a + b); };
  function biot(L, T, eps, hc) { const h = (hc ?? 20) + 4 * eps * SIGMA * Math.pow(T + 273.15, 3); return { bi: h * L / K, h }; }
  function thomas(a, b, c, d) {
    const n = d.length, cp = new Float64Array(n), dp = new Float64Array(n), x = new Float64Array(n);
    cp[0] = c[0] / b[0]; dp[0] = d[0] / b[0];
    for (let i = 1; i < n; i++) { const m = b[i] - a[i] * cp[i - 1]; cp[i] = i < n - 1 ? c[i] / m : 0; dp[i] = (d[i] - a[i] * dp[i - 1]) / m; }
    x[n - 1] = dp[n - 1]; for (let i = n - 2; i >= 0; i--) x[i] = dp[i] - cp[i] * x[i + 1];
    return x;
  }
  function simulate(p, lumped, nodes) {
    const q = Object.assign({}, BASE, p); nodes = nodes || 11;
    const dt = q.dt, n = Math.round(q.hours * 3600 / dt), A = q.m_L / (RHO * q.L), C_L = q.m_L * CP, dx = q.L / (nodes - 1);
    let Tg = q.T_sp, Tw = T_AMB + (Tg - T_AMB) * q.UA_w / (q.UA_w + q.UA_amb), integ = 0;
    let TL = new Float64Array(lumped ? 1 : nodes).fill(T_AMB);
    const o = { t: [], Tg: [], Ts: [], Tc: [], P: [] };
    for (let k = 0; k < n; k++) {
      const e = q.T_sp - Tg, u = 3000 * e + integ, P = Math.min(q.P_max, Math.max(0, u));
      if ((u > 0 && u < q.P_max) || (u >= q.P_max && e < 0) || (u <= 0 && e > 0)) integ += 3000 / 600 * e * dt;
      const Ts = TL[0], h = q.h_c + hrad(Tg, Ts, q.eps), Q = h * A * (Tg - Ts);
      const dTg = (q.eta * P - Q - q.UA_w * (Tg - Tw)) / q.C_g, dTw = (q.UA_w * (Tg - Tw) - q.UA_amb * (Tw - T_AMB)) / q.C_w;
      if (lumped) TL[0] += dt * Q / C_L;
      else {
        const r = K * dt / (RHO * CP * dx * dx), a = new Float64Array(nodes), b = new Float64Array(nodes), c = new Float64Array(nodes), d = Float64Array.from(TL);
        const g = 2 * r * h * dx / K;
        b[0] = 1 + 2 * r + g; c[0] = -2 * r; d[0] += g * Tg;
        for (let i = 1; i < nodes - 1; i++) { a[i] = -r; b[i] = 1 + 2 * r; c[i] = -r; }
        a[nodes - 1] = -2 * r; b[nodes - 1] = 1 + 2 * r;
        TL = thomas(a, b, c, d);
      }
      Tg += dt * dTg; Tw += dt * dTw;
      o.t.push((k + 1) * dt / 3600); o.Tg.push(Tg); o.Ts.push(TL[0]); o.Tc.push(TL[TL.length - 1]); o.P.push(P);
    }
    return o;
  }
  const timeTo = (o, key, lvl) => { const i = o[key].findIndex((v) => v >= lvl); return i < 0 ? NaN : o.t[i]; };
  function scenario(s) {
    const p = { L: s.L / 1000, eps: s.eps, T_sp: s.T_sp };
    const lu = simulate(p, true), sl = simulate(p, false);
    const { bi, h } = biot(p.L, s.T_sp, s.eps);
    let dmax = 0; for (let i = 0; i < sl.t.length; i++) dmax = Math.max(dmax, sl.Ts[i] - sl.Tc[i]);
    return { lu, sl, bi, h, tl: timeTo(lu, "Tc", s.T_sp - 10), tc: timeTo(sl, "Tc", s.T_sp - 10), dmax };
  }
  window.GreyBoxThermal = { simulate, scenario, biot, hrad };

  if (typeof document === "undefined" || !document.getElementById("gb-chart")) return;
  const C = window.EqChart;
  const PRESETS = {
    thin:   { L: 5, eps: 0.7, T_sp: 900 },
    bar:    { L: 25, eps: 0.7, T_sp: 900 },
    thick:  { L: 50, eps: 0.7, T_sp: 900 },
    temper: { L: 50, eps: 0.7, T_sp: 500 },
    bright: { L: 25, eps: 0.3, T_sp: 900 },
  };
  const hm = (x) => isNaN(x) ? "not reached" : `${Math.floor(x)} h ${String(Math.round((x % 1) * 60)).padStart(2, "0")} min`;
  C.widget({
    attr: "data-gb-preset", presets: PRESETS, def: "bar",
    sliders: [
      { id: "gb-L", key: "L", fmt: (v) => v + " mm" },
      { id: "gb-eps", key: "eps", fmt: (v) => v.toFixed(2) },
      { id: "gb-T", key: "T_sp", fmt: (v) => v + " °C" },
    ],
    run(s) {
      const r = scenario(s), step = 3;
      const pick = (a) => a.filter((_, i) => i % step === 0);
      const t = pick(r.sl.t);
      C.plot(document.getElementById("gb-chart"), {
        ratio: 0.55, maxH: 360, xlabel: "hours after charging", ylabel: "°C", ymin: 0, ymax: s.T_sp + 40, xmin: 0, xmax: s.T_sp < 700 ? 5 : 2.5,
        hlines: [{ y: s.T_sp - 10, label: "soak: setpoint − 10 °C", color: "--text-muted" }],
        series: [
          { x: t, y: pick(r.sl.Tg), color: "--chart-muted", width: 1.5, label: "furnace gas" },
          { x: t, y: pick(r.lu.Tc), color: "--accent-500", width: 2, dash: [6, 4], label: "lumped load" },
          { x: t, y: pick(r.sl.Ts), color: "--warning", width: 2, label: "slab surface" },
          { x: t, y: pick(r.sl.Tc), color: "--accent-500", width: 2.5, label: "slab core" },
        ],
      });
      const lag = (r.tc - r.tl) * 60;
      const kind = r.bi < 0.1 ? "success" : r.bi < 0.3 ? "warning" : "critical";
      const word = r.bi < 0.1 ? "Lumped is fine" : r.bi < 0.3 ? "Lumped is optimistic" : "Needs a multi-node load";
      C.readout("gb-readout", kind, word, `Bi = ${r.bi.toFixed(2)} with h_eff ≈ ${Math.round(r.h)} W/m²K (radiation ${Math.round(r.h - 20)}). The core reaches soak ${Math.round(lag)} min after the lumped model says it does, and the surface runs up to ${Math.round(r.dmax)} °C ahead of the core.`);
      C.kpis("gb-kpis", [
        ["Biot number", r.bi.toFixed(2), "< 0.1 for one node"],
        ["Lumped soak", hm(r.tl), "single-node load"],
        ["Core soak", hm(r.tc), "11-node slab"],
        ["Surface − core", Math.round(r.dmax) + " °C", "largest gap"],
      ]);
    },
  });
})();
