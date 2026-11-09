/* Furnace digital twin: educational widgets. Mirrors assets/furnace-twin-exercise.py.
   1. Production run: a richer "real" furnace (3-layer lining, cp rising with temperature) under PI control
      on a noisy control thermocouple, a cold charge at t = 0, and a five-node twin running an EKF on the
      same thermocouple and the measured power. The twin decides when the hidden cold spot has had
      30 min at >= 850 C, and is compared with a fixed rule and with the truth.
   2. Identifiability: local Fisher information of the twin's six parameters for a commissioning run,
      by segment and sensor set.
   Educational models only, not process control, pyrometry or specification tools. */
(function () {
  const SIGMA = 5.670374419e-8, TAMB = 298.15, DT = 10.0;
  const K = (c) => c + 273.15, C = (k) => k - 273.15;
  const cp = (T) => Math.min(460 + 0.3 * (T - TAMB), 700);

  const TWIN0 = { Cg: 2e5, Cw: 4e6, ma: 500, mb: 500, Gw: 60, Gl: 60, Gd: 8, ka: SIGMA * 4 * 0.5, ha: 20, kb: SIGMA * 0.6 * 0.3, kab: SIGMA * 3.0 * 0.3, Gab: 100, tau_tc: 60, Pmax: 250e3 };
  const PLANT = { Cg: 2e5, C1: 1e6, C2: 1.5e6, C3: 1.5e6, G1: 180, G2: 120, G3: 120, G4: 90, Gd: 8, ma: 500, mb: 500, ka: SIGMA * 4 * 0.5, ha: 20, kb: SIGMA * 0.6 * 0.3, kab: SIGMA * 3 * 0.3, Gab: 100, tau_tc: 60, Pmax: 250e3 };
  const FIT = ["Cw", "Gw", "Gl", "ka", "Gab", "tau_tc"];
  // fitted by the downloadable script (4 significant figures)
  const FIT_TC = { Cw: 1.505e6, Gw: 156.3, Gl: 56.4, ka: 1.267e-7, Gab: 74.2, tau_tc: 83.18 };
  const FIT_LOAD = { Cw: 1.453e6, Gw: 158.5, Gl: 58, ka: 1.072e-7, Gab: 98.76, tau_tc: 135.9 };
  const FIT_DENSE = { ka: 1.038e-7, kab: 2.27e-8, Gab: 10.31, Gw: 113.7, Gl: 40.65 };

  const P4 = (T) => T * T * T * T;
  function deriv(x, P, p) {
    const [Tg, Tw, Ta, Tb, Ttc] = x;
    const qw = p.Gw * (Tg - Tw), ql = p.Gl * (Tw - TAMB), qd = p.Gd * (Tg - TAMB);
    const qa = p.ka * (P4(Tg) - P4(Ta)) + p.ha * (Tg - Ta), qb = p.kb * (P4(Tg) - P4(Tb));
    const qab = p.kab * (P4(Ta) - P4(Tb)) + p.Gab * (Ta - Tb);
    return [(P - qw - qd - qa - qb) / p.Cg, (qw - ql) / p.Cw, (qa - qab) / (p.ma * cp(Ta)), (qb + qab) / (p.mb * cp(Tb)), (Tg - Ttc) / p.tau_tc];
  }
  const step = (x, P, p) => { const d = deriv(x, P, p); return x.map((v, i) => v + DT * d[i]); };
  function plantStep(x, P, p) {
    const [Tg, T1, T2, T3, Ta, Tb, Ttc] = x;
    const q1 = p.G1 * (Tg - T1), q2 = p.G2 * (T1 - T2), q3 = p.G3 * (T2 - T3), q4 = p.G4 * (T3 - TAMB), qd = p.Gd * (Tg - TAMB);
    const qa = p.ka * (P4(Tg) - P4(Ta)) + p.ha * (Tg - Ta), qb = p.kb * (P4(Tg) - P4(Tb)), qab = p.kab * (P4(Ta) - P4(Tb)) + p.Gab * (Ta - Tb);
    const d = [(P - q1 - qd - qa - qb) / p.Cg, (q1 - q2) / p.C1, (q2 - q3) / p.C2, (q3 - q4) / p.C3, (qa - qab) / (p.ma * cp(Ta)), (qb + qab) / (p.mb * cp(Tb)), (Tg - Ttc) / p.tau_tc];
    return x.map((v, i) => v + DT * d[i]);
  }
  function makePI(Pmax) {
    const o = { Kp: 10e3, Ti: 600, I: 0 };
    o.u = (sp, m) => { const e = sp - m, u = o.Kp * e + o.I, P = Math.min(Math.max(u, 0), Pmax); if (P === u || (P === Pmax && e < 0) || (P === 0 && e > 0)) o.I += (o.Kp * e * DT) / o.Ti; return P; };
    return o;
  }
  function gauss(seed) {
    let a = seed >>> 0, spare = null;
    const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return (sd) => { if (spare !== null) { const v = spare; spare = null; return v * sd; } const u1 = Math.max(u(), 1e-12), u2 = u(), r = Math.sqrt(-2 * Math.log(u1)); spare = r * Math.sin(2 * Math.PI * u2); return r * Math.cos(2 * Math.PI * u2) * sd; };
  }
  const steadyTwin = (p, T) => { const Tw = (p.Gw * T + p.Gl * TAMB) / (p.Gw + p.Gl); return [Tw, p.Gw * (T - Tw) + p.Gd * (T - TAMB)]; };
  function steadyPlant(p, T) {
    const G = [p.G1, p.G2, p.G3, p.G4], q = (T - TAMB) / G.reduce((s, g) => s + 1 / g, 0);
    const T1 = T - q / G[0], T2 = T1 - q / G[1], T3 = T2 - q / G[2];
    return [[T1, T2, T3], q + p.Gd * (T - TAMB)];
  }
  // small dense matrix helpers
  const zeros = (n, m) => Array.from({ length: n }, () => new Array(m).fill(0));
  const mul = (A, B) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
  const tr = (A) => A[0].map((_, j) => A.map((r) => r[j]));
  function inv(A) {
    const n = A.length, M = A.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      [M[i], M[p]] = [M[p], M[i]]; const d = M[i][i]; if (!d) return null;
      for (let c = 0; c < 2 * n; c++) M[i][c] /= d;
      for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i]; if (f) for (let c = 0; c < 2 * n; c++) M[r][c] -= f * M[i][c]; }
    }
    return M.map((r) => r.slice(n));
  }

  function production(plant, twin, o = {}) {
    const hours = o.hours ?? 6, augment = !!o.augment, Tsp = K(860), n = Math.round((hours * 3600) / DT);
    const [Tws, P0] = steadyPlant(plant, Tsp);
    let x = [Tsp - 60, ...Tws, TAMB, TAMB, Tsp - 30];
    const ctl = makePI(plant.Pmax); ctl.I = P0;
    const [Tw0] = steadyTwin(twin, Tsp);
    let xe = [Tsp - 60, Tw0, TAMB, TAMB, Tsp - 30]; if (augment) xe.push(twin.Gd);
    const nx = xe.length;
    let Pe = zeros(nx, nx); [25, 100, 100, 100, 4, 4].slice(0, nx).forEach((v, i) => (Pe[i][i] = v));
    const Qd = [0.05, 0.001, 0.01, 0.01, 0.01, o.qGd ?? 1e-2].slice(0, nx);
    const R = 1.0, rnd = gauss(o.seed ?? 11);
    const out = { t: [], Tb: [], Ta: [], Tbh: [], sd: [], Ttc: [], ym: [], innov: [], Gd: [], P: [] };
    for (let k = 0; k < n; k++) {
      const tk = k * DT, pl = o.GdStep && tk >= o.GdStep[0] ? Object.assign({}, plant, { Gd: o.GdStep[1] }) : plant;
      const ym = x[x.length - 1] + rnd(1.0), P = ctl.u(Tsp, ym);
      const S = Pe[4][4] + R, Kk = Pe.map((r) => r[4] / S), innov = ym - xe[4];
      xe = xe.map((v, i) => v + Kk[i] * innov);
      Pe = Pe.map((r, i) => r.map((v, j) => v - Kk[i] * Pe[4][j]));
      out.t.push(tk); out.Tb.push(x[5]); out.Ta.push(x[4]); out.Tbh.push(xe[3]); out.sd.push(Math.sqrt(Pe[3][3])); out.Ttc.push(x[6]); out.ym.push(ym); out.innov.push(innov); out.Gd.push(augment ? xe[5] : twin.Gd); out.P.push(P);
      const fm = (z) => { const mm = augment ? Object.assign({}, twin, { Gd: z[5] }) : twin; const s = step(z.slice(0, 5), P, mm); return augment ? [...s, z[5]] : s; };
      const f0 = fm(xe), F = zeros(nx, nx);
      for (let j = 0; j < nx; j++) { const hj = 1e-3 * Math.max(1, Math.abs(xe[j])), z = xe.slice(); z[j] += hj; const f1 = fm(z); for (let i = 0; i < nx; i++) F[i][j] = (f1[i] - f0[i]) / hj; }
      xe = f0;
      Pe = mul(mul(F, Pe), tr(F)); for (let i = 0; i < nx; i++) Pe[i][i] += Qd[i];
      x = plantStep(x, P, pl);
    }
    return out;
  }
  function firstHold(t, s, need, hold = 1800) { let run = 0; for (let i = 0; i < t.length; i++) { run = s[i] >= need ? run + DT : 0; if (run >= hold) return t[i]; } return NaN; }

  // ---- identifiability (commissioning run on the plant, Fisher information of the twin) ----
  function commissioning() {
    const n = Math.round((10 * 3600) / DT), ctl = makePI(PLANT.Pmax), U = new Float64Array(n);
    let x = new Array(7).fill(TAMB);
    for (let k = 0; k < n; k++) { const t = k * DT, sp = Math.min(TAMB + (5 / 60) * t, K(860)); const P = t >= 7 * 3600 ? 0 : ctl.u(sp, x[6]); U[k] = P; x = plantStep(x, P, PLANT); }
    return U;
  }
  function replay(p, U) { const X = []; let x = new Array(5).fill(TAMB); for (let k = 0; k < U.length; k++) { X.push(x); x = step(x, U[k], p); } return X; }
  let JAC = null;
  function jacobian() {
    if (JAC) return JAC;
    const U = commissioning(), cols = [];
    for (const nm of FIT) {
      const h = 1e-3, pp = Object.assign({}, TWIN0), pm = Object.assign({}, TWIN0);
      pp[nm] = TWIN0[nm] * Math.exp(h); pm[nm] = TWIN0[nm] * Math.exp(-h);
      const Xp = replay(pp, U), Xm = replay(pm, U);
      cols.push([4, 2, 3].map((i) => Xp.map((r, k) => (r[i] - Xm[k][i]) / (2 * h))));
    }
    JAC = { cols, n: U.length };
    return JAC;
  }
  function fimSE(seg, withLoad) {
    const { cols, n } = jacobian(), stride = 6, rows = [];
    const inSeg = (t) => (seg === "hold" ? t >= 3 * 3600 && t < 7 * 3600 : seg === "heat" ? t < 7 * 3600 : seg === "cool" ? t >= 7 * 3600 : true);
    const sensors = withLoad ? [0, 1, 2] : [0];
    for (const s of sensors) for (let k = 0; k < n; k += stride) if (inSeg(k * DT)) rows.push(cols.map((c) => c[s][k]));
    const F = mul(tr(rows), rows), Ci = inv(F);
    if (!Ci) return null;
    const se = Ci.map((r, i) => Math.sqrt(Math.abs(r[i])));
    return { se, corrWL: Ci[1][2] / (se[1] * se[2]), corrCL: Ci[0][2] / (se[0] * se[2]) };
  }

  const api = { production, firstHold, fimSE, TWIN0, PLANT, FIT_TC, FIT_LOAD, FIT_DENSE, SIGMA, K, C, gauss };
  if (typeof module !== "undefined") module.exports = api;
  if (typeof window !== "undefined") window.FurnaceTwin = api;
  if (typeof document === "undefined") return;

  const tok = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  function sizeCanvas(c, h) {
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth || 640;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = `12px ${tok("--font-sans")}`;
    return [ctx, w];
  }
  const kpis = (rows) => rows.map(([k, v]) => `<div class="ops-kpi"><div class="ops-label">${k}</div><div class="ops-kpi__value">${v}</div></div>`).join("");
  const raf = (fn) => { let id = 0; return () => { cancelAnimationFrame(id); id = requestAnimationFrame(fn); }; };
  const fmtMin = (s) => (isFinite(s) ? (s / 60).toFixed(0) + " min" : "not within 6 h");

  if ($("fur-temp")) {
    const good = Object.assign({}, TWIN0, FIT_LOAD), tcOnly = Object.assign({}, TWIN0, FIT_TC);
    const dense = Object.assign({}, PLANT, { Gab: 30, kab: SIGMA * 3 * 0.15, kb: SIGMA * 0.2 * 0.3, mb: 750 });
    const denseTwin = Object.assign({}, good, FIT_DENSE, { mb: 750 }), goodHot = Object.assign({}, good, { Gw: FIT_DENSE.Gw, Gl: FIT_DENSE.Gl });
    const CASES = {
      nominal: ["Hand-set nominal twin", PLANT, TWIN0, {}],
      wrong: ["Twin with a wrong lining", PLANT, Object.assign({}, TWIN0, { Cw: 2e6, Gw: 36, Gl: 90 }), {}],
      tconly: ["Twin fitted on the thermocouple only", PLANT, tcOnly, {}],
      loadtc: ["Twin fitted with load thermocouples", PLANT, good, {}],
      half: ["Half-mass charge, twin told the mass", Object.assign({}, PLANT, { ma: 250, mb: 250 }), Object.assign({}, good, { ma: 250, mb: 250 }), {}],
      dense: ["Denser new part family, twin from the old one", dense, good, {}],
      densefit: ["Denser family, twin re-identified on a trial", dense, denseTwin, {}],
      door: ["Door seal wear at 1 h, plain EKF", PLANT, good, { GdStep: [3600, 24] }],
      doorstale: ["Door seal wear, leak as an extra state, cold-start lining", PLANT, good, { GdStep: [3600, 24], augment: true }],
      doorhot: ["Door seal wear, leak as an extra state, lining refitted hot", PLANT, goodHot, { GdStep: [3600, 24], augment: true }],
    };
    let cur = "nominal", st = { rule: 150, kk: 2, tau: 60 };
    const SL = [["rule", "fur-rule", (v) => String(v)], ["kk", "fur-k", (v) => v.toFixed(1)], ["tau", "fur-tau", (v) => String(v)]];
    const setActive = (id) => document.querySelectorAll("[data-fur-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.furPreset === id ? "true" : "false"));
    let cache = { key: "", o: null };
    function compute() {
      const key = cur + "|" + st.tau;
      if (cache.key !== key) { const [, pl, tw, kw] = CASES[cur]; cache = { key, o: production(Object.assign({}, pl, { tau_tc: st.tau }), tw, kw) }; }
      return cache.o;
    }
    function drawTemp(o, ends) {
      const h = 280, [ctx, w] = sizeCanvas($("fur-temp"), h), pad = { l: 44, r: 12, t: 12, b: 34 }, iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
      const T0 = 0, T1 = 900, X = (t) => pad.l + (t / (6 * 3600)) * iw, Y = (Tc) => pad.t + ih - ((Math.max(T0, Math.min(T1, Tc)) - T0) / (T1 - T0)) * ih;
      ctx.strokeStyle = tok("--border"); ctx.lineWidth = 1; ctx.fillStyle = tok("--text-muted");
      for (let v = 0; v <= 900; v += 150) { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(pad.l + iw, Y(v)); ctx.stroke(); ctx.fillText(String(v), 6, Y(v) + 4); }
      for (let hh = 0; hh <= 6; hh++) ctx.fillText(hh + " h", Math.min(X(hh * 3600) - 6, w - 24), h - 18);
      ctx.fillText("°C · hours after charging", pad.l, h - 4);
      ctx.setLineDash([3, 3]); ctx.strokeStyle = tok("--warning"); ctx.beginPath(); ctx.moveTo(pad.l, Y(850)); ctx.lineTo(pad.l + iw, Y(850)); ctx.stroke(); ctx.setLineDash([]);
      // band
      ctx.fillStyle = tok("--accent-500"); ctx.globalAlpha = 0.15; ctx.beginPath();
      for (let i = 0; i < o.t.length; i += 3) ctx.lineTo(X(o.t[i]), Y(C(o.Tbh[i] + st.kk * o.sd[i])));
      for (let i = o.t.length - 1; i >= 0; i -= 3) ctx.lineTo(X(o.t[i]), Y(C(o.Tbh[i] - st.kk * o.sd[i])));
      ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
      const line = (arr, col, dash, wdt) => { ctx.strokeStyle = col; ctx.lineWidth = wdt; ctx.setLineDash(dash); ctx.beginPath(); for (let i = 0; i < o.t.length; i += 3) { const yv = Y(C(arr[i])); i ? ctx.lineTo(X(o.t[i]), yv) : ctx.moveTo(X(o.t[i]), yv); } ctx.stroke(); ctx.setLineDash([]); };
      line(o.Ttc, tok("--text-secondary"), [], 1.5);
      line(o.Tb, tok("--critical"), [6, 4], 2);
      line(o.Tbh, tok("--accent-500"), [], 2);
      const vline = (t, col, lab, row) => { if (!isFinite(t)) return; ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(t), pad.t); ctx.lineTo(X(t), pad.t + ih); ctx.stroke(); ctx.fillStyle = col; const tw = ctx.measureText(lab).width; ctx.fillText(lab, Math.min(Math.max(pad.l, X(t) - tw / 2), w - tw - 4), pad.t + ih - 8 - row * 14); };
      vline(ends.rule, tok("--text-muted"), "rule", 0); vline(ends.twin, tok("--accent-500"), "twin", 1); vline(ends.truth, tok("--critical"), "truly done", 2);
    }
    function drawInnov(o) {
      const h = 120, [ctx, w] = sizeCanvas($("fur-innov"), h), pad = { l: 44, r: 12, t: 10, b: 22 }, iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
      const X = (t) => pad.l + (t / (6 * 3600)) * iw, Y = (v) => pad.t + ih / 2 - (Math.max(-6, Math.min(6, v)) / 6) * (ih / 2);
      ctx.strokeStyle = tok("--border"); ctx.lineWidth = 1; [-4, 0, 4].forEach((v) => { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(pad.l + iw, Y(v)); ctx.stroke(); ctx.fillStyle = tok("--text-muted"); ctx.fillText((v > 0 ? "+" : "") + v, 14, Y(v) + 4); });
      ctx.strokeStyle = tok("--text-secondary"); ctx.lineWidth = 1; ctx.beginPath();
      for (let i = 0; i < o.t.length; i += 2) { const yv = Y(o.innov[i]); i ? ctx.lineTo(X(o.t[i]), yv) : ctx.moveTo(X(o.t[i]), yv); }
      ctx.stroke(); ctx.fillStyle = tok("--text-muted"); ctx.fillText("innovation: measured − predicted thermocouple, K", pad.l, h - 6);
    }
    function refresh() {
      const o = compute(), need = K(850);
      const truth = firstHold(o.t, o.Tb, need), twin = firstHold(o.t, o.Tbh.map((v, i) => v - st.kk * o.sd[i]), need), rule = st.rule * 60;
      drawTemp(o, { truth, twin, rule }); drawInnov(o);
      const late = o.t.map((t) => t >= 7200), rms = Math.sqrt(o.innov.filter((_, i) => late[i]).reduce((s, v) => s + v * v, 0) / late.filter(Boolean).length);
      const e1 = o.Tbh[360] - o.Tb[360];
      const under = (d) => (d < 0 ? "under-soak" : "over-soak");
      const gap = (d) => (Math.abs(d) < 0.5 ? "within 1 min of the truth" : `${Math.abs(d).toFixed(0)} min ${under(d)}`);
      const dTwin = (twin - truth) / 60, dRule = (rule - truth) / 60;
      const bad = !isFinite(twin) || dTwin < -1;
      const tag = bad ? ["ops-tag--critical", "twin would end the soak too early"] : dTwin > 10 ? ["ops-tag--warning", "twin is safe but slow"] : ["ops-tag--success", "twin close to the truth"];
      $("fur-readout").innerHTML = `<span class="ops-tag ${tag[0]}">${tag[1]}</span><span>${CASES[cur][0]}. The cold spot truly completes 30 min at ≥ 850 °C at <strong>${fmtMin(truth)}</strong>. The fixed rule ends at ${fmtMin(rule)} (${gap(dRule)}); the twin, requiring estimate − ${st.kk.toFixed(1)} σ ≥ 850 °C, ends at <strong>${fmtMin(twin)}</strong>${isFinite(twin) && isFinite(truth) ? ` (${gap(dTwin)})` : ""}. Cold-spot estimate error at 1 h: ${e1 >= 0 ? "+" : ""}${e1.toFixed(1)} K. Innovation RMS after 2 h: <strong>${rms.toFixed(2)} K</strong> (1.0 K is pure sensor noise).${CASES[cur][3].augment ? ` Estimated leak conductance at 6 h: ${o.Gd[o.Gd.length - 1].toFixed(1)} W/K (true 24).` : ""}</span>`;
      $("fur-kpis").innerHTML = kpis([["Truly done", fmtMin(truth)], ["Rule ends", fmtMin(rule)], ["Twin ends", fmtMin(twin)], ["Innovation RMS", rms.toFixed(2) + " K"]]);
    }
    const sched = raf(refresh);
    const sync = () => SL.forEach(([k, id, f]) => { $(id).value = st[k]; $(id + "-out").textContent = f(st[k]); });
    document.querySelectorAll("[data-fur-preset]").forEach((b) => b.addEventListener("click", () => { cur = b.dataset.furPreset; st = { rule: 150, kk: 2, tau: 60 }; setActive(cur); sync(); sched(); }));
    SL.forEach(([k, id, f]) => $(id).addEventListener("input", (e) => { st[k] = +e.target.value; $(id + "-out").textContent = f(st[k]); sched(); }));
    sync(); setActive("nominal");
    window.addEventListener("resize", sched);
    new MutationObserver(sched).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    sched();
  }

  if ($("fim-chart")) {
    let seg = "all", load = false;
    const LABELS = { Cw: "Lining capacity Cw", Gw: "Hot-face conductance Gw", Gl: "Lining loss Gl", ka: "Radiation to load ka", Gab: "Load-to-cold-spot Gab", tau_tc: "Thermocouple lag τtc" };
    const setActive = () => { document.querySelectorAll("[data-fim-seg]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.fimSeg === seg ? "true" : "false")); document.querySelectorAll("[data-fim-sens]").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.fimSens === "load") === load ? "true" : "false")); };
    function refresh() {
      const r = fimSE(seg, load), h = 230, [ctx, w] = sizeCanvas($("fim-chart"), h);
      const lab = w < 520 ? 58 : 170, pad = { l: lab, r: 60, t: 10, b: 30 }, iw = w - pad.l - pad.r, rowH = (h - pad.t - pad.b) / FIT.length;
      const X = (pct) => pad.l + ((Math.log10(Math.max(0.01, Math.min(1000, pct))) + 2) / 5) * iw;
      ctx.strokeStyle = tok("--border"); ctx.fillStyle = tok("--text-muted");
      [0.1, 1, 10, 100, 1000].forEach((v) => { ctx.beginPath(); ctx.moveTo(X(v), pad.t); ctx.lineTo(X(v), h - pad.b); ctx.stroke(); ctx.textAlign = "center"; ctx.fillText(v + "%", X(v), h - pad.b + 14); ctx.textAlign = "left"; });
      ctx.fillText(w < 520 ? "relative std. error, log scale" : "relative standard error, log scale (1 K noise, 1 sample/min)", w < 520 ? 6 : pad.l, h - 4);
      FIT.forEach((nm, i) => {
        const y = pad.t + i * rowH, pct = r ? 100 * r.se[i] : Infinity;
        ctx.fillStyle = tok("--text-secondary"); ctx.fillText(w < 520 ? nm : LABELS[nm], 6, y + rowH / 2 + 4);
        ctx.fillStyle = pct > 100 ? tok("--critical") : pct > 10 ? tok("--warning") : tok("--accent-500");
        ctx.fillRect(pad.l, y + 4, Math.max(2, X(pct) - pad.l), rowH - 8);
        ctx.fillStyle = tok("--text-primary"); ctx.fillText(pct > 999 ? ">999%" : pct.toFixed(1) + "%", Math.min(X(pct) + 4, w - 52), y + rowH / 2 + 4);
      });
      const weak = r ? FIT.filter((_, i) => r.se[i] > 0.1) : FIT;
      $("fim-readout").innerHTML = `<span class="ops-tag ${weak.length ? "ops-tag--warning" : "ops-tag--success"}">${weak.length ? weak.length + " weak parameter" + (weak.length > 1 ? "s" : "") : "all within 10%"}</span><span>${r ? `Correlation between the lining capacity and lining loss estimates: <strong>${r.corrCL.toFixed(2)}</strong>; between hot-face conductance and lining loss: ${r.corrWL.toFixed(2)}. ${weak.length ? "Above 10%: " + weak.join(", ") + "." : ""} These are local, best-case numbers for a model that is assumed correct.` : "The information matrix is singular for this choice."}</span>`;
    }
    const sched = raf(refresh);
    document.querySelectorAll("[data-fim-seg]").forEach((b) => b.addEventListener("click", () => { seg = b.dataset.fimSeg; setActive(); sched(); }));
    document.querySelectorAll("[data-fim-sens]").forEach((b) => b.addEventListener("click", () => { load = b.dataset.fimSens === "load"; setActive(); sched(); }));
    setActive();
    window.addEventListener("resize", sched);
    new MutationObserver(sched).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    sched();
  }
})();
