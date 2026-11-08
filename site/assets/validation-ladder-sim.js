/**
 * Split-leakage toy for the model-validation-ladder lesson (made-up data).
 * 24 furnace batches x 10 parts. Hardness = tempering curve + hidden batch effect
 * + slow drift + noise. Each batch also logs a constant "thermocouple offset" that
 * fingerprints the batch. A 5-nearest-neighbour model is scored live on three splits.
 */
(function () {
  const NB = 24, PER = 10;
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { u, n: () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u()) };
  }
  function data(effect, seed = 11) {
    const g = rng(seed), be = [], fp = [], rows = [];
    for (let b = 0; b < NB; b++) { be.push(effect * g.n()); fp.push(g.n()); }
    for (let b = 0; b < NB; b++) for (let p = 0; p < PER; p++) {
      const T = 450 + 200 * g.u();
      const curve = 52 - 8 / (1 + Math.exp(-(T - 560) / 25));
      rows.push({ b, T, fp: fp[b], y: curve + be[b] - 2.0 * b / (NB - 1) + 0.6 * g.n() });
    }
    return rows;
  }
  function split(rows, kind, seed = 3) {
    const g = rng(seed);
    if (kind === "random") return rows.map(() => g.u() < 0.25);
    if (kind === "temporal") return rows.map((r) => r.b >= NB - 6);
    const order = [...Array(NB).keys()].sort(() => g.u() - 0.5), test = new Set(order.slice(0, 6));
    return rows.map((r) => test.has(r.b));
  }
  function score(rows, isTest, useFp, k = 5) {
    const tr = rows.filter((_, i) => !isTest[i]), te = rows.filter((_, i) => isTest[i]);
    const pred = te.map((q) => {
      const d = tr.map((r) => [((r.T - q.T) / 60) ** 2 + (useFp ? (r.fp - q.fp) ** 2 : 0), r.y]).sort((a, c) => a[0] - c[0]);
      return d.slice(0, k).reduce((s, x) => s + x[1], 0) / k;
    });
    const m = te.reduce((s, r) => s + r.y, 0) / te.length;
    const ssr = te.reduce((s, r, i) => s + (r.y - pred[i]) ** 2, 0), sst = te.reduce((s, r) => s + (r.y - m) ** 2, 0);
    return 1 - ssr / sst;
  }
  // Cross-validated R2 for a split kind: 4 folds (random parts / batch groups) or 3 forward blocks (time).
  function cv(rows, kind, useFp) {
    const g = rng(5), folds = [];
    if (kind === "random") { const f = rows.map(() => Math.floor(g.u() * 4)); for (let k = 0; k < 4; k++) folds.push(f.map((x) => x === k)); }
    else if (kind === "grouped") { const order = [...Array(NB).keys()].sort(() => g.u() - 0.5), fold = []; order.forEach((b, i) => fold[b] = i % 4);
      for (let k = 0; k < 4; k++) folds.push(rows.map((r) => fold[r.b] === k)); }
    else for (let k = 0; k < 3; k++) { const lo = 12 + 4 * k; folds.push(rows.map((r) => r.b >= lo && r.b < lo + 4 ? true : r.b >= lo + 4 ? null : false)); }
    let tot = 0;
    folds.forEach((t) => { const keep = rows.filter((_, i) => t[i] !== null), tk = t.filter((x) => x !== null); tot += score(keep, tk, useFp); });
    return tot / folds.length;
  }
  const api = { data, split, score, cv, NB, PER };
  if (typeof module !== "undefined") { module.exports = api; return; }
  window.ValidationLadderSim = api;
  if (!document.getElementById("vl-chart")) return;

  const tok = (n) => window.Learning.token(n), $ = (id) => document.getElementById(id);
  let kind = "random", useFp = true, effect = 2.0;
  const label = { random: "Random part split", grouped: "Grouped by batch", temporal: "Train past, test future" };

  function draw(rows, isTest) {
    const c = $("vl-chart"), dpr = window.devicePixelRatio || 1, w = c.clientWidth || 640, h = 220;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const padL = 64, padT = 22, cw = (w - padL - 8) / NB, ch = (h - padT - 28) / PER, s = Math.max(3, Math.min(cw, ch) - 3);
    ctx.font = `12px ${tok("--font-sans")}`; ctx.fillStyle = tok("--text-muted");
    ctx.fillText("parts", 8, padT + 12); ctx.fillText("batch 1 → 24 (oldest → newest)", padL, h - 8);
    rows.forEach((r, i) => {
      const p = i % PER, X = padL + r.b * cw, Y = padT + p * ch;
      ctx.fillStyle = isTest[i] ? tok("--accent-500") : tok("--border");
      ctx.fillRect(X, Y, s, s);
    });
    ctx.fillStyle = tok("--accent-500"); ctx.fillRect(w - 150, 6, 10, 10);
    ctx.fillStyle = tok("--text-primary"); ctx.fillText("test", w - 134, 15);
    ctx.fillStyle = tok("--border"); ctx.fillRect(w - 92, 6, 10, 10);
    ctx.fillStyle = tok("--text-primary"); ctx.fillText("train", w - 76, 15);
  }
  function refresh() {
    const rows = data(effect), isTest = split(rows, kind);
    draw(rows, isTest);
    const r = { random: cv(rows, "random", useFp), grouped: cv(rows, "grouped", useFp), temporal: cv(rows, "temporal", useFp) };
    const mixed = new Set(rows.filter((_, i) => isTest[i]).map((x) => x.b)).size;
    $("vl-readout").textContent = `${label[kind]} (one fold shown, R² averaged over folds): R² = ${r[kind].toFixed(2)}. Test parts in this fold come from ${mixed} batch(es)` +
      (kind === "random" ? ", and every one of those batches also has parts in training, so the model can look up the batch." : ", none of which the model saw in training.") +
      (useFp ? " Fingerprint column on." : " Fingerprint column off.");
    $("vl-kpis").innerHTML = [["Random R²", r.random], ["Grouped R²", r.grouped], ["Time R²", r.temporal]]
      .map(([k, v]) => `<div class="ops-kpi"><div class="ops-label">${k}</div><div class="ops-kpi__value">${v.toFixed(2)}</div></div>`).join("") +
      `<div class="ops-kpi"><div class="ops-label">Leak gap</div><div class="ops-kpi__value">${(r.random - r.grouped).toFixed(2)}</div></div>`;
  }
  let raf = 0; const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(refresh); };
  document.querySelectorAll("[data-vl-split]").forEach((b) => b.addEventListener("click", () => {
    kind = b.getAttribute("data-vl-split");
    document.querySelectorAll("[data-vl-split]").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
    schedule();
  }));
  $("vl-fp").addEventListener("change", (e) => { useFp = e.target.checked; schedule(); });
  $("vl-effect").addEventListener("input", (e) => { effect = +e.target.value; $("vl-effect-out").textContent = effect.toFixed(1) + " HRC"; schedule(); });
  $("vl-effect-out").textContent = effect.toFixed(1) + " HRC";
  window.addEventListener("resize", schedule);
  window.addEventListener("learning:themechange", schedule);
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  schedule();
})();
