/* Validating an equipment twin: educational widget. Mirrors assets/twin-validation-exercise.py.
   A hidden "plant" (batch furnace with a two-layer lining and an alloy basket, plus an oil-quench probe)
   produces synthetic measured reference runs with noise. Each twin variant is put through the ladder:
   L1 builds, L2 runs, L3 matches every measured signal inside bands set from measurement uncertainty,
   L4 hard-physics checks (long-hold power, cool-down time, a load-mass difference test, a probe cooling curve).
   All data are synthetic. Educational model only: not a pyrometry, quench-oil or control procedure. */
(function () {
  const SIGMA = 5.670374419e-8, K0 = 273.15, TA = 25, DT = 10, KP = 4000, TI = 600, PMAX = 150e3;
  const cp = (T) => 460 + 0.2 * T;
  const PLANT = { Cg: 3e5, Cw1: 1.2e6, Cw2: 2.8e6, Ggw: 400, G12: 60, G2a: 60, Gd: 8, krad: SIGMA * 4 * 0.5, hc: 40, tau: 60, mb: 250, cpx: 1 };
  const RUNS = { A: [16 * 3600, 24 * 3600, 1000, 11], B: [6 * 3600, 10 * 3600, 500, 23] };
  // fitted by the downloadable script (4 significant figures)
  const GOOD = Object.assign({}, PLANT, { Cg: 2.992e5, Cw1: 1.201e6, Cw2: 2.792e6, Ggw: 400.6, G12: 60.03, G2a: 60.04, krad: 1.134e-7 });
  const HEAT_ONLY = Object.assign({}, GOOD, { Cg: 2.999e5, Cw1: 1.21e6, Cw2: 2.8e6, Ggw: 398.7, G12: 57.34, G2a: 387.4 });
  const TWINS = {
    drawing: ["Lining from a drawing (backup layer 1.2 MJ/K, real 2.8)", Object.assign({}, GOOD, { Cw2: 1.2e6 })],
    insul: ["Insulation assumed twice as good (outer loss 30 W/K, real 60)", Object.assign({}, GOOD, { G2a: 30 })],
    heat: ["Lining fitted on the 4-hour heat-up only", HEAT_ONLY],
    fudge: ["Basket left out, steel heat capacity tuned ×1.25", Object.assign({}, GOOD, { mb: 0, cpx: 1.25 })],
    good: ["Fitted on the full run, basket weighed and added", GOOD],
  };
  const H_TRUE = [[25, 220], [250, 280], [330, 570], [420, 1470], [480, 1630], [560, 900], [645, 600], [705, 300], [900, 300]];
  const KNOTS = [100, 250, 350, 450, 550, 650, 750], H_KNOTS = [248.7, 274, 689.3, 1777, 1048, 470.6, 290.7], H_CONST = 510;
  const interp = (x, xs, ys) => { if (x <= xs[0]) return ys[0]; for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]); return ys[ys.length - 1]; };
  const QUENCH = {
    curve: ["h(T) curve identified from the probe (7 knots)", (Ts) => interp(Ts, KNOTS, H_KNOTS)],
    const: ["One constant h = 510 W/m²K, fitted to the whole curve", () => H_CONST],
  };

  const setpoint = (t) => Math.min(TA + (5 / 60) * t, 860);
  function furnace(p, run, Pext, mLoad) {
    const [tOff, tEnd, mRun] = RUNS[run], m = mLoad ?? mRun, n = Math.round(tEnd / DT) + 1;
    let Tg = TA, Tw1 = TA, Tw2 = TA, Tl = TA, Ttc = TA, I = 0;
    const o = { t: new Float64Array(n), tc: new Float64Array(n), P: new Float64Array(n), load: new Float64Array(n) };
    for (let i = 0; i < n; i++) {
      const t = i * DT; let P;
      if (Pext) P = Pext[i];
      else if (t >= tOff) P = 0;
      else { const e = setpoint(t) - Ttc, u = KP * e + I; P = Math.min(Math.max(u, 0), PMAX); if (u > 0 && u < PMAX) I += (KP / TI) * e * DT; }
      o.t[i] = t; o.tc[i] = Ttc; o.P[i] = P; o.load[i] = Tl;
      const Cl = (m * p.cpx + p.mb) * cp(Tl);
      const ql = p.krad * ((Tg + K0) ** 4 - (Tl + K0) ** 4) + p.hc * (Tg - Tl), qw = p.Ggw * (Tg - Tw1), q12 = p.G12 * (Tw1 - Tw2);
      const dg = (P - qw - p.Gd * (Tg - TA) - ql) / p.Cg;
      Tw1 += (DT * (qw - q12)) / p.Cw1; Tw2 += (DT * (q12 - p.G2a * (Tw2 - TA))) / p.Cw2;
      Tg += DT * dg; Tl += (DT * ql) / Cl; Ttc += (DT * (Tg - Ttc)) / p.tau;
    }
    return o;
  }
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0; t = (t ^ (t + (Math.imul(t ^ (t >>> 7), t | 61) >>> 0))) >>> 0; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => { const u1 = Math.max(u(), 1e-12), u2 = u(); return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); };
  }
  function measureFurnace(run) {
    const o = furnace(PLANT, run), g = rng(RUNS[run][3]);
    for (let i = 0; i < o.t.length; i++) { o.tc[i] += 0.5 * g(); o.P[i] = Math.max(0, o.P[i] * (1 + 0.003 * g())); o.load[i] += 0.5 * g(); }
    return o;
  }
  // bands from measurement uncertainty
  const uTemp = (T, rate, ut) => { const tol = Math.max(1.1, 0.004 * Math.abs(T)); return Math.sqrt((tol / Math.sqrt(3)) ** 2 + 0.25 + (rate * ut) ** 2); };
  const uPower = (P) => (0.01 * Math.abs(P) + 200) / Math.sqrt(3);
  function gradAbs(y, t) { const n = y.length, g = new Float64Array(n); for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); g[i] = Math.abs((y[b] - y[a]) / (t[b] - t[a])); } return g; }
  function smooth(x, w) { // numpy convolve(..., "same") with a box of odd width w
    const n = x.length, h = (w - 1) / 2, o = new Float64Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let j = i - h; j <= i + h; j++) if (j >= 0 && j < n) s += x[j]; o[i] = s / w; }
    return o;
  }
  function movmean(x, w = 60) { const n = x.length, o = new Float64Array(n).fill(NaN); let s = 0; for (let i = 0; i < n; i++) { s += x[i]; if (i >= w) s -= x[i - w]; if (i >= w - 1) o[i] = s / w; } return o; }
  const MEAS = {}, BANDS = {};
  function meas(run) {
    if (!MEAS[run]) {
      const m = measureFurnace(run); MEAS[run] = m;
      const rtc = smooth(gradAbs(m.tc, m.t), 31), rl = smooth(gradAbs(m.load, m.t), 31), Pm = movmean(m.P);
      BANDS[run] = { tc: m.tc.map((T, i) => uTemp(T, rtc[i], 10)), load: m.load.map((T, i) => uTemp(T, rl[i], 10)), Pm, P: Pm.map((P) => uPower(P)) };
    }
    return MEAS[run];
  }
  function phaseOf(run, t) { const tOff = RUNS[run][0]; return t < 4 * 3600 ? "heat-up" : t < tOff ? "hold" : t >= tOff + 600 ? "cool-down" : null; }
  function judgeFurnace(tw, run, mode, k, setpointOnly) {
    const m = meas(run), b = BANDS[run], o = furnace(tw, run, mode === "open" ? m.P : null), Po = movmean(o.P), tOff = RUNS[run][0];
    const acc = {};
    const add = (ph, sig, err, band) => { const key = ph + "|" + sig; const a = acc[key] || (acc[key] = { ph, sig, n: 0, inside: 0, worst: 0 }); a.n++; if (Math.abs(err) <= band) a.inside++; a.worst = Math.max(a.worst, Math.abs(err)); };
    for (let i = 0; i < m.t.length; i++) {
      const ph = phaseOf(run, m.t[i]); if (!ph || (setpointOnly && ph === "cool-down")) continue;
      add(ph, "control TC", o.tc[i] - m.tc[i], k * b.tc[i]);
      if (setpointOnly) continue;
      add(ph, "load TC", o.load[i] - m.load[i], k * b.load[i]);
      if (isFinite(b.Pm[i]) && m.t[i] < tOff) add(ph, "power", Po[i] - b.Pm[i], k * b.P[i]);
    }
    const rows = Object.values(acc).map((a) => Object.assign(a, { share: a.inside / a.n, ok: a.inside / a.n >= 0.95 }));
    return { rows, o, Po, pass: rows.every((r) => r.ok) };
  }
  // L4 hard-physics checks (closed loop, both runs)
  const coolTime = (o, run) => { const tOff = RUNS[run][0]; for (let i = 1; i < o.t.length; i++) if (o.t[i] >= tOff && o.tc[i] < 700) { const f = (o.tc[i - 1] - 700) / (o.tc[i - 1] - o.tc[i]); return (o.t[i - 1] + f * DT - tOff) / 60; } return NaN; };
  const energy6 = (o) => { let s = 0; const n = Math.round((6 * 3600) / DT); for (let i = 0; i < n; i++) s += o.P[i]; return (s * DT) / 3.6e6; };
  const p16 = (o) => { const i = Math.round(RUNS.A[0] / DT) - 1; let s = 0; for (let j = i - 59; j <= i; j++) s += o.P[j]; return s / 60; };
  const REF = {};
  function reference() {
    if (REF.done) return REF;
    const A = meas("A"), B = meas("B"); REF.P16 = p16(A); REF.cool = coolTime(A, "A"); REF.dE = energy6(A) - energy6(B);
    let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
    for (let i = 0; i < A.t.length; i++) if (A.t[i] >= RUNS.A[0] && Math.abs(A.tc[i] - 700) < 20) { const x = A.t[i] / 60, y = A.tc[i]; sx += x; sy += y; sxx += x * x; sxy += x * y; n++; }
    REF.rate700 = Math.abs((n * sxy - sx * sy) / (n * sxx - sx * sx));
    REF.tolP = 2 * uPower(REF.P16); REF.tolT = (2 * uTemp(700, 0, 0)) / REF.rate700;
    const dEideal = (500 * (460 * 835 + 0.1 * (860 ** 2 - 25 ** 2))) / 3.6e6; REF.tolE = 2 * Math.hypot((0.01 / Math.sqrt(3)) * REF.dE, 0.005 * dEideal);
    REF.done = true; return REF;
  }
  function hardFurnace(tw) {
    const r = reference(), A = furnace(tw, "A"), B = furnace(tw, "B");
    const P = p16(A), c = coolTime(A, "A"), dE = energy6(A) - energy6(B);
    return [
      { name: "Long-hold power at 16 h (lining losses)", twin: (P / 1e3).toFixed(2) + " kW", meas: (r.P16 / 1e3).toFixed(2) + " kW", tol: "±" + (r.tolP / 1e3).toFixed(2) + " kW", ok: Math.abs(P - r.P16) <= r.tolP },
      { name: "Cool-down 860 → 700 °C (lining mass)", twin: c.toFixed(1) + " min", meas: r.cool.toFixed(1) + " min", tol: "±" + r.tolT.toFixed(1) + " min", ok: Math.abs(c - r.cool) <= r.tolT },
      { name: "Energy, full minus half load (load mass)", twin: dE.toFixed(1) + " kWh", meas: r.dE.toFixed(1) + " kWh", tol: "±" + r.tolE.toFixed(2) + " kWh", ok: Math.abs(dE - r.dE) <= r.tolE },
    ];
  }
  // quench probe
  const RP = 0.00625, RHO = 8470, CPP = 500, KPR = 20, TOIL = 60, NQ = 12, DTQ = 0.01, TQ = 80;
  function probe(hf) {
    const dr = RP / NQ, V = [], Ain = [];
    for (let i = 0; i < NQ; i++) { const rf = (i + 1) * dr; V.push(Math.PI * (rf * rf - (rf - dr) * (rf - dr))); if (i < NQ - 1) Ain.push((2 * Math.PI * rf * KPR) / dr); }
    let T = new Array(NQ).fill(850); const t = [], Tc = [], steps = Math.round(TQ / DTQ);
    for (let s = 0; s <= steps; s++) {
      if (s % 10 === 0) { t.push(s * DTQ); Tc.push(T[0]); }
      const q = new Array(NQ).fill(0);
      for (let i = 0; i < NQ - 1; i++) { const c = Ain[i] * (T[i + 1] - T[i]); q[i] += c; q[i + 1] -= c; }
      q[NQ - 1] -= 2 * Math.PI * RP * hf(T[NQ - 1]) * (T[NQ - 1] - TOIL);
      T = T.map((v, i) => v + (DTQ * q[i]) / (RHO * CPP * V[i]));
    }
    return { t, T: Tc };
  }
  function probeMetrics(c) {
    const rate = [], Tm = [], tm = []; let im = 0;
    for (let i = 0; i + 10 < c.t.length; i++) { rate.push(-(c.T[i + 10] - c.T[i]) / (c.t[i + 10] - c.t[i])); Tm.push(0.5 * (c.T[i + 10] + c.T[i])); tm.push(0.5 * (c.t[i + 10] + c.t[i])); if (rate[i] > rate[im]) im = i; }
    let t400 = NaN; for (let i = 1; i < c.T.length; i++) if (c.T[i] < 400) { t400 = c.t[i - 1] + ((c.T[i - 1] - 400) / (c.T[i - 1] - c.T[i])) * (c.t[i] - c.t[i - 1]); break; }
    return { maxRate: rate[im], Tmax: Tm[im], t400, rate, tm };
  }
  let PROBE = null;
  function probeRef() {
    if (PROBE) return PROBE;
    const c = probe((Ts) => interp(Ts, H_TRUE.map((r) => r[0]), H_TRUE.map((r) => r[1]))), g = rng(37);
    c.T = c.T.map((v) => v + 0.5 * g());
    const m = probeMetrics(c), u = c.t.map((t, i) => uTemp(c.T[i], Math.abs(interp(t, m.tm, m.rate)), 0.05));
    PROBE = { c, m, u }; return PROBE;
  }
  const QCACHE = {};
  function judgeProbe(qkey, k) {
    const ref = probeRef(), c = QCACHE[qkey] || (QCACHE[qkey] = probe(QUENCH[qkey][1])), m = probeMetrics(c);
    let inside = 0, worst = 0;
    c.T.forEach((v, i) => { const e = Math.abs(v - ref.c.T[i]); if (e <= k * ref.u[i]) inside++; worst = Math.max(worst, e); });
    const share = inside / c.T.length, metricsOk = Math.abs(m.maxRate - ref.m.maxRate) <= 3 && Math.abs(m.Tmax - ref.m.Tmax) <= 15 && Math.abs(m.t400 - ref.m.t400) <= 1;
    return { c, m, share, worst, ok: share >= 0.95 && metricsOk, curveOk: share >= 0.95, metricsOk };
  }

  const api = { furnace, measureFurnace, judgeFurnace, hardFurnace, reference, probe, probeMetrics, probeRef, judgeProbe, uTemp, uPower, PLANT, GOOD, TWINS, QUENCH, RUNS };
  if (typeof module !== "undefined") module.exports = api;
  if (typeof window !== "undefined") window.TwinValidation = api;
  if (typeof document === "undefined") return;

  const tok = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  if (!$("tv-chart")) return;
  function sizeCanvas(c, h) {
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth || 640;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = `12px ${tok("--font-sans")}`;
    return [ctx, w];
  }
  const kpis = (rows) => rows.map(([k, v]) => `<div class="ops-kpi"><div class="ops-label">${k}</div><div class="ops-kpi__value">${v}</div></div>`).join("");
  const raf = (fn) => { let id = 0; return () => { cancelAnimationFrame(id); id = requestAnimationFrame(fn); }; };
  const tag = (ok, yes, no) => `<span class="ops-tag ${ok ? "ops-tag--success" : "ops-tag--critical"}">${ok ? yes : no}</span>`;

  const PRESETS = {
    p1: { twin: "drawing", q: "curve", run: "B", mode: "closed", judge: "sp", sig: "tc", note: "Judged on set-point tracking alone, the twin with the wrong backup-layer mass passes: the controller makes both furnaces follow the same ramp and hold, so the control thermocouple can hardly disagree. That is all 'it runs, and it tracks' proves." },
    p2: { twin: "drawing", q: "curve", run: "B", mode: "closed", judge: "all", sig: "tc", note: "Same twin, every signal. The hold power is off by up to 5.2 kW and the cool-down misses by up to 38.7 K. The error was always there; the controller had moved it from temperature into power." },
    p3: { twin: "insul", q: "curve", run: "A", mode: "closed", judge: "all", sig: "P", note: "A wrong steady state. Temperatures track, but the twin needs less power to hold 860 °C because it thinks the insulation is better: 3.5 kW low by the end of the 16-hour hold, and the true steady-state gap is 7.2 kW. On the 6-hour run B the backup layer never heats through, so most of this stays hidden." },
    p4: { twin: "insul", q: "curve", run: "A", mode: "open", judge: "all", sig: "tc", note: "Same twin, replayed on the measured power instead of its own controller. Now nothing hides the error: the twin's furnace runs up to 26.6 K too hot in the hold. Open-loop replay turns a power error back into a temperature error." },
    p5: { twin: "heat", q: "curve", run: "A", mode: "closed", judge: "all", sig: "tc", note: "Fitted on the 4-hour heat-up only, this twin matches that part to 0.513 K RMS, exactly as well as the right lining does. It then needs 10.4 kW too much power to hold and cools 124 K too fast. A heat-up cannot see the outer lining." },
    p6: { twin: "fudge", q: "curve", run: "A", mode: "closed", judge: "all", sig: "load", note: "The 250 kg basket was left out, and the steel's heat capacity was tuned up by 25% until the commissioning run matched. On that run it is indistinguishable from the right twin: every signal, every phase, inside the band." },
    p7: { twin: "fudge", q: "curve", run: "B", mode: "closed", judge: "all", sig: "load", note: "The same tuned twin on the held-out half-load run. The tuned heat capacity scales with the load, the basket doesn't, so the twin now has 625 kg-equivalent where the furnace has 750. The load thermocouple misses by up to 44.7 K in the heat-up." },
    p8: { twin: "good", q: "curve", run: "B", mode: "closed", judge: "all", sig: "load", note: "The fix in the DatProForge style: put the missing mechanism in as physics (weigh the basket, add its mass) instead of a factor. The twin passes the held-out run and every hard-physics check." },
    p9: { twin: "good", q: "const", run: "probe", mode: "closed", judge: "all", sig: "probe", note: "Quench twin with one constant heat-transfer coefficient, fitted to the whole probe curve. It gets the vapour stage too fast and the boiling stage far too slow: the peak cooling rate is 27 K/s at 799 °C, against 47 K/s at 528 °C measured." },
    p10: { twin: "good", q: "curve", run: "probe", mode: "closed", judge: "all", sig: "probe", note: "An h(T) curve with seven knots, identified from the probe: 98% of the curve inside the band, peak rate within 1 K/s and 15 °C. Valid for this oil, this temperature and this agitation; a lab probe says nothing about the tank's agitation." },
  };
  let st = Object.assign({ k: 2, preset: "p1" }, PRESETS.p1);
  const groups = [["data-tv-preset", "preset"], ["data-tv-twin", "twin"], ["data-tv-q", "q"], ["data-tv-run", "run"], ["data-tv-mode", "mode"], ["data-tv-judge", "judge"]];
  function syncChips() {
    groups.forEach(([attr, key]) => document.querySelectorAll(`[${attr}]`).forEach((b) => b.setAttribute("aria-pressed", b.getAttribute(attr) === String(st[key]) ? "true" : "false")));
    const isProbe = st.run === "probe";
    document.querySelectorAll("[data-tv-furnace-only]").forEach((el) => { el.hidden = isProbe; });
    document.querySelectorAll("[data-tv-sig]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tvSig === st.sig ? "true" : "false"));
    $("tv-k").value = st.k; $("tv-k-out").textContent = st.k.toFixed(1);
  }
  function axes(ctx, w, h, pad, xmax, ymax, yStep, xStep, xUnit, yLabel) {
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b, X = (x) => pad.l + (x / xmax) * iw, Y = (y) => pad.t + ih - (Math.max(0, Math.min(ymax, y)) / ymax) * ih;
    ctx.strokeStyle = tok("--border"); ctx.lineWidth = 1; ctx.fillStyle = tok("--text-muted");
    for (let v = 0; v <= ymax + 1e-9; v += yStep) { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(pad.l + iw, Y(v)); ctx.stroke(); ctx.fillText(String(v), 4, Y(v) + 4); }
    for (let v = 0; v <= xmax + 1e-9; v += xStep) { const lab = v + xUnit, tw = ctx.measureText(lab).width; ctx.fillText(lab, Math.min(Math.max(pad.l, X(v) - tw / 2), w - tw - 2), h - pad.b + 14); }
    ctx.fillText(yLabel, pad.l, h - 4);
    return { X, Y, iw, ih };
  }
  function drawSeries(ctx, X, Y, t, ref, band, twin, k, judged, stride) {
    ctx.fillStyle = tok("--text-muted"); ctx.globalAlpha = 0.18; ctx.beginPath();
    for (let i = 0; i < t.length; i += stride) if (isFinite(ref[i])) ctx.lineTo(X(t[i]), Y(ref[i] + k * band[i]));
    for (let i = t.length - 1; i >= 0; i -= stride) if (isFinite(ref[i])) ctx.lineTo(X(t[i]), Y(ref[i] - k * band[i]));
    ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    const line = (arr, col, wdt, dash) => { ctx.strokeStyle = col; ctx.lineWidth = wdt; ctx.setLineDash(dash); ctx.beginPath(); let on = false; for (let i = 0; i < t.length; i += stride) { if (!isFinite(arr[i])) { on = false; continue; } on ? ctx.lineTo(X(t[i]), Y(arr[i])) : ctx.moveTo(X(t[i]), Y(arr[i])); on = true; } ctx.stroke(); ctx.setLineDash([]); };
    line(ref, tok("--text-secondary"), 1.5, []);
    line(twin, tok("--accent-500"), 2, [6, 3]);
    // out-of-band marks along the bottom
    ctx.fillStyle = tok("--critical");
    for (let i = 0; i < t.length; i += stride) if (judged(i) && isFinite(ref[i]) && Math.abs(twin[i] - ref[i]) > k * band[i]) ctx.fillRect(X(t[i]) - 1, Y(0) - 6, 2, 6);
  }
  function refresh() {
    const isProbe = st.run === "probe", w0 = $("tv-chart").clientWidth || 640, h = w0 < 520 ? 240 : 290;
    const [ctx, w] = sizeCanvas($("tv-chart"), h), pad = { l: 40, r: 10, t: 12, b: 34 };
    let l3html, l3ok, plotNote, kp;
    if (isProbe) {
      const ref = probeRef(), j = judgeProbe(st.q, st.k);
      const { X, Y } = axes(ctx, w, h, pad, 80, 900, 150, 20, " s", "Probe centre, °C · seconds after immersion");
      drawSeries(ctx, X, Y, ref.c.t, ref.c.T, ref.u, j.c.T, st.k, () => true, 2);
      l3ok = j.curveOk;
      l3html = `${tag(j.curveOk, "pass", "fail")} Probe cooling curve: ${(100 * j.share).toFixed(1)}% inside the band, worst ${j.worst.toFixed(1)} K.`;
      plotNote = "Grey: measured probe (synthetic). Blue dashed: quench twin. Shaded: ±k·u band, widest where the probe cools fastest because a 0.05 s timing error matters most there. Red ticks: outside the band.";
      kp = [["Curve inside band", (100 * j.share).toFixed(0) + "%"], ["Peak rate, twin", j.m.maxRate.toFixed(1) + " K/s"], ["Peak rate, measured", ref.m.maxRate.toFixed(1) + " K/s"], ["400 °C reached", j.m.t400.toFixed(1) + " s"]];
    } else {
      const run = st.run, m = meas(run), b = BANDS[run], tw = TWINS[st.twin][1], J = judgeFurnace(tw, run, st.mode, st.k, st.judge === "sp");
      const hours = RUNS[run][1] / 3600, tH = Array.from(m.t, (t) => t / 3600), tOff = RUNS[run][0];
      const judged = (i) => { const ph = phaseOf(run, m.t[i]); return ph && !(st.judge === "sp" && ph === "cool-down") && !(st.judge === "sp" && st.sig !== "tc") && !(st.sig === "P" && m.t[i] >= tOff); };
      let A;
      if (st.sig === "P") { A = axes(ctx, w, h, pad, hours, 160, 40, hours > 12 ? 4 : 2, " h", "Power, 10-min mean, kW · hours"); drawSeries(ctx, A.X, A.Y, tH, Array.from(b.Pm, (v) => v / 1e3), Array.from(b.P, (v) => v / 1e3), Array.from(J.Po, (v) => v / 1e3), st.k, judged, 3); }
      else { const ref = st.sig === "tc" ? m.tc : m.load, bd = st.sig === "tc" ? b.tc : b.load, twv = st.sig === "tc" ? J.o.tc : J.o.load; A = axes(ctx, w, h, pad, hours, 900, 150, hours > 12 ? 4 : 2, " h", (st.sig === "tc" ? "Control thermocouple" : "Load thermocouple") + ", °C · hours"); drawSeries(ctx, A.X, A.Y, tH, ref, bd, twv, st.k, judged, 3); }
      ctx.setLineDash([3, 3]); ctx.strokeStyle = tok("--text-muted"); [4, tOff / 3600].forEach((x) => { ctx.beginPath(); ctx.moveTo(A.X(x), pad.t); ctx.lineTo(A.X(x), pad.t + A.ih); ctx.stroke(); }); ctx.setLineDash([]);
      ctx.fillStyle = tok("--text-muted"); ctx.fillText("power off", Math.min(A.X(tOff / 3600) + 4, w - 64), pad.t + 12);
      if (st.judge === "sp") { ctx.globalAlpha = 0.08; ctx.fillStyle = tok("--text-primary"); ctx.fillRect(A.X(tOff / 3600), pad.t, A.X(hours) - A.X(tOff / 3600), A.ih); ctx.globalAlpha = 1; ctx.fillStyle = tok("--text-muted"); ctx.fillText("not judged", Math.min(A.X(tOff / 3600) + 4, w - 64), pad.t + 28); }
      l3ok = J.pass;
      const bad = J.rows.filter((r) => !r.ok);
      l3html = `${tag(J.pass, "pass", "fail")} Run ${run}, ${st.mode === "open" ? "replayed on measured power" : "own controller, same set-point"}, ${st.judge === "sp" ? "set-point tracking only" : "every signal"}: ${J.rows.length - bad.length} of ${J.rows.length} signal-phase checks inside the band.${bad.length ? " Failing: " + bad.map((r) => `${r.ph} ${r.sig} (${(100 * r.share).toFixed(0)}% inside, worst ${r.sig === "power" ? (r.worst / 1e3).toFixed(1) + " kW" : r.worst.toFixed(1) + " K"})`).join("; ") + "." : ""}`;
      plotNote = "Grey: measured reference run (synthetic). Blue dashed: twin. Shaded: ±k·u band from measurement uncertainty. Red ticks: judged samples outside the band. Dashed lines: end of heat-up phase (4 h) and power off.";
      const sigRow = J.rows.filter((r) => r.sig === (st.sig === "tc" ? "control TC" : st.sig === "load" ? "load TC" : "power"));
      const share = sigRow.length ? sigRow.reduce((s, r) => s + r.inside, 0) / sigRow.reduce((s, r) => s + r.n, 0) : NaN, worst = sigRow.reduce((s, r) => Math.max(s, r.worst), 0);
      kp = [["Plotted signal inside band", isFinite(share) ? (100 * share).toFixed(0) + "%" : "not judged"], ["Worst miss", isFinite(share) ? (st.sig === "P" ? (worst / 1e3).toFixed(1) + " kW" : worst.toFixed(1) + " K") : "–"], ["Checks passed (L3)", `${J.rows.filter((r) => r.ok).length} / ${J.rows.length}`]];
    }
    const hf = hardFurnace(TWINS[st.twin][1]), hq = judgeProbe(st.q, st.k), ref = probeRef();
    const l4 = hf.map((c) => `<li>${tag(c.ok, "ok", "fail")} ${c.name}: twin ${c.twin}, measured ${c.meas} (${c.tol})</li>`).join("") +
      `<li>${tag(hq.ok, "ok", "fail")} Quench probe: peak ${hq.m.maxRate.toFixed(1)} K/s at ${hq.m.Tmax.toFixed(0)} °C, 400 °C at ${hq.m.t400.toFixed(1)} s; measured ${ref.m.maxRate.toFixed(1)} K/s at ${ref.m.Tmax.toFixed(0)} °C, ${ref.m.t400.toFixed(1)} s (±3 K/s, ±15 °C, ±1 s; curve ${(100 * hq.share).toFixed(0)}% in band)</li>`;
    const l4ok = hf.every((c) => c.ok) && hq.ok, P = PRESETS[st.preset];
    $("tv-readout").innerHTML = `<div class="lesson-prose" style="width:100%"><p><strong>Twin:</strong> ${TWINS[st.twin][0]}; quench: ${QUENCH[st.q][0]}.</p>
      <ul><li>${tag(true, "pass", "fail")} <strong>L1 builds:</strong> every parameter present, positive, in SI units.</li>
      <li>${tag(true, "pass", "fail")} <strong>L2 runs:</strong> finishes, stays finite, settles in the hold.</li>
      <li><strong>L3 matches reference runs:</strong> ${l3html}</li>
      <li>${tag(l4ok, "pass", "fail")} <strong>L4 hard physics</strong> (its own tests, closed loop on runs A and B, plus the probe):<ul>${l4}</ul></li></ul>
      ${P && st.preset !== "custom" ? `<p>${P.note}</p>` : ""}<p class="ops-meta">${plotNote}</p></div>`;
    $("tv-kpis").innerHTML = kpis(kp.concat([["Ladder", l3ok && l4ok ? "all four levels" : !l3ok ? "stops at L2" : "stops at L3"]]));
  }
  const sched = raf(refresh);
  document.querySelectorAll("[data-tv-preset]").forEach((btn) => btn.addEventListener("click", () => { st = Object.assign({ k: 2, preset: btn.dataset.tvPreset }, PRESETS[btn.dataset.tvPreset]); syncChips(); sched(); }));
  groups.slice(1).forEach(([attr, key]) => document.querySelectorAll(`[${attr}]`).forEach((btn) => btn.addEventListener("click", () => {
    st[key] = btn.getAttribute(attr); st.preset = "custom";
    if (key === "run" && st.run === "probe") st.sig = "probe";
    if (key === "run" && st.run !== "probe" && st.sig === "probe") st.sig = "tc";
    syncChips(); sched();
  })));
  document.querySelectorAll("[data-tv-sig]").forEach((btn) => btn.addEventListener("click", () => { st.sig = btn.dataset.tvSig; if (st.run === "probe") st.run = "A"; st.preset = "custom"; syncChips(); sched(); }));
  $("tv-k").addEventListener("input", (e) => { st.k = +e.target.value; st.preset = "custom"; syncChips(); sched(); });
  syncChips();
  window.addEventListener("resize", sched);
  new MutationObserver(sched).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  sched();
})();
