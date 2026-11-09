/* CNC machine inside out: two educational widgets.
   1. XY circle test: per-axis P position loop + first-order velocity loop + optional feedforward,
      backlash dead band with compensation, semi-closed vs closed feedback, ballscrew growth.
   2. Spindle budget: Sandvik-style cutting power and torque, illustrative drag, efficiency and auxiliaries,
      against a constant-torque / constant-power envelope.
   Mirrors assets/cnc-inside-exercise.py. Educational models only, not tuning or design tools. */
(function () {
  const ALPHA = 11.5e-6; // 1/K, steel
  const sgn = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);

  function axisRun(xr, vr, dt, o) {
    const Kv = o.Kv ?? 30, tau = o.tau ?? 0.004, kff = o.kff ?? 0, b = o.backlash ?? 0, comp = o.comp ?? 0;
    const closed = !!o.closed, dT = o.dT ?? 0, xf = o.xFixed ?? -300;
    const n = xr.length, out = new Float64Array(n), gap = b / 2, scale = 1 + ALPHA * dT;
    let xm = xr[0], vm = vr[0], last = sgn(vr[0]) || 1, xtn = xm - (sgn(vr[0]) || 0) * gap;
    for (let k = 0; k < n; k++) {
      const d = sgn(vr[k]) || last; last = d;
      const xt = xf + (xtn - xf) * scale;
      out[k] = xt;
      const fb = closed ? xt : xm, target = closed ? xr[k] : xr[k] + (d * comp) / 2;
      const vc = Kv * (target - fb) + kff * vr[k];
      vm += ((vc - vm) * dt) / tau; xm += vm * dt;
      if (xm - xtn > gap) xtn = xm - gap; else if (xtn - xm > gap) xtn = xm + gap;
    }
    return out;
  }

  function circleTest(o) {
    const R = o.R ?? 25, feed = o.feed ?? 2000, revs = 1.5, dt = o.dt ?? 2e-4;
    const v = feed / 60, w = v / R, T = (revs * 2 * Math.PI) / w, n = Math.floor(T / dt);
    const xr = new Float64Array(n), yr = new Float64Array(n), vx = new Float64Array(n), vy = new Float64Array(n), th = new Float64Array(n);
    for (let k = 0; k < n; k++) { const a = w * k * dt; th[k] = a; xr[k] = R * Math.cos(a); yr[k] = R * Math.sin(a); vx[k] = -R * w * Math.sin(a); vy[k] = R * w * Math.cos(a); }
    const xa = axisRun(xr, vx, dt, o.X || {}), ya = axisRun(yr, vy, dt, o.Y || {});
    const k0 = Math.ceil(((revs - 1) * 2 * Math.PI) / w / dt);
    // least-squares circle fit (normal equations of [2x 2y 1] c = x^2 + y^2)
    let S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0];
    for (let k = k0; k < n; k++) {
      const r = [2 * xa[k], 2 * ya[k], 1], z = xa[k] * xa[k] + ya[k] * ya[k];
      for (let i = 0; i < 3; i++) { B[i] += r[i] * z; for (let j = 0; j < 3; j++) S[i][j] += r[i] * r[j]; }
    }
    const c = solve3(S, B), x0 = c[0], y0 = c[1];
    const ang = [], raw = [], fit = [];
    let sum = 0, mn = Infinity, mx = -Infinity;
    for (let k = k0; k < n; k++) {
      const rr = Math.hypot(xa[k], ya[k]), rf = Math.hypot(xa[k] - x0, ya[k] - y0);
      ang.push(th[k] % (2 * Math.PI)); raw.push((rr - R) * 1000); fit.push((rf - R) * 1000);
      sum += rr; mn = Math.min(mn, rf); mx = Math.max(mx, rf);
    }
    return { ang, raw, fit, size: (sum / (n - k0) - R) * 1000, circ: (mx - mn) * 1000, cx: x0 * 1000, cy: y0 * 1000, w };
  }
  function solve3(A, b) {
    const M = A.map((r, i) => [...r, b[i]]);
    for (let i = 0; i < 3; i++) {
      let p = i; for (let r = i + 1; r < 3; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
      [M[i], M[p]] = [M[p], M[i]];
      for (let r = 0; r < 3; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c < 4; c++) M[r][c] -= f * M[i][c]; }
    }
    return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
  }

  function spindle(o) {
    const n = o.n, D = o.D ?? 63, z = o.z ?? 5, fz = o.fz ?? 0.15, ap = o.ap ?? 3, kc = o.kc ?? 2000, eta = o.eta ?? 0.85;
    const ae = Math.min(o.ae ?? 40, D);
    const Pr = o.Prated ?? 15, nb = o.nBase ?? 1500, Paux = o.Paux ?? 0.3;
    const vf = fz * z * n, Pc = (ae * ap * vf * kc) / 60e6, Mc = (Pc * 30e3) / (Math.PI * n);
    const Tr = (Pr * 1e3) / ((2 * Math.PI * nb) / 60), Tav = n <= nb ? Tr : (Pr * 1e3) / ((2 * Math.PI * n) / 60);
    const Pdrag = 0.1 + (0.1 * n) / 1000, Psh = Pc + Pdrag, Tsh = (Psh * 30e3) / (Math.PI * n), Pin = Psh / eta + Paux;
    return { vf, Q: (ap * ae * vf) / 1000, Pc, Mc, Tr, Tav, Pdrag, Psh, Tsh, Pin, Ploss: Psh / eta - Psh, Paux, load: (100 * Tsh) / Tav, share: Pc / Pin, ae, clamped: (o.ae ?? 40) > D, D };
  }

  const api = { axisRun, circleTest, spindle, ALPHA };
  if (typeof module !== "undefined") module.exports = api;
  if (typeof window !== "undefined") window.CncSim = api;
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

  /* ---------- widget 1: circle test ---------- */
  if ($("cnc-circle")) {
    const P = {
      plain: { feed: 2000, Kv: 30, mis: 0, kff: 0, b: 0, comp: 0, dT: 0, closed: 0 },
      ff: { feed: 2000, Kv: 30, mis: 0, kff: 1, b: 0, comp: 0, dT: 0, closed: 0 },
      mismatch: { feed: 2000, Kv: 30, mis: -5, kff: 0, b: 0, comp: 0, dT: 0, closed: 0 },
      mismatchff: { feed: 2000, Kv: 30, mis: -5, kff: 1, b: 0, comp: 0, dT: 0, closed: 0 },
      backlash: { feed: 2000, Kv: 30, mis: 0, kff: 1, b: 10, comp: 0, dT: 0, closed: 0 },
      comp: { feed: 2000, Kv: 30, mis: 0, kff: 1, b: 10, comp: 10, dT: 0, closed: 0 },
      worn: { feed: 2000, Kv: 30, mis: 0, kff: 1, b: 14, comp: 10, dT: 0, closed: 0 },
      thermal: { feed: 2000, Kv: 30, mis: 0, kff: 1, b: 0, comp: 0, dT: 5, closed: 0 },
      scale: { feed: 2000, Kv: 30, mis: 0, kff: 1, b: 10, comp: 0, dT: 5, closed: 1 },
    };
    const SL = [
      ["feed", "cnc-feed", (v) => String(v)], ["Kv", "cnc-kv", (v) => String(v)], ["mis", "cnc-mis", (v) => (v > 0 ? "+" : "") + v],
      ["kff", "cnc-kff", (v) => v.toFixed(2)], ["b", "cnc-b", (v) => String(v)], ["comp", "cnc-comp", (v) => String(v)],
      ["dT", "cnc-dt", (v) => v.toFixed(1)], ["closed", "cnc-closed", (v) => (v ? "scale" : "motor")],
    ];
    let st = Object.assign({}, P.plain);
    const setActive = (id) => document.querySelectorAll("[data-cnc-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cncPreset === id ? "true" : "false"));
    function draw(r) {
      const h = 340, [ctx, w] = sizeCanvas($("cnc-circle"), h);
      const cx = w / 2, cy = h / 2 + 4, R0 = Math.min(w, h) * 0.3;
      const all = r.fit.concat(r.raw).map(Math.abs), mx = Math.max(2, ...all);
      const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500]; const div = steps.find((s) => s * 3 >= mx) || 1000;
      const pxPer = (R0 * 0.16) / div, rad = (e) => R0 + e * pxPer;
      ctx.strokeStyle = tok("--border"); ctx.lineWidth = 1;
      for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.arc(cx, cy, rad(k * div), 0, 2 * Math.PI); ctx.globalAlpha = k ? 0.6 : 1; ctx.stroke(); }
      ctx.globalAlpha = 1;
      ctx.fillStyle = tok("--text-muted"); ctx.fillText("0", cx + R0 * 0.71 + 3, cy - R0 * 0.71 - 3);
      ctx.beginPath(); ctx.moveTo(cx - R0 * 1.55, cy); ctx.lineTo(cx + R0 * 1.55, cy); ctx.moveTo(cx, cy - R0 * 1.55); ctx.lineTo(cx, cy + R0 * 1.55); ctx.stroke();
      const trace = (arr, col, dash) => {
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash(dash); ctx.beginPath();
        for (let i = 0; i < arr.length; i += 4) { const a = r.ang[i], q = rad(arr[i]), X = cx + q * Math.cos(a), Y = cy - q * Math.sin(a); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); }
        ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
      };
      trace(r.raw, tok("--warning"), [5, 4]);
      trace(r.fit, tok("--accent-500"), []);
      ctx.fillStyle = tok("--text-muted");
      ctx.fillText("X+", cx + R0 * 1.55 - 18, cy - 6); ctx.fillText("Y+", cx + 6, cy - R0 * 1.55 + 12);
      ctx.fillText(`rings every ${div} µm (radial error magnified)`, 8, h - 8);
      ctx.fillStyle = tok("--accent-500"); ctx.fillText("— centred (ballbar view)", 8, 16);
      ctx.fillStyle = tok("--warning"); ctx.fillText("- - about commanded centre", 8, 32);
    }
    function refresh() {
      const Y = { Kv: st.Kv * (1 + st.mis / 100), kff: st.kff, closed: !!st.closed };
      const X = { Kv: st.Kv, kff: st.kff, backlash: st.b / 1000, comp: st.comp / 1000, dT: st.dT, closed: !!st.closed };
      const r = circleTest({ feed: st.feed, X, Y });
      draw(r);
      const v = st.feed / 60, fe = ((1 - st.kff) * v) / st.Kv * 1000, sh = Math.hypot(r.cx, r.cy);
      const tag = r.circ < 3 ? ["ops-tag--success", "round within 3 µm"] : r.circ < 10 ? ["ops-tag--warning", "visible shape error"] : ["ops-tag--critical", "large shape error"];
      $("cnc-readout").innerHTML = `<span class="ops-tag ${tag[0]}">${tag[1]}</span><span>R 25 mm circle, counter-clockwise at ${st.feed} mm/min. Circularity after centring <strong>${r.circ.toFixed(1)} µm</strong>; size error <strong>${r.size >= 0 ? "+" : ""}${r.size.toFixed(1)} µm</strong> on radius; centre shift <strong>${sh.toFixed(1)} µm</strong>, which a ballbar's centring hides but a bore position would show. On a straight line at this feed this model lags by (1 − k<sub>ff</sub>)·v/K<sub>v</sub> = ${fe >= 1000 ? (fe / 1000).toFixed(2) + " mm" : fe.toFixed(0) + " µm"}.</span>`;
      $("cnc-kpis").innerHTML = kpis([["Circularity", r.circ.toFixed(1) + " µm"], ["Size (radius)", (r.size >= 0 ? "+" : "") + r.size.toFixed(1) + " µm"], ["Centre shift", sh.toFixed(1) + " µm"], ["Line lag", fe >= 1000 ? (fe / 1000).toFixed(2) + " mm" : fe.toFixed(0) + " µm"]]);
    }
    const sched = raf(refresh);
    const sync = () => SL.forEach(([k, id, f]) => { $(id).value = st[k]; $(id + "-out").textContent = f(st[k]); });
    document.querySelectorAll("[data-cnc-preset]").forEach((b) => b.addEventListener("click", () => { st = Object.assign({}, P[b.dataset.cncPreset]); setActive(b.dataset.cncPreset); sync(); sched(); }));
    SL.forEach(([k, id, f]) => $(id).addEventListener("input", (e) => { st[k] = +e.target.value; $(id + "-out").textContent = f(st[k]); setActive(""); sched(); }));
    sync(); setActive("plain");
    window.addEventListener("resize", sched);
    new MutationObserver(sched).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    sched();
  }

  /* ---------- widget 2: spindle budget ---------- */
  if ($("spin-env")) {
    const P = {
      rough: { n: 1000, fz: 0.15, ap: 3, ae: 40, kc: 2000, D: 63, z: 5 },
      slow: { n: 250, fz: 0.6, ap: 3, ae: 40, kc: 2000, D: 63, z: 5 },
      finish: { n: 8000, fz: 0.05, ap: 0.3, ae: 10, kc: 2000, D: 20, z: 4 },
      wear: { n: 1000, fz: 0.15, ap: 3, ae: 40, kc: 2500, D: 63, z: 5 },
      stock: { n: 1000, fz: 0.15, ap: 3, ae: 50, kc: 2000, D: 63, z: 5 },
    };
    const SL = [["n", "spin-n", (v) => String(v)], ["fz", "spin-fz", (v) => v.toFixed(2)], ["ap", "spin-ap", (v) => v.toFixed(1)], ["ae", "spin-ae", (v) => String(v)], ["kc", "spin-kc", (v) => String(v)]];
    let st = Object.assign({}, P.rough);
    const setActive = (id) => document.querySelectorAll("[data-spin-preset]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.spinPreset === id ? "true" : "false"));
    function drawEnv(s) {
      const h = 230, [ctx, w] = sizeCanvas($("spin-env"), h);
      const pad = { l: 44, r: 14, t: 14, b: 36 }, iw = w - pad.l - pad.r, ih = h - pad.t - pad.b, nMax = 12000, tMax = 130;
      const X = (n) => pad.l + (n / nMax) * iw, Y = (t) => pad.t + ih - (Math.min(t, tMax) / tMax) * ih;
      ctx.strokeStyle = tok("--border"); ctx.lineWidth = 1; ctx.fillStyle = tok("--text-muted");
      for (let t = 0; t <= 120; t += 30) { ctx.beginPath(); ctx.moveTo(pad.l, Y(t)); ctx.lineTo(pad.l + iw, Y(t)); ctx.stroke(); ctx.fillText(String(t), 10, Y(t) + 4); }
      for (let n = 0; n <= nMax; n += 3000) { const t = String(n), tw = ctx.measureText(t).width; ctx.fillText(t, Math.min(X(n) - tw / 2, w - tw - 2), pad.t + ih + 15); }
      ctx.fillText("spindle speed, rpm · torque, N m", pad.l, h - 4);
      ctx.strokeStyle = tok("--text-secondary"); ctx.lineWidth = 2; ctx.beginPath();
      for (let n = 50; n <= nMax; n += 50) { const T = n <= 1500 ? s.Tr : (15e3 * 60) / (2 * Math.PI * n); n === 50 ? ctx.moveTo(X(n), Y(T)) : ctx.lineTo(X(n), Y(T)); }
      ctx.stroke(); ctx.fillStyle = tok("--text-secondary"); ctx.fillText("available torque (15 kW, base 1500 rpm)", X(1700), Y(s.Tr) - 6);
      const dot = (T, col, lab) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X(st.n), Y(T), 5, 0, 7); ctx.fill(); if (lab) { const tx = X(st.n) + 8 + 150 > w ? X(st.n) - 158 : X(st.n) + 8; ctx.fillText(lab, tx, Y(T) - 6); } };
      dot(s.Tsh, s.load > 100 ? tok("--critical") : tok("--accent-500"), `shaft ${s.Tsh.toFixed(1)} N m${s.Tsh > tMax ? " (off scale)" : ""}`);
    }
    function drawBar(s) {
      const h = 92, [ctx, w] = sizeCanvas($("spin-bar"), h);
      const pad = 8, iw = w - 2 * pad, tot = Math.max(s.Pin, 0.01), parts = [["cutting", s.Pc, tok("--accent-500")], ["drag", s.Pdrag, tok("--warning")], ["drive losses", s.Ploss, tok("--critical")], ["auxiliaries", s.Paux, tok("--text-muted")]];
      let x = pad;
      parts.forEach(([, v, c]) => { const ww = (v / tot) * iw; ctx.fillStyle = c; ctx.globalAlpha = 0.85; ctx.fillRect(x, 10, ww, 26); x += ww; });
      ctx.globalAlpha = 1; let lx = pad, ly = 56;
      parts.forEach(([lab, v, c]) => { const t = `${lab} ${v.toFixed(2)} kW`, tw = ctx.measureText(t).width + 26; if (lx + tw > w) { lx = pad; ly += 18; } ctx.fillStyle = c; ctx.fillRect(lx, ly - 9, 10, 10); ctx.fillStyle = tok("--text-secondary"); ctx.fillText(t, lx + 14, ly); lx += tw; });
    }
    function refresh() {
      const s = spindle(st);
      drawEnv(s); drawBar(s);
      const tag = s.load > 100 ? ["ops-tag--critical", "torque limit exceeded"] : s.share < 0.3 ? ["ops-tag--warning", "cutting is a small share of the reading"] : ["ops-tag--success", "cutting dominates the reading"];
      $("spin-readout").innerHTML = `<span class="ops-tag ${tag[0]}">${tag[1]}</span><span>Table feed ${s.vf.toFixed(0)} mm/min, removal at the actual engagement ${s.Q.toFixed(1)} cm³/min. Net cutting power <strong>${s.Pc.toFixed(2)} kW</strong>, cutting torque ${s.Mc.toFixed(1)} N m. Shaft torque ${s.Tsh.toFixed(1)} of ${s.Tav.toFixed(1)} N m available: <strong>load ${s.load.toFixed(0)}%</strong>. Electrical input about ${s.Pin.toFixed(2)} kW, of which cutting is ${(100 * s.share).toFixed(0)}%.${s.clamped ? " Width of cut is limited to the cutter diameter (" + s.D + " mm)." : ""}</span>`;
      $("spin-kpis").innerHTML = kpis([["Cutting power", s.Pc.toFixed(2) + " kW"], ["Shaft torque", s.Tsh.toFixed(1) + " N m"], ["Load (torque)", s.load.toFixed(0) + "%"], ["Input power", s.Pin.toFixed(2) + " kW"]]);
    }
    const sched = raf(refresh);
    const sync = () => SL.forEach(([k, id, f]) => { $(id).value = st[k]; $(id + "-out").textContent = f(st[k]); });
    document.querySelectorAll("[data-spin-preset]").forEach((b) => b.addEventListener("click", () => { st = Object.assign({}, P[b.dataset.spinPreset]); setActive(b.dataset.spinPreset); sync(); sched(); }));
    SL.forEach(([k, id, f]) => $(id).addEventListener("input", (e) => { st[k] = +e.target.value; $(id + "-out").textContent = f(st[k]); setActive(""); sched(); }));
    sync(); setActive("rough");
    window.addEventListener("resize", sched);
    new MutationObserver(sched).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    sched();
  }
})();
