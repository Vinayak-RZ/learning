/* CNC adaptive feed override: toy spindle-load plant + FO loop.
   Mirrors cnc-adaptive-exercise.py. Simulation only. */
(function () {
  const FO_MIN = 30, FO_MAX = 150, TARGET0 = 80, K_LOAD = 1.15, GAIN = 0.45, DT = 0.05, EXTREME = 118;

  function engagement(kind, t) {
    if (kind === "air_then_cut") {
      if (t < 1) return 0.02;
      if (t < 1.4) return 0.02 + 0.85 * (t - 1) / 0.4;
      if (t < 4) return 0.87;
      if (t < 5) return 0.87 - 0.5 * (t - 4);
      return 0.37;
    }
    if (kind === "hard_skin") {
      if (t < 0.8) return 0.78;
      if (t < 3.5) return 0.52;
      return 0.38;
    }
    if (kind === "light_finish") return 0.22 + 0.05 * Math.sin(2.2 * t);
    if (kind === "breakage") {
      if (t < 2) return 0.6;
      if (t < 2.15) return 0.6 + 2.2 * (t - 2) / 0.15;
      return 0.05;
    }
    return 0.5;
  }

  function simulate(o) {
    const kind = o.kind || "air_then_cut";
    const target = o.target ?? TARGET0;
    const foMin = o.foMin ?? FO_MIN;
    const foMax = o.foMax ?? FO_MAX;
    const hardness = o.hardness ?? 1;
    const wear = o.wear ?? 1;
    const T = o.T ?? 6;
    const n = Math.floor(T / DT) + 1;
    let fo = 100, held = false, tHold = null;
    const t = [], load = [], fos = [], eng = [];
    for (let i = 0; i < n; i++) {
      const ti = i * DT;
      const e = engagement(kind, ti);
      let L = 0;
      if (held) {
        fo = 0;
      } else {
        L = K_LOAD * e * hardness * wear * (fo / 100) * 100;
        if (L >= EXTREME) {
          held = true; tHold = ti; fo = 0; L = 0;
        } else {
          const cmd = L > 1e-6 ? fo + GAIN * (target - L) : fo + GAIN * 8;
          fo = Math.max(foMin, Math.min(foMax, cmd));
          L = K_LOAD * e * hardness * wear * (fo / 100) * 100;
        }
      }
      t.push(ti); load.push(L); fos.push(fo); eng.push(e);
    }
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const band = load.filter((L) => Math.abs(L - target) <= 8).length / load.length;
    return {
      t, load, fos, eng, held, tHold, target, foMin, foMax,
      meanLoad: mean(load), meanFo: mean(fos), peak: Math.max(...load),
      band, foEnd: fos[fos.length - 1], kind,
    };
  }

  window.CncAdaptiveSim = { simulate, FO_MIN, FO_MAX, TARGET0, EXTREME, engagement };

  if (typeof document === "undefined" || !document.getElementById("cnc-chart")) return;

  const tok = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  const presets = {
    air: { kind: "air_then_cut", target: 80, hardness: 1, wear: 1, foMin: 30, foMax: 150 },
    hard: { kind: "hard_skin", target: 80, hardness: 1.08, wear: 1.12, foMin: 30, foMax: 150 },
    light: { kind: "light_finish", target: 70, hardness: 1, wear: 1, foMin: 30, foMax: 150 },
    break: { kind: "breakage", target: 80, hardness: 1, wear: 1, foMin: 30, foMax: 150 },
  };
  let state = Object.assign({}, presets.air);
  let active = "air";

  function setActive(id) {
    active = id;
    document.querySelectorAll("[data-cnc-preset]").forEach((b) => {
      b.setAttribute("aria-pressed", b.getAttribute("data-cnc-preset") === id ? "true" : "false");
    });
  }

  function draw(res) {
    const canvas = $("cnc-chart");
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 640, h = 240;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const pad = { l: 44, r: 16, t: 16, b: 28 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const tmax = res.t[res.t.length - 1];
    const yMax = 160;
    const x = (t) => pad.l + (t / tmax) * iw;
    const y = (v) => pad.t + ih - (v / yMax) * ih;

    ctx.strokeStyle = tok("--border");
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, pad.t + ih); ctx.lineTo(pad.l + iw, pad.t + ih);
    ctx.stroke();

    // target band
    ctx.fillStyle = tok("--accent-50");
    ctx.globalAlpha = 0.55;
    ctx.fillRect(pad.l, y(res.target + 8), iw, y(res.target - 8) - y(res.target + 8));
    ctx.globalAlpha = 1;

    // target line
    ctx.strokeStyle = tok("--accent-500");
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(pad.l, y(res.target)); ctx.lineTo(pad.l + iw, y(res.target)); ctx.stroke();
    ctx.setLineDash([]);

    // extreme
    ctx.strokeStyle = tok("--critical-text") || tok("--warning-text");
    ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.moveTo(pad.l, y(EXTREME)); ctx.lineTo(pad.l + iw, y(EXTREME)); ctx.stroke();
    ctx.setLineDash([]);

    function series(arr, color, width) {
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
      for (let i = 0; i < arr.length; i++) {
        const X = x(res.t[i]), Y = y(arr[i]);
        if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
      }
      ctx.stroke();
    }
    series(res.eng.map((e) => e * 100), tok("--text-muted"), 1.25);
    series(res.load, tok("--text-primary"), 2);
    series(res.fos, tok("--success"), 2);

    ctx.fillStyle = tok("--text-muted");
    ctx.font = `12px ${tok("--font-sans")}`;
    ctx.fillText("0 s", pad.l, h - 8);
    ctx.fillText(tmax.toFixed(0) + " s", pad.l + iw - 24, h - 8);
    ctx.fillText("0", 8, y(0) + 4);
    ctx.fillText("80", 8, y(80) + 4);
    ctx.fillText("150", 4, y(150) + 4);

    // legend
    const items = [
      ["Load %", tok("--text-primary")],
      ["FO %", tok("--success")],
      ["Engagement×100", tok("--text-muted")],
    ];
    let lx = pad.l + 8, ly = pad.t + 12;
    items.forEach(([lab, col]) => {
      ctx.fillStyle = col; ctx.fillRect(lx, ly - 8, 12, 3);
      ctx.fillStyle = tok("--text-secondary");
      ctx.fillText(lab, lx + 16, ly - 2);
      lx += ctx.measureText(lab).width + 36;
    });
  }

  function readout(res) {
    const hold = res.held ? ` · feed hold at t=${res.tHold.toFixed(2)} s` : "";
    $("cnc-readout").textContent =
      `Mean load ${res.meanLoad.toFixed(1)}% · peak ${res.peak.toFixed(1)}% · mean FO ${res.meanFo.toFixed(1)}% · ` +
      `|load−target|≤8% for ${(100 * res.band).toFixed(0)}% of the cut · FO end ${res.foEnd.toFixed(0)}%` + hold;
    $("cnc-kpis").innerHTML = [
      ["Target load", res.target.toFixed(0) + "%"],
      ["FO limits", res.foMin.toFixed(0) + "–" + res.foMax.toFixed(0) + "%"],
      ["Peak load", res.peak.toFixed(1) + "%"],
      ["Mean FO", res.meanFo.toFixed(1) + "%"],
    ].map(([k, v]) => `<div class="ops-kpi"><div class="ops-label">${k}</div><div class="ops-kpi__value">${v}</div></div>`).join("");
  }

  function refresh() {
    const res = simulate(state);
    draw(res);
    readout(res);
  }
  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(refresh); };

  document.querySelectorAll("[data-cnc-preset]").forEach((b) => {
    b.addEventListener("click", () => {
      const id = b.getAttribute("data-cnc-preset");
      state = Object.assign({}, presets[id]);
      setActive(id);
      $("cnc-target").value = state.target;
      $("cnc-target-out").textContent = state.target + "%";
      schedule();
    });
  });
  $("cnc-target").addEventListener("input", (e) => {
    state.target = +e.target.value;
    $("cnc-target-out").textContent = state.target + "%";
    setActive("");
    schedule();
  });
  $("cnc-target-out").textContent = state.target + "%";
  setActive("air");
  window.addEventListener("resize", schedule);
  window.addEventListener("learning:themechange", schedule);
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  schedule();
})();
