/* Page wiring for site/topics/ai/causal-inference-for-plants.html. Logic lives in causal-sim.js. */
(function () {
  const S = window.CausalSim, t = window.Learning.token;
  const base = { c: 1, noise: 1, days: 180, nonlinear: false, parallel: true };
  const PRESETS = {
    naive:    { ...base, method: "naive",  controls: [] },
    ambient:  { ...base, method: "adjust", controls: ["ambient"] },
    all:      { ...base, method: "adjust", controls: ["ambient", "load", "water"] },
    mediator: { ...base, method: "adjust", controls: ["ambient", "load", "water", "heat"] },
    hidden:   { ...base, method: "adjust", controls: ["ambient", "load"] },
    step:     { ...base, method: "step",   controls: [] },
    curved:   { ...base, method: "adjust", controls: ["ambient", "load", "water"], nonlinear: true },
    dml:      { ...base, method: "dml",    controls: ["ambient", "load", "water"], nonlinear: true },
    did:      { ...base, method: "did",    controls: [] },
    broken:   { ...base, method: "did",    controls: [], parallel: false },
  };
  const NAMES = { naive: "The naive slope", adjust: "Linear adjustment", dml: "Double ML", step: "The step test", before: "Before/after", did: "Diff-in-diff" };
  const CTL = { ambient: "ambient", load: "load", water: "water temp", heat: "heat removed" };
  const state = { ...PRESETS.naive, controls: [], seed: 7 };
  const canvas = document.getElementById("ci-canvas"), ctx = canvas.getContext("2d");
  const sliders = { c: document.getElementById("c"), days: document.getElementById("days"), noise: document.getElementById("noise") };
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function tag(kind, word) { const s = el("span", "ops-tag ops-tag--" + kind); s.append(el("span", "ops-dot"), word); return s; }
  function kpi(label, value, meta) { const k = el("div", "ops-kpi"); k.append(el("div", "ops-label", label), el("div", "ops-kpi__value", value), el("div", "ops-meta", meta)); return k; }
  const f2 = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(2);

  function frame(w, h, xs, ys, pad) {
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const sx = x1 - x0 || 1, sy = y1 - y0 || 1; x0 -= sx * 0.05; x1 += sx * 0.05; y0 -= sy * 0.1; y1 += sy * 0.22;
    return { X: (v) => pad.l + ((v - x0) / (x1 - x0)) * (w - pad.l - pad.r), Y: (v) => pad.t + (1 - (v - y0) / (y1 - y0)) * (h - pad.t - pad.b), x0, x1, y0, y1 };
  }
  function grid(F, w, pad, fmt) {
    ctx.strokeStyle = t("--border"); ctx.lineWidth = 1; ctx.fillStyle = t("--text-muted");
    for (let k = 0; k <= 4; k++) { const v = F.y0 + ((F.y1 - F.y0) * k) / 4; ctx.beginPath(); ctx.moveTo(pad.l, F.Y(v) + 0.5); ctx.lineTo(w - pad.r, F.Y(v) + 0.5); ctx.stroke(); ctx.fillText(fmt(v), 2, F.Y(v) + 4); }
  }
  function clampY(v, h, pad) { return Math.max(pad.t + 12, Math.min(h - pad.b - 4, v)); }

  function draw(r) {
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = Math.round(Math.max(230, Math.min(330, w * 0.5)));
    canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = `400 12px ${t("--font-sans")}`;
    const pad = { l: 44, r: 10, t: 12, b: 26 };
    if (r.kind === "did") { drawDid(r, w, h, pad); return; }
    const { rx, ry } = r.fit, rows = r.rows, jit = state.method === "step";
    const xs = rx.map((v, i) => (jit ? v + (((i * 37) % 11) - 5) * 0.25 : v));
    const F = frame(w, h, xs, ry, pad);
    grid(F, w, pad, (v) => v.toFixed(1));
    ctx.fillStyle = t("--text-muted");
    const xl = jit ? "random step offset (%)" : state.method === "naive" ? "valve % (centred)" : "valve % left over after controls";
    ctx.fillText(xl, w - pad.r - ctx.measureText(xl).width, h - 6);
    const medA = rows.map((q) => q.ambient).sort((a, b) => a - b)[Math.floor(rows.length / 2)];
    ctx.globalAlpha = 0.75;
    rows.forEach((q, i) => { ctx.beginPath(); ctx.arc(F.X(xs[i]), F.Y(ry[i]), 2.5, 0, 2 * Math.PI); ctx.fillStyle = q.ambient > medA ? t("--cat-2") : t("--cat-3"); ctx.fill(); });
    ctx.globalAlpha = 1;
    const ln = (b, col, dash, wd) => { ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = wd; ctx.beginPath(); ctx.moveTo(F.X(F.x0), F.Y(b * F.x0)); ctx.lineTo(F.X(F.x1), F.Y(b * F.x1)); ctx.stroke(); ctx.setLineDash([]); };
    // step test: plotted y is centred exit temp against the ±5 offset, so slopes are per % of offset
    const bshow = jit ? r.fit.dy / 10 : r.est, btrue = jit ? (r.truth * r.fit.dx) / 10 : r.truth;
    ln(btrue, t("--text-muted"), [4, 4], 1.5);
    ln(bshow, t("--accent-500"), [], 2);
    ctx.font = `600 12px ${t("--font-sans")}`;
    const yf = clampY(F.Y(bshow * F.x1) - 6, h, pad), yt0 = clampY(F.Y(btrue * F.x1) - 6, h, pad), yt = Math.abs(yt0 - yf) < 14 ? clampY(yf + 16, h, pad) : yt0;
    ctx.fillStyle = t("--accent-700"); ctx.fillText("fitted", w - pad.r - ctx.measureText("fitted").width, yf);
    ctx.fillStyle = t("--text-secondary"); ctx.fillText("true", w - pad.r - ctx.measureText("true").width, yt);
    ctx.font = `400 12px ${t("--font-sans")}`;
    ctx.fillStyle = t("--cat-2-text"); ctx.fillText("● hotter days", pad.l + 4, pad.t + 12);
    ctx.fillStyle = t("--cat-3-text"); ctx.fillText("● cooler days", pad.l + 100, pad.t + 12);
  }
  function drawDid(r, w, h, pad) {
    const rows = r.data.rows, wk = [];
    for (let i = 0; i < rows.length; i += 7) { const s = rows.slice(i, i + 7); wk.push({ t: i + (s.length - 1) / 2, a: s.reduce((q, z) => q + z.line1, 0) / s.length, b: s.reduce((q, z) => q + z.line2, 0) / s.length }); }
    const gapBefore = r.res.b1 - r.res.b2;
    const cf = wk.filter((p) => p.t >= r.data.t0).map((p) => ({ t: p.t, v: p.b + gapBefore }));
    const F = frame(w, h, rows.map((q) => q.t), wk.flatMap((p) => [p.a, p.b]).concat(cf.map((p) => p.v)), pad);
    grid(F, w, pad, (v) => v.toFixed(0));
    ctx.fillStyle = t("--text-muted"); ctx.fillText("day", w - pad.r - ctx.measureText("day").width, h - 6);
    for (let d = 0; d < rows.length; d += 60) ctx.fillText(String(d), F.X(d) - 4, h - 6);
    ctx.setLineDash([2, 3]); ctx.strokeStyle = t("--text-muted"); ctx.beginPath(); ctx.moveTo(F.X(r.data.t0) + 0.5, pad.t); ctx.lineTo(F.X(r.data.t0) + 0.5, h - pad.b); ctx.stroke(); ctx.setLineDash([]);
    const lab = "change on line 1"; ctx.fillText(lab, Math.min(F.X(r.data.t0) + 4, w - pad.r - ctx.measureText(lab).width), h - pad.b - 4);
    const line = (pts, col, wd, dash) => { ctx.setLineDash(dash || []); ctx.strokeStyle = col; ctx.lineWidth = wd; ctx.lineJoin = "round"; ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(F.X(p.t), F.Y(p.v)) : ctx.moveTo(F.X(p.t), F.Y(p.v)))); ctx.stroke(); ctx.setLineDash([]); };
    if (state.method === "did") line(cf, t("--text-muted"), 1.5, [4, 4]);
    line(wk.map((p) => ({ t: p.t, v: p.b })), t("--cat-2"), 1.5);
    line(wk.map((p) => ({ t: p.t, v: p.a })), t("--accent-500"), 2);
    ctx.font = `600 12px ${t("--font-sans")}`;
    ctx.fillStyle = t("--accent-700"); ctx.fillText("line 1", pad.l + 4, pad.t + 12);
    ctx.fillStyle = t("--cat-2-text"); ctx.fillText("line 2", pad.l + 54, pad.t + 12);
    if (state.method === "did") { ctx.font = `400 12px ${t("--font-sans")}`; ctx.fillStyle = t("--text-secondary"); ctx.fillText("- - line 1 without the change", pad.l + 104, pad.t + 12); }
  }

  function run() {
    const r = S.simulate(state);
    draw(r);
    Object.entries(sliders).forEach(([k]) => (document.getElementById(k + "-out").textContent = k === "days" ? String(state[k]) : Number(state[k]).toFixed(2)));
    const unit = r.kind === "did" ? " °C" : " °C per %";
    const err = r.est - r.truth, rel = Math.abs(err) / Math.abs(r.truth), covers = Math.abs(err) <= 1.96 * r.se;
    let kind, word;
    if (Math.abs(r.est) < 0.1 * Math.abs(r.truth)) { kind = "critical"; word = "Effect hidden"; }
    else if (Math.sign(r.est) !== Math.sign(r.truth)) { kind = "critical"; word = "Wrong sign"; }
    else if (rel <= 0.2 || covers) { kind = "success"; word = "Close"; }
    else { kind = "warning"; word = "Biased"; }
    let why = "";
    if (state.method === "naive") why = " Hot, high-load days are the days operators open the valve, and those days run hotter anyway.";
    else if (state.method === "adjust" || state.method === "dml") {
      const missing = ["ambient", "load", "water"].filter((c) => !state.controls.includes(c));
      if (state.controls.includes("heat")) why = " Heat removed is on the causal path, so controlling for it hides the effect.";
      else if (missing.length) why = ` Still open back door${missing.length > 1 ? "s" : ""}: ${missing.map((c) => CTL[c]).join(", ")}.`;
      else if (state.nonlinear && state.method === "adjust") why = " The right controls, but a straight line can't follow the curved reaction to heat.";
      else why = " All three back doors are closed.";
    } else if (state.method === "step") why = " A coin chose the ±5% step each day, so nothing else can be behind it.";
    else if (state.method === "before") why = " Summer arrived during the window; before/after can't tell it from the change.";
    else why = state.parallel ? " Line 2 felt the same summer, so subtracting its change removes the season." : " Line 2 reacts less to ambient, so its change under-counts the season.";
    const text = ` ${NAMES[state.method]} says ${f2(r.est)}${unit} (95% interval ±${(1.96 * r.se).toFixed(2)}); the truth is ${f2(r.truth)}.${why}`;
    document.getElementById("ci-readout").replaceChildren(tag(kind, word), el("span", "", text));
    const k = [kpi("Estimate", f2(r.est), unit.trim()), kpi("Truth", f2(r.truth), "fixed in the simulator"), kpi("95% interval", "±" + (1.96 * r.se).toFixed(2), covers ? "covers the truth" : "misses the truth")];
    k.push(r.kind === "did" ? kpi("Before/after", f2(r.res.beforeAfter), "line 1 alone") : kpi("Naive slope", f2(r.naive), "same data, no controls"));
    document.getElementById("ci-kpis").replaceChildren(...k);
    document.querySelectorAll("[data-method]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.method === state.method)));
    const ctlOn = state.method === "adjust" || state.method === "dml";
    document.querySelectorAll("[data-ctl]").forEach((c) => { c.setAttribute("aria-pressed", String(ctlOn && state.controls.includes(c.dataset.ctl))); c.disabled = !(ctlOn || state.method === "naive"); });
    document.querySelectorAll("[data-flag]").forEach((c) => { const off = (c.dataset.flag === "parallel") !== (r.kind === "did"); c.disabled = off; c.setAttribute("aria-pressed", String(!off && !!state[c.dataset.flag])); });
  }
  function clearPresets() { document.querySelectorAll("[data-ci-preset]").forEach((c) => c.setAttribute("aria-pressed", "false")); }
  function sync() { Object.entries(sliders).forEach(([k, s]) => (s.value = state[k])); }
  let pending = false; const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; run(); }); } };

  document.querySelectorAll("[data-ci-preset]").forEach((c) => c.addEventListener("click", () => {
    const p = PRESETS[c.dataset.ciPreset];
    Object.assign(state, p, { controls: p.controls.slice(), seed: 7 }); sync();
    document.querySelectorAll("[data-ci-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b === c))); run();
  }));
  document.querySelectorAll("[data-method]").forEach((c) => c.addEventListener("click", () => { state.method = c.dataset.method; clearPresets(); run(); }));
  document.querySelectorAll("[data-ctl]").forEach((c) => c.addEventListener("click", () => {
    const k = c.dataset.ctl;
    if (state.method === "naive") { state.method = "adjust"; state.controls = []; }
    const i = state.controls.indexOf(k);
    if (i >= 0) state.controls.splice(i, 1); else state.controls.push(k);
    clearPresets(); run();
  }));
  document.querySelectorAll("[data-flag]").forEach((c) => c.addEventListener("click", () => { state[c.dataset.flag] = !state[c.dataset.flag]; clearPresets(); run(); }));
  Object.entries(sliders).forEach(([k, s]) => s.addEventListener("input", () => { state[k] = Number(s.value); clearPresets(); schedule(); }));
  document.getElementById("ci-new").addEventListener("click", () => { state.seed++; clearPresets(); run(); });
  window.addEventListener("resize", schedule);
  document.fonts.ready.then(run);
  document.querySelector('[data-ci-preset="naive"]').click();
})();
