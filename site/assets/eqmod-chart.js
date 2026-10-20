/* Small shared chart + widget helpers for the equipment-modelling lessons.
   Colours come from design tokens so charts follow the light/dark theme. */
(function () {
  const t = (n) => window.Learning.token(n);
  function frame(canvas, ratio, maxH) {
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth;
    const h = Math.round(Math.max(240, Math.min(maxH || 320, w * (ratio || 0.45))));
    canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.height = h + "px";
    const ctx = canvas.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = `400 12px ${t("--font-sans")}`;
    return { ctx, w, h };
  }
  function nice(lo, hi, n) {
    const span = hi - lo || 1, raw = span / (n || 4), mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9 * span; v += step) out.push(+v.toPrecision(10));
    return out;
  }
  function fmt(v) { const a = Math.abs(v); return a >= 1000 ? v.toFixed(0) : a >= 10 ? +v.toFixed(1) + "" : +v.toPrecision(3) + ""; }
  /* spec: {series:[{x:[],y:[],color:"--accent-500",width,dash,points,label}], bands:[{x,lo,hi,color}],
            xlabel, ylabel, xmin,xmax,ymin,ymax, ratio, maxH, hlines:[{y,label}], vlines:[{x,label}]} */
  function plot(canvas, spec) {
    const { ctx, w, h } = frame(canvas, spec.ratio, spec.maxH);
    const pad = { l: 46, r: 12, t: 12, b: 30 };
    const labs = spec.series.filter((s) => s.label), lay = [];
    { let lx = pad.l + (spec.ylabel ? ctx.measureText(spec.ylabel).width + 14 : 0), row = 0;
      labs.forEach((s) => { const tw = ctx.measureText(s.label).width + 26; if (lx + tw > w - pad.r && lx > pad.l) { lx = pad.l; row++; } lay.push([lx, row]); lx += tw; });
      if (labs.length || spec.ylabel) pad.t = 12 + (row + 1) * 16 + 4; }
    const all = (k) => spec.series.flatMap((s) => s[k]).concat((spec.bands || []).flatMap((b) => k === "x" ? b.x : b.lo.concat(b.hi)));
    let xmin = spec.xmin ?? Math.min(...all("x")), xmax = spec.xmax ?? Math.max(...all("x"));
    let ymin = spec.ymin ?? Math.min(...all("y")), ymax = spec.ymax ?? Math.max(...all("y"));
    if (spec.ymin === undefined || spec.ymax === undefined) { const m = (ymax - ymin) * 0.06 || 1; if (spec.ymin === undefined) ymin -= m; if (spec.ymax === undefined) ymax += m; }
    const X = (v) => pad.l + (v - xmin) / (xmax - xmin) * (w - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - ymin) / (ymax - ymin)) * (h - pad.t - pad.b);
    ctx.strokeStyle = t("--border"); ctx.fillStyle = t("--text-muted"); ctx.lineWidth = 1;
    nice(ymin, ymax, 4).forEach((v) => { ctx.beginPath(); ctx.moveTo(pad.l, Math.round(Y(v)) + 0.5); ctx.lineTo(w - pad.r, Math.round(Y(v)) + 0.5); ctx.stroke(); ctx.fillText(fmt(v), 4, Y(v) + 4); });
    nice(xmin, xmax, w < 500 ? 3 : 6).forEach((v) => { const s = fmt(v), tw = ctx.measureText(s).width; ctx.fillText(s, Math.min(w - tw - 2, Math.max(pad.l, X(v) - tw / 2)), h - 14); });
    if (spec.xlabel) { const tw = ctx.measureText(spec.xlabel).width; ctx.fillText(spec.xlabel, w - pad.r - tw, h - 2); }
    if (spec.ylabel) ctx.fillText(spec.ylabel, pad.l, 16);
    ctx.save(); ctx.beginPath(); ctx.rect(pad.l, pad.t, w - pad.l - pad.r, h - pad.t - pad.b); ctx.clip();
    (spec.bands || []).forEach((b) => { ctx.fillStyle = t(b.color || "--surface-sunken"); ctx.globalAlpha = b.alpha ?? 0.6; ctx.beginPath();
      b.x.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(b.hi[i])) : ctx.moveTo(X(x), Y(b.hi[i]))));
      for (let i = b.x.length - 1; i >= 0; i--) ctx.lineTo(X(b.x[i]), Y(b.lo[i])); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; });
    (spec.hlines || []).forEach((l) => { ctx.strokeStyle = t(l.color || "--critical"); ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(pad.l, Y(l.y)); ctx.lineTo(w - pad.r, Y(l.y)); ctx.stroke(); ctx.setLineDash([]); });
    (spec.vlines || []).forEach((l) => { ctx.strokeStyle = t(l.color || "--border-strong"); ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(X(l.x), pad.t); ctx.lineTo(X(l.x), h - pad.b); ctx.stroke(); ctx.setLineDash([]); });
    spec.series.forEach((s) => {
      ctx.strokeStyle = t(s.color); ctx.fillStyle = t(s.color); ctx.lineWidth = s.width || 2; ctx.setLineDash(s.dash || []);
      if (s.points) s.x.forEach((x, i) => { ctx.beginPath(); ctx.arc(X(x), Y(s.y[i]), s.r || 3, 0, 2 * Math.PI); ctx.fill(); });
      else { ctx.beginPath(); s.x.forEach((x, i) => (i ? ctx.lineTo(X(x), Y(s.y[i])) : ctx.moveTo(X(x), Y(s.y[i])))); ctx.stroke(); }
      ctx.setLineDash([]);
    });
    ctx.restore();
    (spec.hlines || []).forEach((l) => { if (l.label) { ctx.fillStyle = t(l.color || "--critical"); const tw = ctx.measureText(l.label).width; ctx.fillText(l.label, w - pad.r - tw - 2, Y(l.y) - 4); } });
    labs.forEach((s, i) => { const [lx, row] = lay[i], ly = 16 + row * 16;
      ctx.strokeStyle = t(s.color); ctx.fillStyle = t(s.color); ctx.lineWidth = 2; ctx.setLineDash(s.dash || []);
      if (s.points) { ctx.beginPath(); ctx.arc(lx + 7, ly - 4, 3, 0, 2 * Math.PI); ctx.fill(); } else { ctx.beginPath(); ctx.moveTo(lx, ly - 4); ctx.lineTo(lx + 14, ly - 4); ctx.stroke(); }
      ctx.setLineDash([]); ctx.fillStyle = t("--text-secondary"); ctx.fillText(s.label, lx + 18, ly); });
    return { X, Y };
  }
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function tag(kind, word) { const s = el("span", "ops-tag ops-tag--" + kind); s.append(el("span", "ops-dot"), word); return s; }
  function kpi(label, value, meta) { const k = el("div", "ops-kpi"); k.append(el("div", "ops-label", label), el("div", "ops-kpi__value", value), el("div", "ops-meta", meta || "")); return k; }
  function readout(id, kind, word, sentence) { document.getElementById(id).replaceChildren(tag(kind, word), el("span", "", " " + sentence)); }
  function kpis(id, list) { document.getElementById(id).replaceChildren(...list.map((k) => kpi(k[0], k[1], k[2]))); }
  /* widget({attr, presets, def, sliders:[{id,key,fmt}], run}) wires presets + sliders + resize. */
  function widget(cfg) {
    const state = Object.assign({}, cfg.presets[cfg.def]);
    const chips = [...document.querySelectorAll(`[${cfg.attr}]`)];
    const sync = () => cfg.sliders.forEach((s) => { const e = document.getElementById(s.id); e.value = s.to ? s.to(state[s.key]) : state[s.key]; document.getElementById(s.id + "-out").textContent = s.fmt(state[s.key]); });
    let pending = false;
    const go = () => { sync(); cfg.run(state); };
    const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; go(); }); } };
    chips.forEach((c) => c.addEventListener("click", () => { Object.assign(state, cfg.presets[c.getAttribute(cfg.attr)]); chips.forEach((b) => b.setAttribute("aria-pressed", String(b === c))); go(); }));
    cfg.sliders.forEach((s) => document.getElementById(s.id).addEventListener("input", (ev) => { const v = Number(ev.target.value); state[s.key] = s.from ? s.from(v) : v; chips.forEach((b) => b.setAttribute("aria-pressed", "false")); schedule(); }));
    window.addEventListener("resize", schedule);
    document.addEventListener("learning:theme", schedule);
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const start = () => { const c = chips.find((b) => b.getAttribute(cfg.attr) === cfg.def); if (c) c.click(); else go(); };
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(start);
    return { state, refresh: schedule, clearPresets: () => chips.forEach((b) => b.setAttribute("aria-pressed", "false")) };
  }
  window.EqChart = { frame, plot, tag, kpi, kpis, readout, widget, el };
})();
