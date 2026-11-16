/* Hardness soft sensor for quench and temper: an EDUCATIONAL model, not a design tool.
   - DI from composition: ASTM A255 multiplying-factor equations (grain size 7, non-boron).
   - Cooling of a round bar: 1D radial conduction, implicit finite volumes, Biot number Bi = H·D
     (Grossmann H = h/2k). Each location is mapped to the Jominy distance with the same
     half-temperature time (ideal quenched end, semi-infinite bar: J² = 0.910 α t½).
   - Martensite fraction f = 1 / (1 + (J/J50)^m), with J50 the Jominy distance that matches the
     centre of an ideally quenched bar of diameter DI_eff = KCAL · DI_calc.
   - As-quenched hardness HRC = HN + (HM − HN) f; HM, HN, m and KCAL calibrated to the Jominy
     readings quoted in Tsao (2026) for the richer SAE 1038 heat.
   - Tempering: Hollomon–Jaffe P = T_K (20 + log10 t_h); HRC_t = Hq − (Hq − 10) φ(P), φ logistic,
     fitted to the paper's Table 2 (richer heat, 2 h tempers).
   - UTS ≈ 41.22·HRC − 237.5 MPa: a straight line through the same Table 2 (this steel only).
   - Case-depth part (carburising): Arrhenius D = D0 exp(-Q/RT) with the textbook D0, Q for carbon in
     austenite, the characteristic length sqrt(D t) from set-points vs sqrt(integral of D(T(t)) dt) from a
     furnace temperature trace, Harris's rule, and a one-point depth scale. Illustrative, not a recipe tool.
   Same model as hardness-soft-sensor-exercise.py. */
(function () {
  const N = 40, C_HJ = 20, G = 0.5 * Math.sqrt(0.90987 * 0.20145);
  const P_ = { KCAL: 1.2399, M: 4.2304, HN_PER_C: 63.304, HF: 10, PMID: 15.205, PW: 3.0456, UTS_A: 41.222, UTS_B: -237.49 };
  const HM = (C) => 42 + 40 * C;              // 56 HRC at 0.35 %C, 58 at 0.40 %C (Jominy quenched ends in the paper)
  const HN = (C) => P_.HN_PER_C * C;          // non-martensitic floor, about 25 HRC at 0.40 %C (fitted)

  function carbonFactor(C) {
    if (C <= 0.39) return 0.54 * C;
    if (C <= 0.55) return 0.171 + 0.001 * C + 0.265 * C * C;
    if (C <= 0.65) return 0.115 + 0.268 * C - 0.038 * C * C;
    if (C <= 0.75) return 0.143 + 0.2 * C;
    return 0.062 + 0.409 * C - 0.135 * C * C;
  }
  function factors(c) {
    const Mn = c.Mn || 0;
    return {
      C: carbonFactor(c.C), Mn: Mn <= 1.2 ? 3.3333 * Mn + 1 : 5.1 * Mn - 1.12, Si: 1 + 0.7 * (c.Si || 0),
      Ni: 1 + 0.363 * (c.Ni || 0), Cr: 1 + 2.16 * (c.Cr || 0), Mo: 1 + 3 * (c.Mo || 0), Cu: 1 + 0.365 * (c.Cu || 0), V: 1 + 1.73 * (c.V || 0),
    };
  }
  function DIin(c) { const f = factors(c); return Object.values(f).reduce((a, b) => a * b, 1); }
  const DImm = (c) => 25.4 * DIin(c);
  const HJ = (T, h) => (T + 273.15) * (C_HJ + Math.log10(h));

  function thomas(a, b, c, d) {
    const n = d.length, cp = new Float64Array(n), dp = new Float64Array(n), x = new Float64Array(n);
    cp[0] = c[0] / b[0]; dp[0] = d[0] / b[0];
    for (let i = 1; i < n; i++) { const m = b[i] - a[i] * cp[i - 1]; cp[i] = i < n - 1 ? c[i] / m : 0; dp[i] = (d[i] - a[i] * dp[i - 1]) / m; }
    x[n - 1] = dp[n - 1]; for (let i = n - 2; i >= 0; i--) x[i] = dp[i] - cp[i] * x[i + 1];
    return x;
  }
  /* Dimensionless half-temperature times Fo½ = α t½ / R² at nodes r/R = i/N. Bi = Infinity for an ideal quench. */
  const cache = new Map();
  function halfFo(Bi) {
    const key = Number.isFinite(Bi) ? Bi.toFixed(4) : "inf";
    if (cache.has(key)) return cache.get(key);
    const dr = 1 / N, V = new Float64Array(N + 1), A = new Float64Array(N);
    for (let i = 1; i < N; i++) V[i] = i * dr * dr;
    V[0] = dr * dr / 8; V[N] = (dr / 2) * (1 - dr / 4);
    for (let i = 0; i < N; i++) A[i] = (i + 0.5) * dr;
    let th = new Float64Array(N + 1).fill(1), t = 0, dt = 1e-6;
    const out = new Float64Array(N + 1).fill(NaN);
    while (Number.isNaN(out[0])) {
      const a = new Float64Array(N + 1), b = new Float64Array(N + 1), c = new Float64Array(N + 1), d = new Float64Array(N + 1);
      for (let i = 0; i <= N; i++) {
        b[i] = V[i] / dt; d[i] = V[i] / dt * th[i];
        if (i > 0) { a[i] = -A[i - 1] / dr; b[i] += A[i - 1] / dr; }
        if (i < N) { c[i] = -A[i] / dr; b[i] += A[i] / dr; }
      }
      if (!Number.isFinite(Bi)) { a[N] = 0; b[N] = 1; c[N] = 0; d[N] = 0; } else b[N] += Bi;
      const nw = thomas(a, b, c, d);
      for (let i = 0; i <= N; i++) if (Number.isNaN(out[i]) && nw[i] <= 0.5) out[i] = th[i] > 0.5 ? t + dt * (th[i] - 0.5) / (th[i] - nw[i]) : t;
      th = nw; t += dt; dt = Math.min(dt * 1.05, 2e-3);
    }
    cache.set(key, out);
    return out;
  }
  const martFrac = (J, J50) => 1 / (1 + Math.pow(Math.max(J, 1e-9) / J50, P_.M));
  const temper = (Hq, P) => Hq - (Hq - P_.HF) / (1 + Math.exp(-(P / 1000 - P_.PMID) / P_.PW));
  const uts = (hrc) => P_.UTS_A * hrc + P_.UTS_B;
  function J50of(c) { return P_.KCAL * DImm(c) * G; }
  function jominy(c, J) { const f = martFrac(J, J50of(c)); return HN(c.C) + (HM(c.C) - HN(c.C)) * f; }
  /* o: {chem, D (mm), H (in⁻¹), T (°C), hours} */
  function part(o) {
    const R = o.D / 2, Bi = (o.H / 25.4) * o.D, fo = halfFo(Bi), J50 = J50of(o.chem), P = HJ(o.T, o.hours);
    const hm = HM(o.chem.C), hn = HN(o.chem.C);
    const nodes = [];
    for (let i = N; i >= 0; i--) {                       // from surface (i = N) to core (i = 0)
      const J = R * Math.sqrt(0.90987 * fo[i]), f = martFrac(J, J50), Hq = hn + (hm - hn) * f;
      nodes.push({ depth: R * (1 - i / N), J, f, Hq, Ht: temper(Hq, P) });
    }
    const at = (i) => nodes[N - i];
    return { nodes, P, J50, DI: DImm(o.chem), DIeff: P_.KCAL * DImm(o.chem), Bi, surface: at(N), mid: at(N / 2), core: at(0) };
  }
  /* Critical diameter in a real quench: the largest bar whose centre reaches 50% martensite. */
  function criticalD(c, H) {
    let lo = 1, hi = 300;
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (part({ chem: c, D: mid, H, T: 20, hours: 1 }).core.f >= 0.5) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }
  /* A descriptor soft sensor fitted (least squares) to noise-free model outputs on a training
     domain: heats between the lean and rich SAE 1038 heats, bars 3–12 mm, H 0.3–0.7, 400–600 °C for 2 h. */
  const LEAN = { C: 0.35, Mn: 0.70, Si: 0.22 }, RICH = { C: 0.40, Mn: 0.87, Si: 0.23 };
  const feats = (DI, D, H, P) => [1, DI, D, H, P / 1000, (P / 1000) ** 2, DI * D / 100];
  let coef = null, trainDI = null;
  function solve(Ab, n) {  // Gaussian elimination on an augmented n×(n+1) matrix
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(Ab[r][i]) > Math.abs(Ab[p][i])) p = r;
      [Ab[i], Ab[p]] = [Ab[p], Ab[i]];
      for (let r = 0; r < n; r++) if (r !== i) { const q = Ab[r][i] / Ab[i][i]; for (let k = i; k <= n; k++) Ab[r][k] -= q * Ab[i][k]; }
    }
    return Ab.map((row, i) => row[n] / row[i]);
  }
  function train() {
    if (coef) return coef;
    const rows = [], ys = [];
    for (const s of [0, 0.25, 0.5, 0.75, 1]) {
      const chem = { C: LEAN.C + s * (RICH.C - LEAN.C), Mn: LEAN.Mn + s * (RICH.Mn - LEAN.Mn), Si: LEAN.Si + s * (RICH.Si - LEAN.Si) };
      for (const D of [3, 4.5, 6, 8, 10, 12]) for (const H of [0.3, 0.4, 0.5, 0.6, 0.7]) for (const T of [400, 450, 500, 550, 600]) {
        const p = part({ chem, D, H, T, hours: 2 });
        rows.push(feats(p.DI, D, H, p.P)); ys.push(p.core.Ht);
      }
    }
    const k = rows[0].length, Ab = Array.from({ length: k }, () => new Array(k + 1).fill(0));
    rows.forEach((x, n) => { for (let i = 0; i < k; i++) { for (let j = 0; j < k; j++) Ab[i][j] += x[i] * x[j]; Ab[i][k] += x[i] * ys[n]; } });
    coef = solve(Ab, k);
    trainDI = [DImm(LEAN), DImm(RICH)];
    return coef;
  }
  function softSensor(chem, D, H, T, hours) {
    const c = train(), p = part({ chem, D, H, T, hours });
    const pred = feats(p.DI, D, H, p.P).reduce((s, v, i) => s + v * c[i], 0);
    const inRange = p.DI >= trainDI[0] * 0.98 && p.DI <= trainDI[1] * 1.02 && D >= 3 && D <= 12 && H >= 0.3 && H <= 0.7 && p.P >= HJ(400, 2) - 1 && p.P <= HJ(600, 2) + 1;
    return { pred, truth: p.core.Ht, inRange, trainDI };
  }

  /* ---------- Case depth: set-point sqrt(Dt) vs sqrt(integral of D(T(t)) dt) ----------
     D0 = 2.3e-5 m2/s, Q = 148 kJ/mol: carbon in FCC iron, as tabulated in Callister's Table 5.2.
     The cascade paper uses D0 = 2.0e-5 with the same Q; both are checked in the practice script. */
  const R_GAS = 8.314, D0_C = 2.3e-5, Q_C = 148000, T_CUT = 800;
  const Dc = (Tc, D0 = D0_C, Q = Q_C) => D0 * Math.exp(-Q / (R_GAS * (Tc + 273.15)));
  /* o: {Tset °C, ramp °C/min from 20 °C, tBoost min, tDiff min, dB, dD (°C offsets of the real furnace from the
     set-point in boost / diffuse), cool min (linear fall to Tq after diffuse; 0 = none), Tq °C}.
     Returns segments [{name, t0, t1, Ta, Tb}] in minutes. */
  function furnaceTrace(o) {
    const T0 = 20, tr = (o.Tset - T0) / o.ramp, tq = o.Tq ?? 830, seg = [];
    let t = 0;
    seg.push({ name: "ramp", t0: t, t1: t + tr, Ta: T0, Tb: o.Tset }); t += tr;
    seg.push({ name: "boost", t0: t, t1: t + o.tBoost, Ta: o.Tset + o.dB, Tb: o.Tset + o.dB }); t += o.tBoost;
    seg.push({ name: "diffuse", t0: t, t1: t + o.tDiff, Ta: o.Tset + o.dD, Tb: o.Tset + o.dD }); t += o.tDiff;
    if (o.cool > 0) seg.push({ name: "cool", t0: t, t1: t + o.cool, Ta: o.Tset + o.dD, Tb: tq });
    return seg;
  }
  /* integral of D dt in m2 (time in seconds), only where T >= T_CUT, midpoint rule at 0.05 min */
  function integrateD(seg, D0 = D0_C, Q = Q_C) {
    const by = {}; let total = 0;
    for (const s of seg) {
      const n = Math.max(1, Math.round((s.t1 - s.t0) / 0.05)), dt = (s.t1 - s.t0) / n;
      let acc = 0;
      for (let i = 0; i < n; i++) { const T = s.Ta + (s.Tb - s.Ta) * (i + 0.5) / n; if (T >= T_CUT) acc += Dc(T, D0, Q) * dt * 60; }
      by[s.name] = acc; total += acc;
    }
    return { total, by };
  }
  const harris = (Tc, hours) => 25.4 * 31.6 * Math.sqrt(hours) / Math.pow(10, 6700 / (Tc * 1.8 + 32 + 459.67)); // total case, mm
  function caseDepthDemo(o) {
    const seg = furnaceTrace(o), I = integrateD(seg);
    const sp = Math.sqrt(Dc(o.Tset) * (o.tBoost + o.tDiff) * 60), tr = Math.sqrt(I.total);   // metres
    const k = 0.98 / Math.sqrt(Dc(950) * 142 * 60);   // mm per metre of sqrt(Dt): one-point scale, row 1 of the cascade paper's Table 2 (950 °C, 42 + 100 min, 0.98 mm)
    return { seg, I, sp, tr, ratio: tr / sp, depthSet: k * sp, depthTrace: k * tr, k, harris: harris(o.Tset, (o.tBoost + o.tDiff) / 60) };
  }
  const API = { Dc, furnaceTrace, integrateD, harris, caseDepthDemo, DIin, DImm, factors, HJ, halfFo, part, jominy, criticalD, temper, uts, softSensor, HM, HN, LEAN, RICH, params: P_ };
  if (typeof module !== "undefined") module.exports = API;
  if (typeof window === "undefined") return;
  window.HardnessSS = API;
  if (typeof document === "undefined" || !document.getElementById("hs-chart")) return;

  const E = window.EqChart;
  const PRESETS = {
    leanc:  { C: 0.35, Mn: 0.70, Si: 0.22, Cr: 0,    D: 6,  H: 0.5, T: 500, hours: 2 },
    richc:  { C: 0.40, Mn: 0.87, Si: 0.23, Cr: 0,    D: 6,  H: 0.5, T: 500, hours: 2 },
    coupon: { C: 0.40, Mn: 0.87, Si: 0.23, Cr: 0,    D: 3,  H: 0.5, T: 500, hours: 2 },
    part25: { C: 0.40, Mn: 0.87, Si: 0.23, Cr: 0,    D: 25, H: 0.5, T: 500, hours: 2 },
    water:  { C: 0.40, Mn: 0.87, Si: 0.23, Cr: 0,    D: 25, H: 1.0, T: 500, hours: 2 },
    tired:  { C: 0.40, Mn: 0.87, Si: 0.23, Cr: 0,    D: 6,  H: 0.3, T: 500, hours: 2 },
    eqP:    { C: 0.40, Mn: 0.87, Si: 0.23, Cr: 0,    D: 6,  H: 0.5, T: 525, hours: 0.46 },
    out:    { C: 0.40, Mn: 0.87, Si: 0.23, Cr: 0.25, D: 6,  H: 0.5, T: 500, hours: 2 },
  };
  const tl = (v) => Math.pow(10, v / 50 - 1);                 // slider 0..100 -> 0.1..10 h
  const itl = (h) => Math.round(50 * (Math.log10(h) + 1));
  E.widget({
    attr: "data-hs-preset", presets: PRESETS, def: "leanc",
    sliders: [
      { id: "hs-C", key: "C", fmt: (v) => v.toFixed(2) + " %C" },
      { id: "hs-Mn", key: "Mn", fmt: (v) => v.toFixed(2) + " %Mn" },
      { id: "hs-Cr", key: "Cr", fmt: (v) => v.toFixed(2) + " %Cr" },
      { id: "hs-D", key: "D", fmt: (v) => v + " mm" },
      { id: "hs-H", key: "H", fmt: (v) => "H " + v.toFixed(2) + " in⁻¹" },
      { id: "hs-T", key: "T", fmt: (v) => v + " °C" },
      { id: "hs-t", key: "hours", from: tl, to: itl, fmt: (v) => (v < 1 ? Math.round(v * 60) + " min" : v.toFixed(v < 10 ? 1 : 0) + " h") },
    ],
    run(s) {
      const chem = { C: s.C, Mn: s.Mn, Si: s.Si ?? 0.22, Cr: s.Cr };
      const p = part({ chem, D: s.D, H: s.H, T: s.T, hours: s.hours });
      const xs = p.nodes.map((n) => n.depth);
      E.plot(document.getElementById("hs-chart"), {
        ratio: 0.5, maxH: 320, xlabel: "depth below surface, mm (core at right)", ylabel: "hardness, HRC", xmin: 0, xmax: s.D / 2, ymin: 10, ymax: 62,
        hlines: [{ y: 0.9 * HM(s.C) + 0.1 * HN(s.C), label: "90% martensite (as quenched)", color: "--text-muted" }],
        series: [
          { x: xs, y: p.nodes.map((n) => n.Hq), color: "--chart-muted", width: 1.5, dash: [5, 4], label: "as quenched" },
          { x: xs, y: p.nodes.map((n) => n.Ht), color: "--accent-500", width: 2.5, label: "after temper" },
        ],
      });
      const J = Array.from({ length: 61 }, (_, i) => 1 + i * 0.4);
      E.plot(document.getElementById("hs-jominy"), {
        ratio: 0.4, maxH: 260, xlabel: "distance from quenched end, mm", ylabel: "Jominy hardness, HRC", xmin: 0, xmax: 25, ymin: 15, ymax: 62,
        series: [
          { x: J, y: J.map((j) => jominy(chem, j)), color: "--accent-500", width: 2.5, label: "this heat (model)" },
          { x: [1.5, 5, 9, 13], y: [58, 50, 32, 27], color: "--cat-2", points: true, r: 4, label: "paper, richer heat" },
          { x: [1.5, 3], y: [56, 50], color: "--chart-muted", points: true, r: 4, label: "paper, leaner heat" },
        ],
      });
      const ss = softSensor(chem, s.D, s.H, s.T, s.hours), err = ss.pred - ss.truth, cf = p.core.f;
      let kind, word, msg;
      if (!ss.inRange) { kind = "critical"; word = "Outside training range"; msg = `This heat or recipe lies outside what the soft sensor was fitted on (DI ${ss.trainDI[0].toFixed(1)}–${ss.trainDI[1].toFixed(1)} mm, 3–12 mm bars, H 0.3–0.7, 400–600 °C for 2 h). It predicts ${ss.pred.toFixed(1)} HRC at the core; the model says ${ss.truth.toFixed(1)}, an error of ${err >= 0 ? "+" : ""}${err.toFixed(1)} HRC. Measure before you trust it.`; }
      else if (cf < 0.9) { kind = "warning"; word = "Core not hardened through"; msg = `Only ${Math.round(cf * 100)}% martensite at the core, so the core misses the >90% martensite condition the paper's equation assumes. Hardness now depends on section size and quench, not just DI and tempering. Soft sensor: ${ss.pred.toFixed(1)} HRC vs model ${ss.truth.toFixed(1)}.`; }
      else { kind = "success"; word = "Through-hardened"; msg = `${Math.round(cf * 100)}% martensite even at the core, so DI and the tempering parameter carry most of the story. Soft sensor: ${ss.pred.toFixed(1)} HRC vs model ${ss.truth.toFixed(1)} at the core.`; }
      E.readout("hs-readout", kind, word, msg);
      E.kpis("hs-kpis", [
        ["DI (A255 calc)", p.DI.toFixed(1) + " mm", "effective " + p.DIeff.toFixed(1) + " mm in this model"],
        ["Core martensite", Math.round(cf * 100) + "%", "mid-radius " + Math.round(p.mid.f * 100) + "%"],
        ["Core after temper", p.core.Ht.toFixed(1) + " HRC", "surface " + p.surface.Ht.toFixed(1)],
        ["Tempering P", (p.P / 1000).toFixed(2) + " × 10³", "T(20 + log₁₀ t)"],
        ["Core UTS, approx", p.core.Ht >= 24 ? Math.round(uts(p.core.Ht) / 10) * 10 + " MPa" : "n/a", p.core.Ht >= 24 ? "paper's line, ±~100" : "below the paper's 24–58 HRC data"],
      ]);
    },
  });
  /* ---------- widget 2: case depth from a furnace trace ---------- */
  if (!document.getElementById("cs-chart")) return;
  const CS_BASE = { Tset: 950, tBoost: 42, tDiff: 100, dB: 0, dD: 0, cool: 0, ramp: 40 };
  const CS_PRESETS = {
    ideal:  { ...CS_BASE },
    ramp8:  { ...CS_BASE, ramp: 8 },
    ramp3:  { ...CS_BASE, ramp: 3 },
    sag:    { ...CS_BASE, dD: -12 },
    swing:  { ...CS_BASE, dB: 8, dD: -8 },
    cool30: { ...CS_BASE, cool: 30 },
    real:   { ...CS_BASE, ramp: 6, dB: -6, dD: -10, cool: 25 },
  };
  const sgn = (v, u) => (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v) + " " + u;
  E.widget({
    attr: "data-cs-preset", presets: CS_PRESETS, def: "ideal",
    sliders: [
      { id: "cs-T", key: "Tset", fmt: (v) => v + " °C" },
      { id: "cs-ramp", key: "ramp", fmt: (v) => v + " °C/min" },
      { id: "cs-diff", key: "tDiff", fmt: (v) => v + " min" },
      { id: "cs-dB", key: "dB", fmt: (v) => sgn(v, "°C") },
      { id: "cs-dD", key: "dD", fmt: (v) => sgn(v, "°C") },
      { id: "cs-cool", key: "cool", fmt: (v) => (v ? v + " min" : "none") },
    ],
    run(s) {
      const r = caseDepthDemo(s), seg = r.seg, tEnd = seg[seg.length - 1].t1;
      const ts = [], Tt = [], cum = [], cumSet = [];
      let acc = 0; const step = 0.5;
      const Tat = (t) => { const g = seg.find((q) => t >= q.t0 && t <= q.t1) || seg[seg.length - 1]; return g.Ta + (g.Tb - g.Ta) * (t - g.t0) / Math.max(1e-9, g.t1 - g.t0); };
      const tHold0 = seg[1].t0, tHold1 = seg[2].t1, Dset = Dc(s.Tset);
      for (let t = 0; t <= tEnd + 1e-9; t += step) {
        const T = Tat(t); ts.push(t); Tt.push(T);
        if (t > 0 && Tat(t - step / 2) >= T_CUT) acc += Dc(Tat(t - step / 2)) * step * 60;
        cum.push(Math.sqrt(acc) * 1e3);
        cumSet.push(Math.sqrt(Dset * Math.max(0, Math.min(t, tHold1) - tHold0) * 60) * 1e3);
      }
      E.plot(document.getElementById("cs-chart"), {
        ratio: 0.45, maxH: 300, xlabel: "time since furnace start, min", ylabel: "furnace temperature, °C", xmin: 0, xmax: Math.ceil(tEnd / 10) * 10, ymin: 0, ymax: 1000,
        hlines: [{ y: T_CUT, label: "800 °C: diffusion below this is ignored", color: "--text-muted" }],
        series: [
          { x: [0, seg[0].t1, tHold1], y: [20, s.Tset, s.Tset], color: "--chart-muted", width: 1.5, dash: [5, 4], label: "set-point recipe" },
          { x: ts, y: Tt, color: "--accent-500", width: 2.5, label: "actual trace" },
        ],
      });
      E.plot(document.getElementById("cs-cum"), {
        ratio: 0.4, maxH: 260, xlabel: "time since furnace start, min", ylabel: "diffusion length √(∫D dt), mm", xmin: 0, xmax: Math.ceil(tEnd / 10) * 10, ymin: 0,
        series: [
          { x: ts, y: cumSet, color: "--chart-muted", width: 1.5, dash: [5, 4], label: "set-point: √(D(T set)·t held)" },
          { x: ts, y: cum, color: "--accent-500", width: 2.5, label: "trace-integrated" },
        ],
      });
      const d = (r.ratio - 1) * 100, dd = r.depthTrace - r.depthSet, a = Math.abs(d);
      let kind, word, msg;
      if (a < 2) { kind = "success"; word = "Set-point is close"; msg = `The trace-integrated length is ${d >= 0 ? "+" : ""}${d.toFixed(1)}% from the set-point value. Depth shift about ${dd >= 0 ? "+" : "−"}${Math.abs(dd).toFixed(3)} mm, inside the ±0.05 mm tolerance the cascade paper quotes.`; }
      else if (Math.abs(dd) < 0.05) { kind = "warning"; word = "Set-point is off, but inside tolerance"; msg = `The trace gives ${d >= 0 ? "+" : ""}${d.toFixed(1)}% on the diffusion length, about ${dd >= 0 ? "+" : "−"}${Math.abs(dd).toFixed(3)} mm of depth. Small against ±0.05 mm, but it is a bias the set-point descriptor can't see and a regression would have to absorb.`; }
      else { kind = "critical"; word = "Set-point descriptor misleads"; msg = `The trace gives ${d >= 0 ? "+" : ""}${d.toFixed(1)}% on the diffusion length: about ${dd >= 0 ? "+" : "−"}${Math.abs(dd).toFixed(3)} mm of depth, beyond ±0.05 mm. A model fed set-points would predict ${r.depthSet.toFixed(2)} mm for a part that really got about ${r.depthTrace.toFixed(2)} mm.`; }
      E.readout("cs-readout", kind, word, msg);
      const share = (n) => (r.I.by[n] === undefined ? 0 : 100 * r.I.by[n] / r.I.total);
      E.kpis("cs-kpis", [
        ["Set-point √(Dt)", (r.sp * 1e3).toFixed(3) + " mm", "D(" + s.Tset + " °C) = " + (Dc(s.Tset) * 1e12).toFixed(2) + " × 10⁻¹² m²/s"],
        ["Trace √(∫D dt)", (r.tr * 1e3).toFixed(3) + " mm", (d >= 0 ? "+" : "") + d.toFixed(1) + "% vs set-point"],
        ["Depth, set-point input", r.depthSet.toFixed(3) + " mm", "one-point scale, paper's row 1 = 0.98"],
        ["Depth, trace input", r.depthTrace.toFixed(3) + " mm", (dd >= 0 ? "+" : "−") + Math.abs(dd).toFixed(3) + " mm"],
        ["Where it accrues", `ramp ${share("ramp").toFixed(0)}% · boost ${share("boost").toFixed(0)}% · diffuse ${share("diffuse").toFixed(0)}%` + (r.I.by.cool !== undefined ? ` · cool ${share("cool").toFixed(0)}%` : ""), "of ∫D dt, above 800 °C"],
        ["Harris, total case", r.harris.toFixed(2) + " mm", "at set-point, same hours; total ≠ effective depth"],
      ]);
    },
  });
})();
