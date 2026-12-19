/* Inferential control: educational widget. Mirrors assets/inferential-control-exercise.py (Parts 1 and 3).
   A synthetic treating unit: the product's impurity y must stay under 20 ppm, more solvent circulation u
   lowers it, and it is measured only by a lab sample every few hours that arrives hours later.
   A soft sensor estimates y every 6 minutes from load signals; a PI controller acts on the estimate;
   a lab-bias update corrects the estimate's offset. The set-point is then moved as close to the limit
   as the remaining variation allows (99% of the time in spec), and the circulation saved is reported.
   All data are synthetic. Educational model only: not a control design for any real unit. */
(function () {
  const DT = 0.1, DAYS = 90, N = Math.round((DAYS * 24) / DT), WARM = Math.round((5 * 24) / DT);
  const SPEC = 20, Y0 = 42, KP = 0.6, TAU_P = 1.5, THETA_P = 0.5, SP_REF = 15;
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0; t = (t ^ (t + (Math.imul(t ^ (t >>> 7), t | 61) >>> 0))) >>> 0; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => { const u1 = Math.max(u(), 1e-12), u2 = u(); return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); };
  }
  function ar1(seed, n, tau) { const g = rng(seed), phi = Math.exp(-DT / tau), s = Math.sqrt(1 - phi * phi), x = new Float64Array(n); x[0] = g(); for (let i = 1; i < n; i++) x[i] = phi * x[i - 1] + s * g(); return x; }
  function white(seed, n) { const g = rng(seed), x = new Float64Array(n); for (let i = 0; i < n; i++) x[i] = g(); return x; }
  function quantile(x, q) { const s = Float64Array.from(x).sort(), pos = q * (s.length - 1), lo = Math.floor(pos), hi = Math.min(lo + 1, s.length - 1); return s[lo] + (s[hi] - s[lo]) * (pos - lo); }
  const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
  const sd = (x) => { const m = mean(x); return Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / x.length); };

  const dm = new Float64Array(N), w = new Float64Array(N), fast = new Float64Array(N);
  { const a = ar1(11, N, 6), b = ar1(12, N, 120), c = ar1(13, N, 0.5);
    for (let i = 0; i < N; i++) { const t = i * DT; dm[i] = 4 * a[i] + 2 * Math.sin((2 * Math.PI * t) / 24); w[i] = 2.5 * b[i] + (t >= 40 * 24 ? 3 : 0); fast[i] = 0.5 * c[i]; } }
  const essUnit = ar1(14, N, 2), labUnit = white(15, N);
  const DEFAULT = { mode: "soft", bias: true, alpha: 0.3, align: true, labEvery: 8, labDelay: 4, sigLab: 0.7, sigSs: 1, tauSs: 0.5 };

  function simulate(cfg, sp = SP_REF) {
    const c = Object.assign({}, DEFAULT, cfg), nd = Math.round(THETA_P / DT), thEff = THETA_P + c.tauSs;
    const kc = TAU_P / (KP * 2 * thEff), ti = Math.min(TAU_P, 8 * thEff);
    const u = new Float64Array(N), y = new Float64Array(N), yhat = new Float64Array(N), raw = new Float64Array(N);
    let xu = 45, xs = Y0 + dm[0] - KP * xu, uk = 45, bias = 0, ePrev = null;
    const buf = new Array(nd + 1).fill(45), kEvery = Math.round(c.labEvery / DT), kDelay = Math.round(c.labDelay / DT), kFirst = Math.round(6 / DT);
    const labs = []; let pending = [];
    for (let k = 0; k < N; k++) {
      buf.push(uk); const uDel = buf.shift();
      xu += (DT / TAU_P) * (uDel - xu);
      y[k] = Y0 + dm[k] + w[k] + fast[k] - KP * xu;
      const target = Y0 + dm[k] - KP * xu;
      xs += c.tauSs > 0 ? (DT / c.tauSs) * (target - xs) : target - xs;
      raw[k] = xs + c.sigSs * essUnit[k];
      if (k % kEvery === 0 && k >= kFirst) pending.push([k, k + kDelay, y[k] + c.sigLab * labUnit[k]]);
      const arrived = pending.filter((p) => p[1] === k); pending = pending.filter((p) => p[1] !== k);
      for (const [ks, ka, val] of arrived) {
        labs.push([ks, ka, val]);
        if (c.mode === "soft" && c.bias) { const ref = c.align ? raw[ks] : raw[k]; bias += c.alpha * (val - ref - bias); }
        if (c.mode === "lab") uk = Math.min(90, Math.max(10, uk + (0.5 * (val - sp)) / KP));
      }
      yhat[k] = raw[k] + bias;
      if (c.mode === "soft") { const e = yhat[k] - sp; if (ePrev === null) ePrev = e; uk = Math.min(90, Math.max(10, uk + kc * (e - ePrev + (DT / ti) * e))); ePrev = e; }
      u[k] = uk;
    }
    const err = Array.from(y.subarray(WARM), (v) => v - sp);
    return { u, y, yhat, raw, labs, err, kc, ti };
  }
  function score(cfg) {
    const r = simulate(cfg), backoff = quantile(r.err, 0.99), sp = SPEC - backoff;
    const uMean = mean(Array.from(r.u.subarray(WARM))) + (SP_REF - sp) / KP;
    return { r, backoff, sp, u: uMean, meanErr: mean(r.err), sdErr: sd(r.err) };
  }
  const PRESETS = {
    p1: { label: "1 · Lab results only", cfg: { mode: "lab" }, note: "No soft sensor. The circulation is moved after each lab result, half-way to where it should be. Load changes between samples go uncorrected, so the product wanders (sd 5.24 ppm) and the set-point has to sit 11.6 ppm under the limit." },
    p2: { label: "2 · Soft sensor, no bias update", cfg: { bias: false }, note: "The soft sensor follows the load changes every 6 minutes, but it can't see the slow drift or the step on day 40. The controller faithfully holds the wrong number, so the margin barely shrinks: 11.2 ppm." },
    p3: { label: "3 · Add a filtered lab-bias update", cfg: {}, note: "Each lab result is compared with what the soft sensor said when the sample was taken, and 30% of the difference goes into the bias. Most of the drift is now corrected within a day or two, the product's spread falls to 3.37 ppm and the margin to 8.1 ppm: 10.7% less circulation than lab-only." },
    p4: { label: "4 · Bias unfiltered", cfg: { alpha: 1 }, note: "Every lab result is trusted completely. Lab repeatability (0.7 ppm) and the soft sensor's own error at that moment now jump straight into the bias, and the controller chases them. A small loss here (8.3 against 8.1 ppm); with a noisier lab it grows." },
    p5: { label: "5 · Compared at arrival time", cfg: { align: false }, note: "The lab result is compared with the soft sensor's value when the result arrived, 4 hours after the sample. Whatever the load did in those 4 hours lands in the bias as if it were sensor error. Margin 8.6 ppm." },
    p6: { label: "6 · Lab result 12 h late", cfg: { labDelay: 12 }, note: "The bias update can only correct drift slower than the lab cycle. With results 12 hours late, the step on day 40 is uncorrected for longer. Margin 8.4 ppm. The soft sensor still handles the fast load changes, which is why this hurts less than you might expect." },
    p7: { label: "7 · Slow soft sensor (3 h lag)", cfg: { tauSs: 3 }, note: "An estimate that lags by 3 hours forces a gentler controller (gain 0.36 instead of 1.25), and load changes faster than that pass straight through. Almost all of the saving is gone: margin 11.1 ppm, 1.8% saved." },
    p8: { label: "8 · Noisy soft sensor (2 ppm)", cfg: { sigSs: 2 }, note: "The controller can't tell estimate error from real change, so it moves the circulation to cancel errors that aren't there, and the product moves the other way. Margin 9.0 ppm, 7.9% saved." },
    p9: { label: "9 · Better soft sensor (0.3 ppm)", cfg: { sigSs: 0.3 }, note: "A sharper estimate helps, but less than you might hope: 7.7 ppm against 8.1. What remains is drift between lab results, the process's own dead time and fast effects nothing measures. Even a perfect estimate (error 0) needs 7.7 ppm here." },
  };
  const api = { simulate, score, quantile, PRESETS, DEFAULT, SPEC, KP, N, WARM, DT };
  if (typeof module !== "undefined") module.exports = api;
  if (typeof window !== "undefined") window.InferentialControl = api;
  if (typeof document === "undefined") return;

  const tok = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  if (!$("ic-chart")) return;
  const BASE = score(PRESETS.p1.cfg);
  let st = { preset: "p1", cfg: Object.assign({}, DEFAULT, PRESETS.p1.cfg) };
  const SLIDERS = [["ic-sig", "sigSs", (v) => v.toFixed(1) + " ppm"], ["ic-tau", "tauSs", (v) => v.toFixed(2) + " h"], ["ic-alpha", "alpha", (v) => v.toFixed(1)], ["ic-delay", "labDelay", (v) => v.toFixed(0) + " h"], ["ic-every", "labEvery", (v) => v.toFixed(0) + " h"]];
  const modeKey = (c) => (c.mode === "lab" ? "lab" : c.bias ? "bias" : "nobias");
  function syncChips() {
    document.querySelectorAll("[data-ic-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.icPreset === st.preset ? "true" : "false"));
    document.querySelectorAll("[data-ic-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.icMode === modeKey(st.cfg) ? "true" : "false"));
    document.querySelectorAll("[data-ic-align]").forEach((b) => b.setAttribute("aria-pressed", (b.dataset.icAlign === "sample") === st.cfg.align ? "true" : "false"));
    SLIDERS.forEach(([id, key, fmt]) => { $(id).value = st.cfg[key]; $(id + "-out").textContent = fmt(st.cfg[key]); });
  }
  function sizeCanvas(c, h) {
    const dpr = window.devicePixelRatio || 1, wd = c.clientWidth || 640;
    c.width = Math.round(wd * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, wd, h);
    ctx.font = `12px ${tok("--font-sans")}`;
    return [ctx, wd];
  }
  const kpis = (rows) => rows.map(([k, v]) => `<div class="ops-kpi"><div class="ops-label">${k}</div><div class="ops-kpi__value">${v}</div></div>`).join("");
  let rafId = 0; const sched = () => { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(refresh); };
  function refresh() {
    const s = score(st.cfg), r = s.r, shift = s.sp - SP_REF;
    const c = $("ic-chart"), w0 = c.clientWidth || 640, h = w0 < 520 ? 250 : 300, [ctx, wd] = sizeCanvas(c, h), pad = { l: 34, r: 10, t: 12, b: 34 };
    const d0 = 36, d1 = 44, i0 = Math.round((d0 * 24) / DT), i1 = Math.round((d1 * 24) / DT), ymax = 30;
    const iw = wd - pad.l - pad.r, ih = h - pad.t - pad.b, X = (i) => pad.l + ((i - i0) / (i1 - i0)) * iw, Y = (v) => pad.t + ih - (Math.max(0, Math.min(ymax, v)) / ymax) * ih;
    ctx.strokeStyle = tok("--border"); ctx.lineWidth = 1; ctx.fillStyle = tok("--text-muted");
    for (let v = 0; v <= ymax; v += 5) { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(pad.l + iw, Y(v)); ctx.stroke(); ctx.fillText(String(v), 4, Y(v) + 4); }
    for (let d = d0; d <= d1; d += w0 < 520 ? 2 : 1) { const lab = "day " + d, tw = ctx.measureText(lab).width, x = X(Math.round((d * 24) / DT)); ctx.fillText(lab, Math.min(Math.max(pad.l, x - tw / 2), wd - tw - 2), h - pad.b + 14); }
    ctx.fillText("Impurity, ppm · synthetic unit", pad.l, h - 4);
    const hline = (v, col, dash, label) => { ctx.strokeStyle = col; ctx.setLineDash(dash); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(pad.l + iw, Y(v)); ctx.stroke(); ctx.setLineDash([]); const lw = ctx.measureText(label).width, lx = pad.l + iw - lw - 4; ctx.fillStyle = tok("--surface"); ctx.fillRect(lx - 3, Y(v) - 17, lw + 6, 15); ctx.fillStyle = col; ctx.fillText(label, lx, Y(v) - 5); };
    const line = (arr, col, wdt, dash) => { ctx.strokeStyle = col; ctx.lineWidth = wdt; ctx.setLineDash(dash); ctx.beginPath(); for (let i = i0; i <= i1; i += 2) { const p = [X(i), Y(arr[i] + shift)]; i === i0 ? ctx.moveTo(...p) : ctx.lineTo(...p); } ctx.stroke(); ctx.setLineDash([]); };
    line(r.y, tok("--text-secondary"), 1.5, []);
    if (st.cfg.mode === "soft") line(r.yhat, tok("--accent-500"), 2, [6, 3]);
    hline(SPEC, tok("--critical"), [5, 4], "limit 20");
    hline(s.sp, tok("--accent-700"), [2, 3], "set-point " + s.sp.toFixed(1));
    ctx.fillStyle = tok("--cat-2");
    r.labs.forEach(([ks, ka, val]) => { if (ks >= i0 && ks <= i1) { ctx.beginPath(); ctx.arc(X(ks), Y(val + shift), 3.5, 0, 2 * Math.PI); ctx.fill(); if (ka <= i1) { ctx.strokeStyle = tok("--cat-2"); ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.moveTo(X(ks), Y(val + shift)); ctx.lineTo(X(ka), Y(val + shift)); ctx.stroke(); ctx.globalAlpha = 1; } } });
    ctx.strokeStyle = tok("--text-muted"); ctx.setLineDash([3, 3]); const x40 = X(Math.round((40 * 24) / DT)); ctx.beginPath(); ctx.moveTo(x40, pad.t); ctx.lineTo(x40, pad.t + ih); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = tok("--text-muted"); ctx.fillText("drift step", x40 + 4, pad.t + 12);
    const save = (100 * (BASE.u - s.u)) / BASE.u, tagCls = save > 5 ? "ops-tag--success" : save >= 0 ? "ops-tag--warning" : "ops-tag--critical", tagTxt = save > 5 ? "margin cut" : save >= 0 ? "little gained" : "worse than lab only";
    const P = PRESETS[st.preset];
    $("ic-readout").innerHTML = `<div class="lesson-prose" style="width:100%"><p><span class="ops-tag ${tagCls}">${tagTxt}</span> The product moved ${s.sdErr.toFixed(2)} ppm (standard deviation) around its set-point, with an average offset of ${s.meanErr >= 0 ? "+" : ""}${s.meanErr.toFixed(2)} ppm. To stay under 20 ppm 99% of the time the set-point can sit at ${s.sp.toFixed(2)} ppm, a margin of ${s.backoff.toFixed(2)} ppm. Mean circulation ${s.u.toFixed(2)} m³/h against ${BASE.u.toFixed(2)} with lab results only: ${save >= 0 ? save.toFixed(1) + "% less" : (-save).toFixed(1) + "% more"}.</p>${st.preset !== "custom" ? `<p>${P.note}</p>` : ""}<p class="ops-meta">Grey: true impurity (never seen by anyone). Blue dashed: the corrected soft-sensor estimate the controller acts on. Copper dots: lab results at their sample time, with a tail to when they arrived. The run is drawn at the moved set-point. Days 36 to 44 of 90 are shown; the margin is computed over days 5 to 90.</p></div>`;
    $("ic-kpis").innerHTML = kpis([["Margin needed", s.backoff.toFixed(2) + " ppm"], ["Set-point", s.sp.toFixed(2) + " ppm"], ["Circulation", s.u.toFixed(2) + " m³/h"], ["Saved vs lab only", save.toFixed(1) + "%"]]);
  }
  document.querySelectorAll("[data-ic-preset]").forEach((b) => b.addEventListener("click", () => { st = { preset: b.dataset.icPreset, cfg: Object.assign({}, DEFAULT, PRESETS[b.dataset.icPreset].cfg) }; syncChips(); sched(); }));
  document.querySelectorAll("[data-ic-mode]").forEach((b) => b.addEventListener("click", () => { const m = b.dataset.icMode; st.cfg.mode = m === "lab" ? "lab" : "soft"; st.cfg.bias = m === "bias"; st.preset = "custom"; syncChips(); sched(); }));
  document.querySelectorAll("[data-ic-align]").forEach((b) => b.addEventListener("click", () => { st.cfg.align = b.dataset.icAlign === "sample"; st.preset = "custom"; syncChips(); sched(); }));
  SLIDERS.forEach(([id, key]) => $(id).addEventListener("input", (e) => { st.cfg[key] = +e.target.value; st.preset = "custom"; syncChips(); sched(); }));
  syncChips();
  window.addEventListener("resize", sched);
  new MutationObserver(sched).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  sched();
})();
