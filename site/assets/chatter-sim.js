/* Stability lobe diagram: pedagogical SDOF regenerative chatter (Yue/Tlusty).
   Mirrors chatter-exercise.py. Simulation only. */
(function () {
  const FN0 = 800, ZETA0 = 0.02, K0 = 2e7, KS0 = 700e6, NT0 = 4;

  function frf(r, K, zeta) {
    const denom = (1 - r * r) ** 2 + (2 * zeta * r) ** 2;
    return { GR: (1 - r * r) / (K * denom), GI: (-2 * zeta * r) / (K * denom) };
  }
  function bLim(r, K, zeta, ks) {
    const { GR } = frf(r, K, zeta);
    if (GR >= 0) return Infinity;
    return -1 / (2 * ks * GR);
  }
  function bMin(K, zeta, ks) {
    return 2 * K * zeta * (1 + zeta) / ks;
  }
  function lobePoints(nLobe, o) {
    const fn = o.fn, K = o.K, zeta = o.zeta, ks = o.ks, nt = o.nt;
    const pts = [];
    for (let i = 0; i < 140; i++) {
      const r = 1.01 + (1.45 - 1.01) * i / 139;
      const { GR, GI } = frf(r, K, zeta);
      if (GR >= -1e-18) continue;
      const eps = Math.PI + 2 * Math.atan(GI / GR);
      const f = r * fn;
      const denom = nLobe + eps / (2 * Math.PI);
      if (denom <= 0) continue;
      const rpm = 60 * (f / denom) / nt;
      const b = bLim(r, K, zeta, ks) * 1000;
      if (rpm >= 500 && rpm <= 18000 && isFinite(b) && b > 0) pts.push({ rpm, b });
    }
    pts.sort((a, b) => a.rpm - b.rpm);
    return pts;
  }
  function build(o) {
    const opts = {
      fn: o.fn ?? FN0, zeta: o.zeta ?? ZETA0, K: o.K ?? K0, ks: o.ks ?? KS0, nt: o.nt ?? NT0,
    };
    const lobes = [];
    for (let n = 0; n < 5; n++) lobes.push(lobePoints(n, opts));
    return { ...opts, lobes, bMinMm: bMin(opts.K, opts.zeta, opts.ks) * 1000 };
  }

  window.ChatterSim = { build, bMin, frf, bLim, FN0, ZETA0, NT0 };

  if (typeof document === "undefined" || !document.getElementById("chatter-chart")) return;

  const tok = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  const presets = {
    base: { fn: 800, zeta: 0.02, nt: 4 },
    damp: { fn: 800, zeta: 0.04, nt: 4 },
    teeth: { fn: 800, zeta: 0.02, nt: 6 },
    soft: { fn: 550, zeta: 0.02, nt: 4 },
  };
  let state = Object.assign({}, presets.base);
  let active = "base";
  let marker = { rpm: 9000, depth: 4 };

  function setActive(id) {
    active = id;
    document.querySelectorAll("[data-chatter-preset]").forEach((b) => {
      b.setAttribute("aria-pressed", b.getAttribute("data-chatter-preset") === id ? "true" : "false");
    });
  }

  function stableAt(res, rpm, depth) {
    // Below every lobe near this rpm, or below b_min
    if (depth <= res.bMinMm) return true;
    let minLobe = Infinity;
    res.lobes.forEach((pts) => {
      if (!pts.length) return;
      let best = pts[0], bd = Math.abs(pts[0].rpm - rpm);
      for (let i = 1; i < pts.length; i++) {
        const d = Math.abs(pts[i].rpm - rpm);
        if (d < bd) { bd = d; best = pts[i]; }
      }
      if (bd < 120) minLobe = Math.min(minLobe, best.b);
    });
    if (!isFinite(minLobe)) return depth <= res.bMinMm;
    return depth < minLobe;
  }

  function draw(res) {
    const canvas = $("chatter-chart");
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 640, h = 260;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const pad = { l: 48, r: 14, t: 14, b: 32 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const rpmMin = 1000, rpmMax = 16000, bMax = 16;
    const x = (rpm) => pad.l + ((rpm - rpmMin) / (rpmMax - rpmMin)) * iw;
    const y = (b) => pad.t + ih - (b / bMax) * ih;

    ctx.strokeStyle = tok("--border");
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, pad.t + ih); ctx.lineTo(pad.l + iw, pad.t + ih);
    ctx.stroke();

    // unconditional band
    ctx.fillStyle = tok("--success");
    ctx.globalAlpha = 0.12;
    ctx.fillRect(pad.l, y(res.bMinMm), iw, pad.t + ih - y(res.bMinMm));
    ctx.globalAlpha = 1;

    const colors = [tok("--accent-500"), tok("--text-primary"), tok("--warning-text"), tok("--success"), tok("--text-muted")];
    res.lobes.forEach((pts, i) => {
      if (pts.length < 2) return;
      ctx.strokeStyle = colors[i % colors.length];
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      pts.forEach((p, j) => {
        const X = x(p.rpm), Y = y(Math.min(p.b, bMax));
        if (j === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
      });
      ctx.stroke();
    });

    // marker
    const ok = stableAt(res, marker.rpm, marker.depth);
    ctx.fillStyle = ok ? tok("--success") : tok("--critical-text") || tok("--warning-text");
    ctx.beginPath();
    ctx.arc(x(marker.rpm), y(marker.depth), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = tok("--text-primary");
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = tok("--text-muted");
    ctx.font = `12px ${tok("--font-sans")}`;
    ctx.fillText("1k rpm", pad.l, h - 10);
    ctx.fillText("16k", pad.l + iw - 22, h - 10);
    ctx.fillText("0", 18, y(0) + 4);
    ctx.fillText(bMax + " mm", 4, y(bMax) + 4);
    ctx.fillText("b_min " + res.bMinMm.toFixed(2) + " mm", pad.l + 8, y(res.bMinMm) - 6);
  }

  function readout(res) {
    const ok = stableAt(res, marker.rpm, marker.depth);
    $("chatter-readout").textContent =
      `Marker at ${marker.rpm.toFixed(0)} rpm, depth ${marker.depth.toFixed(2)} mm → ${ok ? "STABLE (below lobes / b_min)" : "UNSTABLE (above a lobe)"}. ` +
      `fn=${res.fn} Hz · ζ=${res.zeta} · ${res.nt} teeth · b_min=${res.bMinMm.toFixed(3)} mm.`;
    $("chatter-kpis").innerHTML = [
      ["Natural freq", res.fn + " Hz"],
      ["Damping ζ", String(res.zeta)],
      ["Teeth", String(res.nt)],
      ["b_min", res.bMinMm.toFixed(3) + " mm"],
      ["Marker", ok ? "stable" : "chatter"],
    ].map(([k, v]) => `<div class="ops-kpi"><div class="ops-label">${k}</div><div class="ops-kpi__value">${v}</div></div>`).join("");
  }

  function refresh() {
    const res = build(state);
    draw(res);
    readout(res);
  }
  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(refresh); };

  document.querySelectorAll("[data-chatter-preset]").forEach((b) => {
    b.addEventListener("click", () => {
      const id = b.getAttribute("data-chatter-preset");
      state = Object.assign({}, presets[id]);
      setActive(id);
      $("chatter-rpm").value = marker.rpm;
      $("chatter-depth").value = marker.depth;
      schedule();
    });
  });
  $("chatter-rpm").addEventListener("input", (e) => {
    marker.rpm = +e.target.value;
    $("chatter-rpm-out").textContent = marker.rpm + " rpm";
    schedule();
  });
  $("chatter-depth").addEventListener("input", (e) => {
    marker.depth = +e.target.value;
    $("chatter-depth-out").textContent = marker.depth.toFixed(1) + " mm";
    schedule();
  });
  $("chatter-rpm-out").textContent = marker.rpm + " rpm";
  $("chatter-depth-out").textContent = marker.depth.toFixed(1) + " mm";
  setActive("base");
  window.addEventListener("resize", schedule);
  window.addEventListener("learning:themechange", schedule);
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  schedule();
})();
