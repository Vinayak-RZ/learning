/* Page wiring for site/topics/software/ot-protocols.html. Logic lives in ot-sim.js. */
(function () {
  const S = window.OtSim, t = window.Learning.token;
  const base = { interval: 1, deadband: 0.05, publish: 1, outage: false, quality: true, tags: 1000, busy: 0.2 };
  const PRESETS = {
    poll1:   { ...base, method: "poll" },
    poll10:  { ...base, method: "poll", interval: 10 },
    ua:      { ...base, method: "opcua" },
    ua10:    { ...base, method: "opcua", publish: 10 },
    sp:      { ...base, method: "sparkplug" },
    wide:    { ...base, method: "sparkplug", deadband: 0.5 },
    lie:     { ...base, method: "poll", outage: true, quality: false },
    uabad:   { ...base, method: "opcua", outage: true },
    spdeath: { ...base, method: "sparkplug", outage: true },
    scale:   { ...base, method: "sparkplug", tags: 10000 },
  };
  const NAMES = { poll: "Modbus polling", opcua: "OPC UA subscription", sparkplug: "Sparkplug B (report by exception)" };
  const state = { ...PRESETS.poll1, seed: 3 };
  const canvas = document.getElementById("ot-canvas"), ctx = canvas.getContext("2d");
  const sliders = { interval: document.getElementById("interval"), deadband: document.getElementById("deadband"), publish: document.getElementById("publish"), tags: document.getElementById("tags"), busy: document.getElementById("busy") };
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function tag(kind, word) { const s = el("span", "ops-tag ops-tag--" + kind); s.append(el("span", "ops-dot"), word); return s; }
  function kpi(label, value, meta) { const k = el("div", "ops-kpi"); k.append(el("div", "ops-label", label), el("div", "ops-kpi__value", value), el("div", "ops-meta", meta)); return k; }
  const kb = (b) => (b >= 1e6 ? (b / 1e6).toFixed(1) + " MB/s" : (b / 1000).toFixed(1) + " kB/s");

  function draw(r) {
    const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = Math.round(Math.max(230, Math.min(320, w * 0.45)));
    canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = `400 12px ${t("--font-sans")}`;
    const pad = { l: 40, r: 10, t: 22, b: 34 }, lo = 5.6, hi = 8.4;
    const X = (s) => pad.l + (s / r.DURATION) * (w - pad.l - pad.r), Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (h - pad.t - pad.b);
    if (state.outage) {
      ctx.fillStyle = t("--surface-subtle"); ctx.fillRect(X(r.OUTAGE[0]), pad.t, X(r.OUTAGE[1]) - X(r.OUTAGE[0]), h - pad.t - pad.b);
      ctx.fillStyle = t("--text-muted"); ctx.fillText("PLC link down", X(r.OUTAGE[0]) + 4, pad.t + 12);
    }
    // quality bands: where the historian shows Bad / Stale instead of a value
    let i0 = null;
    for (let i = 0; i <= r.qual.length; i++) {
      const bad = i < r.qual.length && (r.qual[i] === "bad" || r.qual[i] === "stale");
      if (bad && i0 === null) i0 = i;
      if (!bad && i0 !== null) {
        ctx.fillStyle = t("--critical-tint"); ctx.fillRect(X(i0 * r.DT), pad.t + 18, X(i * r.DT) - X(i0 * r.DT), h - pad.t - pad.b - 18);
        ctx.fillStyle = t("--critical-text"); ctx.font = `600 12px ${t("--font-sans")}`;
        ctx.fillText(r.qual[i0] === "stale" ? "STALE" : "Bad", X(i0 * r.DT) + 4, pad.t + 32); ctx.font = `400 12px ${t("--font-sans")}`; i0 = null;
      }
    }
    ctx.strokeStyle = t("--border"); ctx.lineWidth = 1; ctx.fillStyle = t("--text-muted");
    for (let v = 6; v <= 8; v += 1) { ctx.beginPath(); ctx.moveTo(pad.l, Y(v) + 0.5); ctx.lineTo(w - pad.r, Y(v) + 0.5); ctx.stroke(); ctx.fillText(v.toFixed(0), 4, Y(v) + 4); }
    for (let s = 0; s < r.DURATION; s += 120) ctx.fillText(String(s), X(s) - 4, h - 18);
    const end = r.DURATION + " s"; ctx.fillText(end, w - pad.r - ctx.measureText(end).width, h - 18); ctx.fillText("bar", 4, pad.t - 8);
    // truth
    ctx.strokeStyle = t("--chart-muted"); ctx.lineWidth = 1.5; ctx.beginPath();
    r.x.forEach((v, i) => (i ? ctx.lineTo(X(i * r.DT), Y(v)) : ctx.moveTo(X(0), Y(v)))); ctx.stroke();
    // historian (step-hold of arrived values)
    ctx.strokeStyle = t("--accent-500"); ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.beginPath(); let pen = false, prev = null;
    r.shown.forEach((v, i) => {
      if (v === null) { pen = false; prev = null; return; }
      const xx = X(i * r.DT);
      if (!pen) { ctx.moveTo(xx, Y(v)); pen = true; } else { if (prev !== v) ctx.lineTo(xx, Y(prev)); ctx.lineTo(xx, Y(v)); }
      prev = v;
    });
    ctx.stroke();
    // message ticks along the bottom
    ctx.strokeStyle = t("--text-muted"); ctx.lineWidth = 1;
    const seen = new Set(); r.pts.forEach((p) => { const px = Math.round(X(Math.min(p.t, r.DURATION))); if (seen.has(px)) return; seen.add(px); ctx.beginPath(); ctx.moveTo(px + 0.5, h - pad.b + 4); ctx.lineTo(px + 0.5, h - pad.b + 10); ctx.stroke(); });
    ctx.fillText("each tick = a value arriving", pad.l, h - 2);
    ctx.font = `600 12px ${t("--font-sans")}`;
    ctx.fillStyle = t("--accent-700"); ctx.fillText("historian", pad.l + 4, pad.t - 8);
    ctx.fillStyle = t("--text-secondary"); ctx.fillText("true pressure", pad.l + 80, pad.t - 8);
    if (state.outage && !state.quality) { ctx.fillStyle = t("--critical-text"); const s = "flat, still marked Good"; ctx.fillText(s, Math.min(X(r.OUTAGE[0]) + 4, w - pad.r - ctx.measureText(s).width), Y(7.9)); }
  }

  function run() {
    const r = S.simulate(state);
    draw(r);
    const fmt = { interval: (v) => v + " s", deadband: (v) => v.toFixed(2) + " bar", publish: (v) => v + " s", tags: (v) => Number(v).toLocaleString("en-GB"), busy: (v) => Math.round(v * 100) + "%" };
    Object.keys(sliders).forEach((k) => (document.getElementById(k + "-out").textContent = fmt[k](state[k])));
    sliders.interval.disabled = state.method === "sparkplug";
    sliders.deadband.disabled = state.method === "poll";
    sliders.publish.disabled = state.method !== "opcua";
    let kind, word, text;
    const pk = r.spikeSeen === null ? "nothing" : r.spikeSeen.toFixed(2) + " bar";
    if (state.outage && !state.quality) { kind = "critical"; word = "Silent lie"; text = ` The PLC stopped answering for 80 s, and the historian shows a flat line marked Good for ${r.lieSeconds.toFixed(0)} s of it. Nothing downstream can tell.`; }
    else if (state.outage) { kind = "success"; word = "Honest gap"; text = ` The link dropped and the historian marked the tag ${state.method === "sparkplug" ? "STALE (DDEATH)" : "Bad"} ${r.detect.toFixed(0)} s later; the gap is visible instead of invented.${state.method === "sparkplug" ? " On recovery the edge re-sends every value (DBIRTH)." : ""}`; }
    else if (!r.spikeCaught) { kind = "critical"; word = "Spike missed"; text = ` The 3 s spike to ${r.spikePeak.toFixed(2)} bar fell between ${NAMES[state.method]} samples; the historian's highest reading there is ${pk}. That event never happened, as far as the data knows.`; }
    else if (r.rms > 0.15) { kind = "warning"; word = "Coarse"; text = ` Only ${r.msgs} messages, but the stored line can sit up to a deadband away from the truth (RMS error ${r.rms.toFixed(2)} bar).`; }
    else { kind = "success"; word = "Faithful"; text = ` ${NAMES[state.method]}: ${r.msgs} messages in 10 min, spike seen at ${pk} (true ${r.spikePeak.toFixed(2)}), values arrive up to ${r.latency} s late.`; }
    const poll = S.bandwidth({ method: "poll", interval: 1, tags: state.tags, busy: state.busy }, 0, r.pts);
    if (state.tags >= 5000 && state.method !== "poll") text += ` Across ${Number(state.tags).toLocaleString("en-GB")} tags with ${Math.round(state.busy * 100)}% busy, that's about ${kb(r.bw)} against ${kb(poll)} for polling them all every second.`;
    document.getElementById("ot-readout").replaceChildren(tag(kind, word), el("span", "", text));
    document.getElementById("ot-kpis").replaceChildren(
      kpi("Messages", String(r.msgs), state.method === "opcua" ? "publish responses, 10 min" : state.method === "poll" ? "polls, 10 min" : "MQTT publishes, 10 min"),
      kpi("Spike peak seen", pk, "true " + r.spikePeak.toFixed(2) + " bar"),
      kpi("Worst delay", r.latency + " s", "change to historian"),
      kpi("RMS error", r.rms.toFixed(3), "bar, by source time"),
      kpi(Number(state.tags).toLocaleString("en-GB") + " tags", kb(r.bw), state.method === "poll" ? "Modbus TCP, rough" : "vs " + kb(poll) + " polled at 1 s"),
    );
    document.querySelectorAll("[data-method]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.method === state.method)));
    document.querySelectorAll("[data-flag]").forEach((c) => { c.setAttribute("aria-pressed", String(!!state[c.dataset.flag])); });
  }
  function clearPresets() { document.querySelectorAll("[data-ot-preset]").forEach((c) => c.setAttribute("aria-pressed", "false")); }
  function sync() { Object.entries(sliders).forEach(([k, s]) => (s.value = state[k])); }
  let pending = false; const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; run(); }); } };
  document.querySelectorAll("[data-ot-preset]").forEach((c) => c.addEventListener("click", () => {
    Object.assign(state, PRESETS[c.dataset.otPreset], { seed: 3 }); sync();
    document.querySelectorAll("[data-ot-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b === c))); run();
  }));
  document.querySelectorAll("[data-method]").forEach((c) => c.addEventListener("click", () => { state.method = c.dataset.method; clearPresets(); run(); }));
  document.querySelectorAll("[data-flag]").forEach((c) => c.addEventListener("click", () => { state[c.dataset.flag] = !state[c.dataset.flag]; clearPresets(); run(); }));
  Object.entries(sliders).forEach(([k, s]) => s.addEventListener("input", () => { state[k] = Number(s.value); clearPresets(); schedule(); }));
  document.getElementById("ot-new").addEventListener("click", () => { state.seed++; clearPresets(); run(); });
  window.addEventListener("resize", schedule);
  document.fonts.ready.then(run);
  document.querySelector('[data-ot-preset="poll1"]').click();
})();
