/* Variable-lag stage linking: forge -> heat treat -> lab (simulation only).
   FIFO queues; quality from this batch's forge + soak temps. Join by fixed
   folklore lag vs cross-correlation vs batch ID. Numbers are from the sim. */
(function () {
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let spare = null;
    const n = () => {
      if (spare !== null) {
        const s = spare;
        spare = null;
        return s;
      }
      let x, y, r;
      do {
        x = 2 * u() - 1;
        y = 2 * u() - 1;
        r = x * x + y * y;
      } while (r >= 1 || r === 0);
      const f = Math.sqrt((-2 * Math.log(r)) / r);
      spare = y * f;
      return x * f;
    };
    return { u, n };
  }

  function nearest(tSrc, feat, tQuery) {
    const idx = new Int32Array(tQuery.length);
    const out = new Float64Array(tQuery.length);
    for (let i = 0; i < tQuery.length; i++) {
      const tq = tQuery[i];
      let j = 0;
      // binary search
      let lo = 0, hi = tSrc.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (tSrc[mid] < tq) lo = mid + 1;
        else hi = mid;
      }
      j = Math.max(0, Math.min(tSrc.length - 1, lo));
      let best = j, bestD = Math.abs(tSrc[j] - tq);
      if (j > 0 && Math.abs(tSrc[j - 1] - tq) < bestD) {
        best = j - 1;
        bestD = Math.abs(tSrc[j - 1] - tq);
      }
      if (j + 1 < tSrc.length && Math.abs(tSrc[j + 1] - tq) < bestD) best = j + 1;
      idx[i] = best;
      out[i] = feat[best];
    }
    return { idx, feat: out };
  }

  function fit(X0, X1, y) {
    const n = y.length;
    let s00 = 0, s01 = 0, s02 = 0, s11 = 0, s12 = 0, s22 = n;
    let t0 = 0, t1 = 0, t2 = 0;
    for (let i = 0; i < n; i++) {
      const a = X0[i], b = X1[i], yi = y[i];
      s00 += a * a; s01 += a * b; s02 += a;
      s11 += b * b; s12 += b;
      t0 += a * yi; t1 += b * yi; t2 += yi;
    }
    // Solve 3x3 for [b0,b1,b2]
    const A = [
      [s00, s01, s02],
      [s01, s11, s12],
      [s02, s12, s22],
    ];
    const rhs = [t0, t1, t2];
    for (let i = 0; i < 3; i++) {
      let p = i;
      for (let k = i + 1; k < 3; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
      [A[i], A[p]] = [A[p], A[i]];
      [rhs[i], rhs[p]] = [rhs[p], rhs[i]];
      for (let k = i + 1; k < 3; k++) {
        const f = A[k][i] / A[i][i];
        for (let j = i; j < 3; j++) A[k][j] -= f * A[i][j];
        rhs[k] -= f * rhs[i];
      }
    }
    const coef = [0, 0, 0];
    for (let i = 2; i >= 0; i--) {
      let s = rhs[i];
      for (let j = i + 1; j < 3; j++) s -= A[i][j] * coef[j];
      coef[i] = s / A[i][i];
    }
    let ssRes = 0, ssTot = 0, mean = t2 / n;
    for (let i = 0; i < n; i++) {
      const pred = coef[0] * X0[i] + coef[1] * X1[i] + coef[2];
      ssRes += (y[i] - pred) ** 2;
      ssTot += (y[i] - mean) ** 2;
    }
    const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
    const rmse = Math.sqrt(ssRes / n);
    return { r2, rmse };
  }

  function simulate(n, seed, lagMean, lagStd) {
    const R = rng(seed);
    const T_forge = new Float64Array(n);
    const T_soak = new Float64Array(n);
    const hardness = new Float64Array(n);
    const t_forge = new Float64Array(n);
    const t_lab = new Float64Array(n);
    const lag = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      T_forge[i] = 1100 + 45 * R.n();
      T_soak[i] = 900 + 25 * R.n();
      hardness[i] =
        0.09 * (T_forge[i] - 1100) + 0.035 * (T_soak[i] - 900) + 1.2 * R.n();
      t_forge[i] = i;
    }
    let raw = Math.max(1, lagMean + lagStd * R.n());
    t_lab[0] = t_forge[0] + raw;
    lag[0] = t_lab[0] - t_forge[0];
    for (let i = 1; i < n; i++) {
      raw = Math.max(1, lagMean + lagStd * R.n());
      t_lab[i] = Math.max(t_forge[i] + raw, t_lab[i - 1] + 0.5);
      lag[i] = t_lab[i] - t_forge[i];
    }
    const t_ht = new Float64Array(n);
    for (let i = 0; i < n; i++) t_ht[i] = t_forge[i] + 0.55 * lag[i];
    return { T_forge, T_soak, hardness, t_forge, t_ht, t_lab, lag, n };
  }

  function evaluate(sim, assumed) {
    const { T_forge, T_soak, hardness, t_forge, t_ht, t_lab, n } = sim;
    const oracle = fit(T_forge, T_soak, hardness);

    const fxF = nearest(t_forge, T_forge, Float64Array.from(t_lab, (t) => t - assumed));
    const fxS = nearest(t_ht, T_soak, Float64Array.from(t_lab, (t) => t - assumed * 0.45));
    const fixed = fit(fxF.feat, fxS.feat, hardness);
    let wrongFx = 0;
    for (let i = 0; i < n; i++) if (fxF.idx[i] !== i) wrongFx++;

    let bestL = 0, bestC = -1;
    const corrCurve = [];
    const hi = Math.max(40, Math.ceil(sim.lag.reduce((a, b) => a + b, 0) / n + 8));
    for (let L = 0; L <= hi; L++) {
      const tryF = nearest(t_forge, T_forge, Float64Array.from(t_lab, (t) => t - L));
      // Pearson
      let mx = 0, my = 0;
      for (let i = 0; i < n; i++) { mx += tryF.feat[i]; my += hardness[i]; }
      mx /= n; my /= n;
      let num = 0, dx = 0, dy = 0;
      for (let i = 0; i < n; i++) {
        const a = tryF.feat[i] - mx, b = hardness[i] - my;
        num += a * b; dx += a * a; dy += b * b;
      }
      const c = Math.abs(num / Math.sqrt(dx * dy));
      corrCurve.push({ L, c });
      if (c > bestC) { bestC = c; bestL = L; }
    }
    const xcF = nearest(t_forge, T_forge, Float64Array.from(t_lab, (t) => t - bestL));
    const xcS = nearest(t_ht, T_soak, Float64Array.from(t_lab, (t) => t - bestL * 0.45));
    const xcorr = fit(xcF.feat, xcS.feat, hardness);
    let wrongXc = 0;
    for (let i = 0; i < n; i++) if (xcF.idx[i] !== i) wrongXc++;

    let lagMean = 0, lagStd = 0;
    for (let i = 0; i < n; i++) lagMean += sim.lag[i];
    lagMean /= n;
    for (let i = 0; i < n; i++) lagStd += (sim.lag[i] - lagMean) ** 2;
    lagStd = Math.sqrt(lagStd / n);

    return {
      oracle, fixed, xcorr,
      wrongFx: wrongFx / n, wrongXc: wrongXc / n,
      bestL, bestC, assumed, lagMean, lagStd, corrCurve,
      links: { fixed: fxF.idx, xcorr: xcF.idx },
      sim,
    };
  }

  const cache = {};
  function run(st) {
    const key = `${st.n}|${st.seed}|${st.lagMean}|${st.lagStd}|${st.assumed}`;
    if (!cache[key]) {
      const sim = simulate(st.n, st.seed, st.lagMean, st.lagStd);
      cache[key] = evaluate(sim, st.assumed);
    }
    return cache[key];
  }

  window.LagSim = { simulate, evaluate, run };

  if (typeof document === "undefined" || !document.getElementById("lag-chart")) return;

  const t = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  const presets = {
    steady: { n: 400, seed: 1, lagMean: 15, lagStd: 0.4, assumed: 5 },
    folklore: { n: 400, seed: 1, lagMean: 15, lagStd: 0.4, assumed: 15 },
    swing: { n: 400, seed: 3, lagMean: 15, lagStd: 5.0, assumed: 5 },
    mild: { n: 400, seed: 2, lagMean: 15, lagStd: 2.0, assumed: 5 },
  };
  let state = Object.assign({}, presets.steady);

  function setActive(id) {
    document.querySelectorAll("[data-lag-preset]").forEach((b) => {
      b.setAttribute("aria-pressed", b.getAttribute("data-lag-preset") === id ? "true" : "false");
    });
  }

  function draw(res) {
    const canvas = $("lag-chart");
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 640;
    const h = 220;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const ink = t("--text-primary");
    const muted = t("--text-muted");
    const accent = t("--accent-500");
    const warn = t("--warning-text");
    const ok = t("--success");
    const grid = t("--border");
    const pad = { l: 44, r: 16, t: 16, b: 36 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;

    // Left: correlation vs lag; Right: link correctness for first 40 batches
    const mid = pad.l + iw * 0.55;
    const curve = res.corrCurve;
    let cMax = 0.01;
    curve.forEach((p) => { if (p.c > cMax) cMax = p.c; });
    const Lmax = curve.length - 1;

    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = pad.t + (ih * i) / 4;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(mid - 12, y); ctx.stroke();
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    curve.forEach((p, i) => {
      const x = pad.l + (iw * 0.55 - 12) * (p.L / Math.max(Lmax, 1));
      const y = pad.t + ih * (1 - p.c / cMax);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    // Folklore and best markers
    const xAss = pad.l + (iw * 0.55 - 12) * (res.assumed / Math.max(Lmax, 1));
    const xBest = pad.l + (iw * 0.55 - 12) * (res.bestL / Math.max(Lmax, 1));
    ctx.strokeStyle = warn; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(xAss, pad.t); ctx.lineTo(xAss, pad.t + ih); ctx.stroke();
    ctx.strokeStyle = ok; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(xBest, pad.t); ctx.lineTo(xBest, pad.t + ih); ctx.stroke();

    ctx.fillStyle = muted;
    ctx.font = "12px system-ui, sans-serif";
    ctx.fillText("|corr| vs assumed lag", pad.l, pad.t - 2);
    ctx.fillText("0", pad.l - 18, pad.t + ih);
    ctx.fillText(cMax.toFixed(2), pad.l - 36, pad.t + 10);
    ctx.fillText("L→", mid - 28, pad.t + ih + 18);
    ctx.fillStyle = warn; ctx.fillText("folklore", Math.min(xAss, mid - 70), pad.t + ih + 30);
    ctx.fillStyle = ok; ctx.fillText("xcorr best", Math.min(xBest, mid - 70), pad.t + 12);

    // Right panel: first 48 batches, green if correct link
    const nShow = 48;
    const bx0 = mid + 8, bw = w - pad.r - bx0;
    const cellW = bw / nShow, cellH = ih / 3;
    const rows = [
      { label: "true ID", color: ok, idx: null },
      { label: "fixed", color: warn, idx: res.links.fixed },
      { label: "xcorr", color: accent, idx: res.links.xcorr },
    ];
    ctx.fillStyle = muted;
    ctx.fillText("First 48 lab joins (green = correct batch)", bx0, pad.t - 2);
    rows.forEach((row, ri) => {
      const y = pad.t + ri * cellH;
      ctx.fillStyle = muted;
      ctx.fillText(row.label, bx0 - 2, y + 12);
      for (let i = 0; i < nShow; i++) {
        const linked = row.idx ? row.idx[i] : i;
        const okLink = linked === i;
        ctx.fillStyle = okLink ? ok : (ri === 0 ? ok : warn);
        ctx.globalAlpha = okLink || ri === 0 ? 0.85 : 0.35;
        ctx.fillRect(bx0 + i * cellW, y + 16, Math.max(1, cellW - 1), cellH - 20);
      }
      ctx.globalAlpha = 1;
    });
  }

  function render() {
    const res = run(state);
    draw(res);
    const pct = (x) => (100 * x).toFixed(0) + "%";
    $("lag-readout").innerHTML =
      `<p><strong>Queues:</strong> lag mean ${res.lagMean.toFixed(1)} · std ${res.lagStd.toFixed(2)} · folklore L=${res.assumed}. ` +
      `<strong>Oracle ID</strong> R² ${res.oracle.r2.toFixed(3)}. ` +
      `<strong>Fixed L=${res.assumed}</strong> R² ${res.fixed.r2.toFixed(3)}, wrong links ${pct(res.wrongFx)}. ` +
      `<strong>Xcorr L=${res.bestL}</strong> R² ${res.xcorr.r2.toFixed(3)}, wrong links ${pct(res.wrongXc)}, |corr|=${res.bestC.toFixed(3)}. ` +
      `Simulation only.</p>`;
    $("lag-kpis").innerHTML = `
      <div class="ops-kpi"><div class="ops-label">Oracle R²</div><div class="ops-kpi__value">${res.oracle.r2.toFixed(2)}</div></div>
      <div class="ops-kpi"><div class="ops-label">Fixed R²</div><div class="ops-kpi__value">${res.fixed.r2.toFixed(2)}</div></div>
      <div class="ops-kpi"><div class="ops-label">Xcorr R²</div><div class="ops-kpi__value">${res.xcorr.r2.toFixed(2)}</div></div>
      <div class="ops-kpi"><div class="ops-label">|corr| peak</div><div class="ops-kpi__value">${res.bestC.toFixed(2)}</div></div>`;
    $("lag-std-out").textContent = state.lagStd.toFixed(1);
    $("lag-assumed-out").textContent = String(state.assumed);
  }

  document.querySelectorAll("[data-lag-preset]").forEach((b) => {
    b.addEventListener("click", () => {
      const id = b.getAttribute("data-lag-preset");
      state = Object.assign({}, presets[id]);
      $("lag-std").value = String(state.lagStd);
      $("lag-assumed").value = String(state.assumed);
      setActive(id);
      render();
    });
  });
  $("lag-std").addEventListener("input", () => {
    state.lagStd = parseFloat($("lag-std").value);
    setActive("");
    render();
  });
  $("lag-assumed").addEventListener("input", () => {
    state.assumed = parseInt($("lag-assumed").value, 10);
    setActive("");
    render();
  });
  window.addEventListener("learning:themechange", render);
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  window.addEventListener("resize", render);
  setActive("steady");
  render();
})();
