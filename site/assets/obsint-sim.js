/* Matched-probe response gain on a toy two-node furnace under a PI loop.
   Same plant, loop and ARX(3,2) model as obsint-exercise.py, with a different random
   generator, so numbers land close to the script's but not digit for digit. Sim only. */
(function () {
  const P = 8, HA = 2, UA = 1, CG = 12, CL = 60, UMAX = 40, NA = 3, NB = 2, H = 60;
  const DELTAS = [-6, -2, 0, 2, 6];
  function rng(seed) {
    let a = seed >>> 0, spare = null;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const n = () => { if (spare !== null) { const s = spare; spare = null; return s; } let x, y, r; do { x = 2 * u() - 1; y = 2 * u() - 1; r = x * x + y * y; } while (r >= 1 || r === 0); const f = Math.sqrt(-2 * Math.log(r) / r); spare = y * f; return x * f; };
    return { u, n, int: (lo, hi) => lo + Math.floor(u() * (hi - lo)) };
  }
  function step(x, u, w) {
    u = Math.max(-UMAX, Math.min(UMAX, u));
    return [x[0] + (P * u - HA * (x[0] - x[1]) - UA * x[0] + w) / CG, x[1] + HA * (x[0] - x[1]) / CL];
  }
  function simulate(n, seed, aprbs, sp) {
    const R = rng(seed); let x = [0, 0], integ = 0, w = 0;
    const r = new Float64Array(n), dz = new Float64Array(n);
    if (sp) { let t = 0, lvl = 0; while (t < n) { const d = R.int(240, 600); for (let k = t; k < Math.min(n, t + d); k++) r[k] = lvl; lvl = -8 + 16 * R.u(); t += d; } }
    { let t = 0; while (t < n) { const d = R.int(10, 40), v = (2 * R.u() - 1) * aprbs; for (let k = t; k < Math.min(n, t + d); k++) dz[k] = v; t += d; } }
    const Y = new Float64Array(n), U = new Float64Array(n), W = new Float64Array(n), X = [];
    const s = 8 * Math.sqrt(1 - 0.97 * 0.97);
    for (let t = 0; t < n; t++) {
      const y = x[0] + 0.1 * R.n(), e = r[t] - y; integ += e;
      const u = e + integ / 6 + dz[t] + 0.3 * R.n();
      Y[t] = y; U[t] = u; W[t] = w; X.push(x);
      x = step(x, u, w); w = 0.97 * w + s * R.n();
    }
    return { Y, U, W, X };
  }
  function solve(A, b) {  // Gaussian elimination with partial pivoting
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let k = i + 1; k < n; k++) { const f = A[k][i] / A[i][i]; for (let j = i; j < n; j++) A[k][j] -= f * A[i][j]; b[k] -= f * b[i]; }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < n; j++) s -= A[i][j] * x[j]; x[i] = s / A[i][i]; }
    return x;
  }
  function fit(D) {
    const m = NA + NB + 1, A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
    for (let t = Math.max(NA, NB); t < D.Y.length - 1; t++) {
      const reg = [D.Y[t], D.Y[t - 1], D.Y[t - 2], D.U[t], D.U[t - 1], 1];
      for (let i = 0; i < m; i++) { b[i] += reg[i] * D.Y[t + 1]; for (let j = 0; j < m; j++) A[i][j] += reg[i] * reg[j]; }
    }
    return solve(A, b);
  }
  function forecast(th, D, t0, u) {
    const y = [D.Y[t0 - 2], D.Y[t0 - 1], D.Y[t0]], us = [D.U[t0 - 1]], out = [];
    for (let k = 0; k < u.length; k++) {
      us.push(u[k]); const L = y.length, M = us.length;
      const v = th[0] * y[L - 1] + th[1] * y[L - 2] + th[2] * y[L - 3] + th[3] * us[M - 1] + th[4] * us[M - 2] + th[5];
      y.push(v); out.push(v);
    }
    return out;
  }
  let TEST = null;
  function evaluate(th) {
    if (!TEST) TEST = simulate(6000, 99, 0, false);
    const D = TEST, R = rng(5); let num = 0, den = 0, mae = 0, nw = 40, show = null;
    for (let w = 0; w < nw; w++) {
      const t0 = R.int(100, D.Y.length - H - 1), Ys = [], Ps = [];
      for (const dl of DELTAS) {
        const u = []; for (let k = 0; k < H; k++) u.push(D.U[t0 + k] + dl);
        let x = D.X[t0]; const ys = [];
        for (let k = 0; k < H; k++) { x = step(x, u[k], D.W[t0 + k]); ys.push(x[0]); }
        Ys.push(ys); Ps.push(forecast(th, D, t0, u));
      }
      for (let k = 0; k < H; k++) {
        let my = 0, mp = 0; for (let i = 0; i < 5; i++) { my += Ys[i][k] / 5; mp += Ps[i][k] / 5; }
        for (let i = 0; i < 5; i++) { num += (Ps[i][k] - mp) * (Ys[i][k] - my); den += (Ys[i][k] - my) ** 2; }
        mae += Math.abs(Ps[2][k] - Ys[2][k]) / (H * nw);
      }
      if (w === 0) show = { Ys, Ps };
    }
    return { gain: num / den, mae, show };
  }
  const cache = {};
  function run(st) {
    const key = `${st.amp}|${st.days}|${st.sp}`;
    if (!cache[key]) {
      const D = simulate(Math.round(st.days * 1440), 1, st.amp, st.sp);
      const mu = D.U.reduce((a, v) => a + v, 0) / D.U.length;
      const sd = Math.sqrt(D.U.reduce((a, v) => a + (v - mu) ** 2, 0) / D.U.length);
      cache[key] = Object.assign(evaluate(fit(D)), { usd: sd });
    }
    return cache[key];
  }
  window.ObsIntSim = { simulate, fit, evaluate, run };

  if (typeof document === "undefined" || !document.getElementById("oi-chart")) return;
  const t = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  const DAYS = [0.25, 1, 3, 7], DLAB = ["6 h", "1 day", "3 days", "7 days"];
  const presets = {
    loop: { amp: 0, days: 7, sp: false }, loopshort: { amp: 0, days: 1, sp: false }, sp: { amp: 0, days: 7, sp: true },
    a6: { amp: 6, days: 7, sp: false }, a24: { amp: 24, days: 7, sp: false }, short: { amp: 6, days: 0.25, sp: false },
  };
  const state = Object.assign({}, presets.loop);
  const chips = [...document.querySelectorAll("[data-oi-preset]")];
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function kpis(list) { $("oi-kpis").replaceChildren(...list.map(([l, v, m]) => { const k = el("div", "ops-kpi"); k.append(el("div", "ops-label", l), el("div", "ops-kpi__value", v), el("div", "ops-meta", m || "")); return k; })); }
  function readout(kind, word, text) { const tg = el("span", "ops-tag ops-tag--" + kind); tg.append(el("span", "ops-dot"), word); $("oi-readout").replaceChildren(tg, el("span", "", " " + text)); }

  function draw() {
    const res = run(state), cv = $("oi-chart");
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, narrow = w < 520, h = narrow ? 260 : 300;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + "px";
    const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = `400 12px ${t("--font-sans")}`;
    const L = 40, Rr = 10, T = 14, B = narrow ? 58 : 44, pw = w - L - Rr, ph = h - T - B;
    const { Ys, Ps } = res.show, dev = (A, i, k) => A[i][k] - A[2][k];
    let lim = 10; [0, 4].forEach((i) => { for (let k = 0; k < H; k++) lim = Math.max(lim, Math.abs(dev(Ys, i, k)), Math.abs(dev(Ps, i, k))); });
    lim = Math.min(Math.ceil(lim / 5) * 5, 60);
    const X = (k) => L + k / (H - 1) * pw, Yc = (v) => T + ph / 2 - Math.max(-lim, Math.min(lim, v)) / lim * ph / 2;
    ctx.fillStyle = t("--surface-sunken"); ctx.fillRect(L, T, pw, ph);
    ctx.strokeStyle = t("--chart-muted"); ctx.lineWidth = 1;
    [-lim, -lim / 2, 0, lim / 2, lim].forEach((v) => { ctx.globalAlpha = v === 0 ? 0.9 : 0.35; ctx.beginPath(); ctx.moveTo(L, Yc(v) + 0.5); ctx.lineTo(L + pw, Yc(v) + 0.5); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = t("--text-muted"); const s = (v > 0 ? "+" : "") + v; ctx.fillText(s, L - 6 - ctx.measureText(s).width, Yc(v) + 4); });
    [0, 15, 30, 45, 60].forEach((m) => { const s = m + " min"; ctx.fillStyle = t("--text-muted"); const x = X(Math.min(m, H - 1)); ctx.fillText(s, Math.min(w - Rr - ctx.measureText(s).width, Math.max(L, x - ctx.measureText(s).width / 2)), T + ph + 16); });
    const line = (A, i, col, dash, lw) => { ctx.strokeStyle = t(col); ctx.setLineDash(dash); ctx.lineWidth = lw; ctx.beginPath(); for (let k = 0; k < H; k++) { const v = dev(A, i, k); k ? ctx.lineTo(X(k), Yc(v)) : ctx.moveTo(X(k), Yc(v)); } ctx.stroke(); ctx.setLineDash([]); ctx.lineWidth = 1; };
    line(Ys, 4, "--cat-2", [5, 4], 2); line(Ys, 0, "--cat-2", [5, 4], 2);
    line(Ps, 4, "--cat-1", [], 2.5); line(Ps, 0, "--cat-1", [], 2.5);
    const ky = h - (narrow ? 26 : 10);
    const key = (x, col, dash, s) => { ctx.strokeStyle = t(col); ctx.setLineDash(dash); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, ky - 4); ctx.lineTo(x + 18, ky - 4); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = t("--text-secondary"); ctx.fillText(s, x + 22, ky); return x + 30 + ctx.measureText(s).width; };
    let kx = key(L, "--cat-2", [5, 4], "plant, valve ±6"); kx = key(kx, "--cat-1", [], "model, valve ±6");
    ctx.fillStyle = t("--text-muted"); const ax = "K away from the unchanged-valve path · one held-out window";
    ctx.fillText(ax, narrow ? L : kx + 8, narrow ? h - 6 : ky);

    const g = res.gain, good = g > 0.7 && g < 1.3 && res.mae < 3, junk = res.mae > 3;
    const src = state.amp ? `APRBS ±${state.amp} on the valve` : state.sp ? "loop data with setpoint moves" : "loop data only";
    let kind, word, text;
    if (state.days < 1) { kind = "warning"; word = "Too short to trust"; text = `From ${DLAB[0]} of ${src} the fit gives gain ${g.toFixed(2)} and error ${res.mae.toFixed(2)} K here, but six coefficients from six hours swing a lot with which six hours you got: the Python script, with a different random stream, gets a gain far above 1 and a forecast several kelvin off. A per-window identifier needs enough context before its gain means anything.`; }
    else if (junk) { kind = "critical"; word = "Unusable"; text = `${DLAB[DAYS.indexOf(state.days)]} of ${src} is too little to fit even six coefficients: the forecast itself is off by ${res.mae.toFixed(1)} K. A per-window identifier needs enough context before its gain means anything.`; }
    else if (good) { kind = "success"; word = "Plannable"; text = `Trained on ${src}: nominal error ${res.mae.toFixed(2)} K, response gain ${g.toFixed(2)}. The model's ±6 curves sit close to the plant's, so a planner asking "what if I open the valve?" gets roughly the right answer.`; }
    else { kind = "warning"; word = "Forecasts, can't plan"; text = `Trained on ${src}: nominal error only ${res.mae.toFixed(2)} K, but response gain ${g.toFixed(2)}. The model barely reacts when the valve moves, because in the training data the valve only moved to cancel a disturbance it could not see.`; }
    readout(kind, word, text);
    kpis([["Response gain", g.toFixed(2), "1 = right size"], ["Nominal MAE", res.mae.toFixed(2) + " K", "unchanged valve, 60 min"],
      ["Valve spread in training", res.usd.toFixed(1), "std of u"], ["Training data", DLAB[DAYS.indexOf(state.days)], src]]);
  }
  function sync() {
    $("oi-amp").value = state.amp; $("oi-amp-out").textContent = state.amp ? `±${state.amp}` : "none";
    $("oi-days").value = DAYS.indexOf(state.days); $("oi-days-out").textContent = DLAB[DAYS.indexOf(state.days)];
    $("oi-sp").setAttribute("aria-pressed", String(state.sp));
  }
  let pending = false;
  const go = () => { sync(); draw(); };
  const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; go(); }); } };
  const clear = () => chips.forEach((b) => b.setAttribute("aria-pressed", "false"));
  chips.forEach((c) => c.addEventListener("click", () => { Object.assign(state, presets[c.dataset.oiPreset]); chips.forEach((b) => b.setAttribute("aria-pressed", String(b === c))); go(); }));
  $("oi-amp").addEventListener("input", (e) => { state.amp = Number(e.target.value); clear(); schedule(); });
  $("oi-days").addEventListener("input", (e) => { state.days = DAYS[Number(e.target.value)]; clear(); schedule(); });
  $("oi-sp").addEventListener("click", () => { state.sp = !state.sp; clear(); schedule(); });
  window.addEventListener("resize", schedule);
  window.addEventListener("learning:themechange", schedule);
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => chips[0].click());
})();
