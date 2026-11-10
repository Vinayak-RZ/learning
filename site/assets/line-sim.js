/* Two stations and a buffer: exact long-run output (Markov chain) plus one seeded simulated shift.
   Mirrors line-exercise.py. Educational model only: every number is an illustrative assumption. */
(function () {
  const TAU = 1; // minutes per cycle; ideal rate 60 parts/h

  // Exact long-run output (parts per step) of the step rules in line-exercise.py.
  function exactRate(p1, r1, p2, r2, N) {
    const S = [];
    for (let a1 = 0; a1 < 2; a1++) for (let a2 = 0; a2 < 2; a2++) for (let n = 0; n <= N; n++) S.push([a1, a2, n]);
    const m = S.length;
    const id = (a1, a2, n) => (a1 * 2 + a2) * (N + 1) + n;
    const A = Array.from({ length: m }, () => new Float64Array(m + 1)); // augmented [P^T - I | b]
    const w2 = new Float64Array(m);
    for (const [a1, a2, n] of S) {
      const i = id(a1, a2, n);
      let W1, W2, nn;
      if (N === 0) { W1 = W2 = a1 === 1 && a2 === 1; nn = 0; }
      else { W2 = a2 === 1 && n > 0; const k = n - (W2 ? 1 : 0); W1 = a1 === 1 && k < N; nn = k + (W1 ? 1 : 0); }
      w2[i] = W2 ? 1 : 0;
      const mv = (a, W, p, r) => (a === 0 ? [[1, r], [0, 1 - r]] : W ? [[0, p], [1, 1 - p]] : [[1, 1]]);
      for (const [b1, q1] of mv(a1, W1, p1, r1)) for (const [b2, q2] of mv(a2, W2, p2, r2)) A[id(b1, b2, nn)][i] += q1 * q2;
    }
    for (let i = 0; i < m; i++) A[i][i] -= 1;
    for (let j = 0; j <= m; j++) A[m - 1][j] = 1; // normalisation row: sum(pi) = 1
    // Gaussian elimination with partial pivoting
    for (let c = 0; c < m; c++) {
      let piv = c;
      for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      [A[c], A[piv]] = [A[piv], A[c]];
      const d = A[c][c];
      for (let r = c + 1; r < m; r++) {
        const f = A[r][c] / d;
        if (f === 0) continue;
        const Ar = A[r], Ac = A[c];
        for (let j = c; j <= m; j++) Ar[j] -= f * Ac[j];
      }
    }
    const pi = new Float64Array(m);
    for (let r = m - 1; r >= 0; r--) {
      let s = A[r][m];
      for (let j = r + 1; j < m; j++) s -= A[r][j] * pi[j];
      pi[r] = s / A[r][r];
    }
    let out = 0;
    for (let i = 0; i < m; i++) out += pi[i] * w2[i];
    return out;
  }

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // One simulated stretch: per-step states. 0 down, 1 working, 2 blocked (st.1) / starved (st.2)
  function simulate(o) {
    const N = o.N, steps = o.steps || 480, burn = o.burn ?? 1440;
    const p = [TAU / o.mttf1, TAU / o.mttf2], r = [TAU / o.mttr1, TAU / o.mttr2];
    const R = rng(o.seed ?? 3);
    let up = [true, true], n = 0, out = 0;
    const s1 = new Uint8Array(steps), s2 = new Uint8Array(steps), buf = new Uint16Array(steps);
    const cnt = [[0, 0, 0], [0, 0, 0]];
    for (let t = 0; t < burn + steps; t++) {
      const u = [R(), R()];
      let W1, W2;
      if (N === 0) { W1 = W2 = up[0] && up[1]; }
      else { W2 = up[1] && n > 0; if (W2) n--; W1 = up[0] && n < N; if (W1) n++; }
      if (t >= burn) {
        const k = t - burn;
        s1[k] = !up[0] ? 0 : W1 ? 1 : 2; s2[k] = !up[1] ? 0 : W2 ? 1 : 2; buf[k] = n;
        cnt[0][s1[k]]++; cnt[1][s2[k]]++; if (W2) out++;
      }
      const W = [W1, W2];
      for (let i = 0; i < 2; i++) {
        if (up[i]) { if (W[i] && u[i] < p[i]) up[i] = false; }
        else if (u[i] < r[i]) up[i] = true;
      }
    }
    return { s1, s2, buf, out, steps, N, frac: cnt.map((c) => c.map((v) => v / steps)) };
  }

  const iso = (mttf, mttr) => mttf / (mttf + mttr);
  window.LineSim = { exactRate, simulate, iso };

  if (typeof document === "undefined" || !document.getElementById("line-curve")) return;

  const tok = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  const PRESETS = {
    rigid: { N: 0, mttf1: 180, mttr1: 20, mttf2: 180, mttr2: 20 },
    buffer: { N: 10, mttf1: 180, mttr1: 20, mttf2: 180, mttr2: 20 },
    short: { N: 10, mttf1: 18, mttr1: 2, mttf2: 18, mttr2: 2 },
    vlong: { N: 10, mttf1: 540, mttr1: 60, mttf2: 540, mttr2: 60 },
    vlongbig: { N: 60, mttf1: 540, mttr1: 60, mttf2: 540, mttr2: 60 },
    mttr: { N: 10, mttf1: 180, mttr1: 10, mttf2: 180, mttr2: 20 },
    mttf: { N: 10, mttf1: 360, mttr1: 20, mttf2: 180, mttr2: 20 },
  };
  const SL = [["N", "line-n", (v) => v + " parts"], ["mttf1", "line-mttf1", (v) => v + " min"], ["mttr1", "line-mttr1", (v) => v + " min"], ["mttf2", "line-mttf2", (v) => v + " min"], ["mttr2", "line-mttr2", (v) => v + " min"]];
  let st = Object.assign({}, PRESETS.rigid);
  const CURVE_N = [0, 1, 2, 5, 10, 20, 40, 60, 90, 120];

  function setActive(id) {
    document.querySelectorAll("[data-line-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.linePreset === id ? "true" : "false"));
  }
  function sizeCanvas(c, h) {
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth || 640;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const ctx = c.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = `12px ${tok("--font-sans")}`;
    return [ctx, w];
  }

  function drawCurve(rows, cur, lim, zero) {
    const h = 220, [ctx, w] = sizeCanvas($("line-curve"), h);
    const pad = { l: 40, r: 22, t: 14, b: 40 }, iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const yMin = Math.floor(Math.min(zero, ...rows.map((r) => r[1])) - 1), yMax = Math.ceil(lim + 1);
    const nMax = 120, x = (n) => pad.l + (Math.sqrt(n) / Math.sqrt(nMax)) * iw, y = (v) => pad.t + ih - ((v - yMin) / (yMax - yMin)) * ih;
    ctx.strokeStyle = tok("--border"); ctx.lineWidth = 1;
    for (let v = yMin; v <= yMax; v += 1) { if (v % 2) continue; ctx.beginPath(); ctx.moveTo(pad.l, y(v)); ctx.lineTo(pad.l + iw, y(v)); ctx.stroke(); ctx.fillStyle = tok("--text-muted"); ctx.fillText(String(v), 8, y(v) + 4); }
    ctx.setLineDash([4, 4]); ctx.strokeStyle = tok("--warning");
    ctx.beginPath(); ctx.moveTo(pad.l, y(lim)); ctx.lineTo(pad.l + iw, y(lim)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = tok("--text-secondary"); ctx.fillText("slower station alone " + lim.toFixed(1) + "/h", pad.l + 6, y(lim) - 5);
    ctx.strokeStyle = tok("--accent-500"); ctx.lineWidth = 2; ctx.beginPath();
    rows.forEach(([n, v], i) => (i ? ctx.lineTo(x(n), y(v)) : ctx.moveTo(x(n), y(v)))); ctx.stroke();
    ctx.fillStyle = tok("--accent-500"); rows.forEach(([n, v]) => { ctx.beginPath(); ctx.arc(x(n), y(v), 2.5, 0, 7); ctx.fill(); });
    ctx.fillStyle = tok("--text-primary"); ctx.beginPath(); ctx.arc(x(cur[0]), y(cur[1]), 5, 0, 7); ctx.fill();
    ctx.fillStyle = tok("--text-muted");
    [0, 5, 20, 60, 120].forEach((n) => ctx.fillText(String(n), x(n) - 6, pad.t + ih + 16));
    ctx.fillText("buffer size N, parts (square-root axis)", pad.l, h - 4);
  }

  function drawTrace(sim) {
    const h = 200, [ctx, w] = sizeCanvas($("line-trace"), h);
    const pad = { l: 72, r: 10, t: 8, b: 22 }, iw = w - pad.l - pad.r;
    const colors = [tok("--critical"), tok("--accent-500"), tok("--warning")];
    const rows = [["Station 1", sim.s1, 8], ["Station 2", sim.s2, 36]];
    rows.forEach(([lab, s, y0]) => {
      ctx.fillStyle = tok("--text-secondary"); ctx.fillText(lab, 4, y0 + 13);
      for (let k = 0; k < sim.steps; k++) { ctx.fillStyle = colors[s[k]]; ctx.globalAlpha = s[k] === 1 ? 0.35 : 0.9; ctx.fillRect(pad.l + (k / sim.steps) * iw, y0, iw / sim.steps + 0.6, 18); }
      ctx.globalAlpha = 1;
    });
    const top = 70, bh = h - top - pad.b, bmax = Math.max(1, sim.N), y = (v) => top + bh - (v / bmax) * bh;
    ctx.strokeStyle = tok("--border"); ctx.beginPath(); ctx.moveTo(pad.l, top + bh); ctx.lineTo(pad.l + iw, top + bh); ctx.stroke();
    ctx.fillStyle = tok("--text-secondary"); ctx.fillText("Buffer", 4, top + 12); ctx.fillText(sim.N ? "0–" + sim.N : "none", 4, top + 28);
    if (!sim.N) { ctx.fillStyle = tok("--text-muted"); ctx.fillText("Rigid link: no buffer, so a stop at either station stops both.", pad.l + 8, top + bh / 2); }
    ctx.strokeStyle = tok("--text-primary"); ctx.lineWidth = 1.5; ctx.beginPath();
    for (let k = 0; k < sim.steps; k++) { const X = pad.l + (k / sim.steps) * iw; k ? ctx.lineTo(X, y(sim.buf[k])) : ctx.moveTo(X, y(sim.buf[k])); }
    ctx.stroke();
    ctx.fillStyle = tok("--text-muted"); ctx.fillText("0 h", pad.l, h - 6); ctx.fillText("8 h", pad.l + iw - 20, h - 6);
  }

  function refresh() {
    const p1 = TAU / st.mttf1, r1 = TAU / st.mttr1, p2 = TAU / st.mttf2, r2 = TAU / st.mttr2;
    const rate = (N) => 60 * exactRate(p1, r1, p2, r2, N);
    const cur = rate(st.N), zero = rate(0);
    const e1 = iso(st.mttf1, st.mttr1), e2 = iso(st.mttf2, st.mttr2), lim = 60 * Math.min(e1, e2);
    const rows = [...new Set([...CURVE_N, st.N])].sort((a, b) => a - b).map((n) => [n, n === st.N ? cur : rate(n)]);
    drawCurve(rows, [st.N, cur], lim, zero);
    const sim = simulate(Object.assign({ seed: 3, steps: 480 }, st));
    drawTrace(sim);
    const rec = lim - zero > 0.01 ? (100 * (cur - zero)) / (lim - zero) : 100;
    const tag = rec >= 70 ? ["ops-tag--success", "buffer absorbs most stops"] : rec >= 30 ? ["ops-tag--warning", "buffer absorbs some stops"] : ["ops-tag--critical", "buffer too small for these stops"];
    const f = sim.frac;
    $("line-readout").innerHTML =
      `<span class="ops-tag ${tag[0]}">${tag[1]}</span><span>Exact long-run output <strong>${cur.toFixed(2)} parts/h</strong>. ` +
      `With no buffer it would be ${zero.toFixed(2)}/h; with an endless buffer it approaches ${lim.toFixed(1)}/h. This buffer recovers ${rec.toFixed(0)}% of that gap. ` +
      `In the simulated 8-hour shift below (seed 3, after a 24-hour warm-up): ${sim.out} parts; station 1 down ${(100 * f[0][0]).toFixed(0)}%, blocked ${(100 * f[0][2]).toFixed(0)}%; station 2 down ${(100 * f[1][0]).toFixed(0)}%, starved ${(100 * f[1][2]).toFixed(0)}%. One shift is noisy; the curve is the long-run answer.</span>`;
    $("line-kpis").innerHTML = [
      ["Station 1 alone", (60 * e1).toFixed(1) + "/h"], ["Station 2 alone", (60 * e2).toFixed(1) + "/h"],
      ["No buffer", zero.toFixed(2) + "/h"], ["This buffer", cur.toFixed(2) + "/h"],
    ].map(([k, v]) => `<div class="ops-kpi"><div class="ops-label">${k}</div><div class="ops-kpi__value">${v}</div></div>`).join("");
  }
  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(refresh); };
  function syncSliders() { SL.forEach(([k, idv, fmt]) => { $(idv).value = st[k]; $(idv + "-out").textContent = fmt(st[k]); }); }
  document.querySelectorAll("[data-line-preset]").forEach((b) => b.addEventListener("click", () => { st = Object.assign({}, PRESETS[b.dataset.linePreset]); setActive(b.dataset.linePreset); syncSliders(); schedule(); }));
  SL.forEach(([k, idv, fmt]) => $(idv).addEventListener("input", (e) => { st[k] = +e.target.value; $(idv + "-out").textContent = fmt(st[k]); setActive(""); schedule(); }));
  syncSliders(); setActive("rigid");
  window.addEventListener("resize", schedule);
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  schedule();
})();
