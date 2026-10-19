/* Page wiring for site/topics/software/edge-runtimes-for-plants.html. Logic lives in edge-sim.js. */
(function () {
  const S = window.EdgeSim, t = window.Learning.token;
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function tag(kind, word) { const s = el("span", "ops-tag ops-tag--" + kind); s.append(el("span", "ops-dot"), word); return s; }
  function kpi(label, value, meta) { const k = el("div", "ops-kpi"); k.append(el("div", "ops-label", label), el("div", "ops-kpi__value", value), el("div", "ops-meta", meta)); return k; }
  const MB = (b) => (b < 1 ? "0 MB" : b >= 1e9 ? Math.round(b / 1e6).toLocaleString("en-GB") + " MB" : b >= 1e6 ? (b / 1e6).toFixed(1) + " MB" : (b / 1e3).toFixed(1) + " kB");
  const GB = (b) => (b >= 1e9 ? (b / 1e9).toFixed(2) + " GB" : (b / 1e6).toFixed(1) + " MB");
  const rate = (b) => (b >= 1e6 ? (b / 1e6).toFixed(2) + " MB/s" : b >= 1000 ? (b / 1000).toFixed(1) + " kB/s" : Math.round(b) + " B/s");
  const clock = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  const dur = (m) => (m === null ? "never" : m < 1 ? "< 1 min" : m < 120 ? m + " min" : (m / 60).toFixed(1) + " h");
  let pending = new Set(); const schedule = (fn) => { if (!pending.has(fn)) { pending.add(fn); requestAnimationFrame(() => { pending.delete(fn); fn(); }); } };
  function setup(canvas, minH, maxH, ratio, fixedH) {
    const ctx = canvas.getContext("2d"), dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = fixedH ? fixedH(w) : Math.round(Math.max(minH, Math.min(maxH, w * ratio)));
    canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h); ctx.font = `400 12px ${t("--font-sans")}`;
    return { ctx, w, h };
  }

  /* ---------- 1. Store and forward ---------- */
  const base = { tags: 1000, rateHz: 1, bytes: 16, reduce: "raw", uplink: 1000, outageStart: 8, outageHours: 0, bufferMB: 1024, full: "oldest", order: "live" };
  const PRESETS = {
    normal: { ...base },
    o2:     { ...base, outageHours: 2 },
    o12old: { ...base, outageHours: 12, bufferMB: 256 },
    o12new: { ...base, outageHours: 12, bufferMB: 256, full: "newest" },
    thin:   { ...base, outageHours: 2, uplink: 160 },
    fifo:   { ...base, outageHours: 2, order: "fifo" },
    dead:   { ...base, outageHours: 12, bufferMB: 256, reduce: "deadband" },
    feat:   { ...base, outageHours: 12, bufferMB: 256, reduce: "features", tags: 10000, uplink: 160 },
    over:   { ...base, tags: 10000 },
  };
  const st = { ...PRESETS.normal };
  const cv = document.getElementById("sf-canvas");
  const sl = { tags: document.getElementById("sf-tags"), uplink: document.getElementById("sf-uplink"), outageHours: document.getElementById("sf-outage"), bufferMB: document.getElementById("sf-buffer") };
  const REDUCE_NAMES = { raw: "raw samples", deadband: "deadband + compression", features: "edge model, features only" };

  function drawSf(r) {
    const { ctx, w, h } = setup(cv, 230, 320, 0.45);
    const pad = { l: 52, r: 10, t: 24, b: 50 };
    const peakMB = r.peak / 1e6, capMB = r.cap / 1e6;
    let top = peakMB <= 0.01 ? 1 : capMB <= peakMB * 2.5 ? Math.max(capMB, peakMB) * 1.12 : peakMB * 1.25;
    const steps = [0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000];
    const tick = steps.find((s) => top / s <= 4) || 5000;
    top = Math.ceil(top / tick) * tick;
    const X = (m) => pad.l + (m / r.MINUTES) * (w - pad.l - pad.r), Y = (v) => pad.t + (1 - v / top) * (h - pad.t - pad.b);
    if (r.hadOutage) {
      const a = X(r.o0), b = X(Math.min(r.o1, r.MINUTES));
      ctx.fillStyle = t("--surface-subtle"); ctx.fillRect(a, pad.t, b - a, h - pad.t - pad.b);
      ctx.fillStyle = t("--text-muted"); ctx.fillText("WAN down", a + 4, pad.t + 14);
    }
    ctx.strokeStyle = t("--border"); ctx.lineWidth = 1; ctx.fillStyle = t("--text-muted");
    for (let v = 0; v <= top + 1e-9; v += tick) { ctx.beginPath(); ctx.moveTo(pad.l, Y(v) + 0.5); ctx.lineTo(w - pad.r, Y(v) + 0.5); ctx.stroke(); ctx.fillText(v >= 1000 ? (v / 1000) + " GB" : v + (v === 0 ? "" : " MB"), 4, Y(v) + 4); }
    const narrow = w < 560, every = narrow ? 6 : 4;
    for (let hr = 0; hr < 24; hr += every) { const lab = String(hr).padStart(2, "0") + ":00"; ctx.fillText(lab, X(hr * 60) - (hr ? ctx.measureText(lab).width / 2 : 0), h - pad.b + 16); }
    const endL = "24:00"; ctx.fillText(endL, w - pad.r - ctx.measureText(endL).width, h - pad.b + 16);
    // buffer cap
    if (capMB <= top) {
      ctx.strokeStyle = t("--critical"); ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(pad.l, Y(capMB) + 0.5); ctx.lineTo(w - pad.r, Y(capMB) + 0.5); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = t("--critical-text"); ctx.fillText("disk full (" + MB(r.cap) + ")", pad.l + 4, Y(capMB) + 15);
    }
    // backlog area
    ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    for (let m = 0; m < r.MINUTES; m++) ctx.lineTo(X(m + 1), Y(r.backlog[m] / 1e6));
    ctx.lineTo(X(r.MINUTES), Y(0)); ctx.closePath();
    ctx.globalAlpha = 0.18; ctx.fillStyle = t("--accent-500"); ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = t("--accent-500"); ctx.lineWidth = 2; ctx.lineJoin = "round"; ctx.beginPath();
    for (let m = 0; m < r.MINUTES; m++) { const x = X(m + 1), y = Y(r.backlog[m] / 1e6); m ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
    // lost strip, by the time the data was measured
    const yS = h - pad.b + 24;
    ctx.fillStyle = t("--surface-subtle"); ctx.fillRect(pad.l, yS, w - pad.l - pad.r, 8);
    ctx.fillStyle = t("--critical");
    for (let g = 0; g < r.MINUTES; g++) if (r.lost[g] > 0) { const a = Math.min(1, r.lost[g] / (r.R * r.STEP)); ctx.globalAlpha = 0.35 + 0.65 * a; ctx.fillRect(X(g), yS, Math.max(1, X(g + 1) - X(g)), 8); }
    ctx.globalAlpha = 1; ctx.fillStyle = t("--text-muted"); ctx.fillText(narrow ? "red = data lost (when measured)" : "red = measurements lost, by when they were taken", pad.l, h - 4);
    ctx.font = `600 12px ${t("--font-sans")}`; ctx.fillStyle = t("--accent-700"); ctx.fillText("backlog on the edge disk", pad.l + 4, pad.t - 9);
    if (peakMB <= 0.01) { ctx.fillStyle = t("--text-secondary"); ctx.fillText("stays at zero: the uplink keeps up", pad.l + 8, Y(0) - 10); }
  }

  function runSf() {
    const r = S.buffer(st);
    drawSf(r);
    const fmt = { tags: (v) => Number(v).toLocaleString("en-GB"), uplink: (v) => (v >= 1000 ? (v / 1000).toFixed(2) + " Mbit/s" : v + " kbit/s"), outageHours: (v) => (v ? v + " h from 08:00" : "none"), bufferMB: (v) => Number(v).toLocaleString("en-GB") + " MB" };
    Object.keys(sl).forEach((k) => (document.getElementById(sl[k].id + "-out").textContent = fmt[k](st[k])));
    let kind, word, text;
    const head = r.U - r.R;
    if (r.overloaded) { kind = "critical"; word = "Never catches up"; text = ` The box makes ${rate(r.R)} but the uplink carries ${rate(r.U)}. The backlog grows ${MB((r.R - r.U) * 60)} a minute with no outage at all, fills the disk, and from then on ${Math.round((1 - r.U / r.R) * 100)}% of every minute is thrown away. No buffer fixes this; reduce at the edge or buy bandwidth.`; }
    else if (r.lostBytes > 0) { kind = "critical"; word = "Data lost"; text = ` The ${st.outageHours} h outage needed ${MB(r.R * st.outageHours * 3600)} of buffer; the disk held ${MB(r.cap)} (${(r.cap / r.R / 3600).toFixed(1)} h). With drop-${st.full} the measurements from ${clock(r.lostFrom)} to ${clock(r.lostTo)} are gone for good. ${st.full === "oldest" ? "You kept the most recent hours." : "You kept the start of the outage and lost its end."}`; }
    else if (r.alarmDelay !== null && r.alarmDelay >= 5) { kind = "warning"; word = "Alarm stuck in queue"; text = ` Nothing lost, but first-in-first-out means an alarm raised 5 minutes after the link came back waits behind the backlog: delivered ${dur(r.alarmDelay)} late. Live-first sends it at once and backfills with the spare ${rate(head)}.`; }
    else if (r.catchUp !== null && r.catchUp > 120) { kind = "warning"; word = "Slow catch-up"; text = ` Nothing lost and live data flows at once, but the backlog drains at only ${rate(head)} (uplink minus live rate), so the cloud is missing history for ${dur(r.catchUp)} after the link returns.`; }
    else if (r.hadOutage) { kind = "success"; word = "Nothing lost"; text = ` ${MB(r.peak)} piled up during the ${st.outageHours} h outage and drained in ${dur(r.catchUp)} at ${rate(head)}. ${st.reduce !== "raw" ? "Sending " + REDUCE_NAMES[st.reduce] + " made the backlog " + Math.round(1 / S.REDUCE[st.reduce]) + "× smaller." : ""}`; }
    else { kind = "success"; word = "Keeping up"; text = ` ${Number(st.tags).toLocaleString("en-GB")} tags send ${rate(r.R)} (${GB(r.daily)} a day) over a ${fmt.uplink(st.uplink)} uplink, using ${Math.round((r.R / r.U) * 100)}% of it.`; }
    document.getElementById("sf-readout").replaceChildren(tag(kind, word), el("span", "", text));
    document.getElementById("sf-kpis").replaceChildren(
      kpi("Data out", rate(r.R), GB(r.daily) + " a day"),
      kpi("Peak backlog", MB(r.peak), "of " + MB(r.cap) + " disk"),
      kpi("Data lost", r.lostBytes > 0 ? MB(r.lostBytes) : "none", r.lostBytes > 0 ? (r.lostMin / 60).toFixed(1) + " h of measurements" : "every value kept"),
      kpi("Catch-up", r.overloaded ? "never" : r.hadOutage ? dur(r.catchUp) : "n/a", r.hadOutage ? "after the link returns" : "no outage"),
      kpi("Alarm delay", r.alarmDelay === null ? "lost" : dur(r.alarmDelay), r.hadOutage ? "alarm 5 min after reconnect" : "alarm at 10:00"),
    );
    document.querySelectorAll("[data-sf-full]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.sfFull === st.full)));
    document.querySelectorAll("[data-sf-order]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.sfOrder === st.order)));
    document.querySelectorAll("[data-sf-reduce]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.sfReduce === st.reduce)));
  }
  const clearSf = () => document.querySelectorAll("[data-sf-preset]").forEach((c) => c.setAttribute("aria-pressed", "false"));
  document.querySelectorAll("[data-sf-preset]").forEach((c) => c.addEventListener("click", () => {
    Object.assign(st, PRESETS[c.dataset.sfPreset]); Object.entries(sl).forEach(([k, s]) => (s.value = st[k]));
    document.querySelectorAll("[data-sf-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b === c))); runSf();
  }));
  [["sfFull", "full"], ["sfOrder", "order"], ["sfReduce", "reduce"]].forEach(([ds, key]) => {
    const attr = "data-" + ds.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
    document.querySelectorAll("[" + attr + "]").forEach((c) => c.addEventListener("click", () => { st[key] = c.dataset[ds]; clearSf(); runSf(); }));
  });
  Object.entries(sl).forEach(([k, s]) => s.addEventListener("input", () => { st[k] = Number(s.value); clearSf(); schedule(runSf); }));

  /* ---------- 2. Fleet rollout ---------- */
  const rbase = { strategy: "bigbang", ab: false, fault: "crash", share: 0.1, health: "liveness", seed: 2 };
  const RP = {
    bang:     { ...rbase },
    bangab:   { ...rbase, ab: true },
    canary:   { ...rbase, strategy: "canary" },
    canaryab: { ...rbase, strategy: "canary", ab: true },
    rare:     { ...rbase, strategy: "canary", ab: true, share: 0.01 },
    silent:   { ...rbase, strategy: "canary", ab: true, fault: "silent" },
    check:    { ...rbase, strategy: "canary", ab: true, fault: "silent", health: "output" },
  };
  const rs = { ...RP.bang };
  const fc = document.getElementById("fleet-canvas"), share = document.getElementById("fl-share");
  const COLORS = { ok: "--accent-500", rolledback: "--cat-3", bricked: "--critical", wrong: "--cat-2", idle: "--surface-subtle" };

  function drawFleet(r) {
    const cols = 20, rows = 10;
    const gap = 3, cellFor = (w) => Math.max(8, Math.min(22, Math.floor((w - gap * (cols - 1)) / cols)));
    const { ctx, w } = setup(fc, 0, 0, 0, (w) => rows * (cellFor(w) + gap) + 18);
    const size = cellFor(w), x0 = Math.round((w - (size * cols + gap * (cols - 1))) / 2);
    for (let k = 0; k < r.N; k++) {
      const d = r.order[k], c = k % cols, rr = Math.floor(k / cols), x = x0 + c * (size + gap), y = rr * (size + gap);
      const s = r.status[d];
      ctx.fillStyle = t(COLORS[s]); ctx.fillRect(x, y, size, size);
      if (s === "idle") { ctx.strokeStyle = t("--border"); ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1); }
      if (s === "idle" && r.affected[d] && rs.fault !== "none") { ctx.fillStyle = t("--text-muted"); ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, Math.max(1.5, size / 6), 0, Math.PI * 2); ctx.fill(); }
    }
    // wave markers
    ctx.strokeStyle = t("--text-secondary"); ctx.lineWidth = 2;
    if (rs.strategy === "canary") [10, 50].forEach((n) => {
      const c = n % cols, rr = Math.floor(n / cols), x = x0 + c * (size + gap) - gap / 2 - 0.5, y = rr * (size + gap);
      ctx.beginPath(); ctx.moveTo(x, y - 1); ctx.lineTo(x, y + size + 1); ctx.stroke();
    });
    ctx.fillStyle = t("--text-muted");
    const yT = rows * (size + gap) + 12;
    ctx.fillText(rs.strategy === "canary" ? "rollout order →  canary 10 | to 50 | to 200" : "rollout order →  all 200 at once", x0, yT);
  }

  function runFleet() {
    const r = S.rollout(rs);
    drawFleet(r);
    document.getElementById("fl-share-out").textContent = Math.round(rs.share * 100) + "% of boxes";
    let kind, word, text;
    const stopped = r.halted ? ` The canary halted after ${["the first 10 boxes", "50 boxes", "all 200"][r.haltWave]}; ${r.idle} boxes never got the update.` : "";
    if (rs.fault === "none") { kind = "success"; word = "Clean rollout"; text = ` No fault. All ${r.ok} boxes updated, in ${r.hours} h of soaking waves.`; }
    else if (r.bricked > 0) { kind = "critical"; word = r.bricked + (r.bricked === 1 ? " truck roll" : " truck rolls"); text = ` The update crashes on ${r.nAffected} of 200 boxes (${Math.round(rs.share * 100)}%). Without a second partition to fall back to, each one that got it is stuck, and someone has to drive out with a USB stick.${stopped}`; }
    else if (r.wrong > 0) { kind = "critical"; word = "Silently wrong"; text = ` The new model loads and the service stays up, so the watchdog and liveness checks are happy. On ${r.wrong} boxes it gives wrong answers, the canary sees nothing, and the whole fleet gets it. A health check has to test outputs, not just "is it running".`; }
    else if (r.halted) { kind = "success"; word = "Caught early"; text = ` ${r.rolledback} box${r.rolledback === 1 ? "" : "es"} failed the health check and rolled back ${rs.ab ? (r.rolledback === 1 ? "on its own" : "on their own") + " (A/B partition)" : "on command"}.${stopped} Chance that a 10-box canary contains at least one affected box: ${Math.round(r.pCatch * 100)}%.`; }
    else if (r.rolledback > 0) { kind = "warning"; word = rs.strategy === "canary" ? "Recovered late" : "Recovered, fleet-wide"; text = ` ${r.rolledback} boxes crashed and rolled themselves back, so no truck rolls, but ${rs.strategy === "canary" ? "the canary missed the bug (only " + Math.round(r.pCatch * 100) + "% chance of catching it with 10 boxes) and it surfaced in a later wave" : "all 200 were exposed at once and every affected line had a restart in the same hour"}.`; }
    else { kind = "success"; word = "No failures"; text = ` None of the updated boxes hit the fault.`; }
    document.getElementById("fl-readout").replaceChildren(tag(kind, word), el("span", "", text));
    document.getElementById("fl-kpis").replaceChildren(
      kpi("Updated", String(r.ok), "running the new version"),
      kpi("Rolled back", String(r.rolledback), rs.ab ? "automatically, A/B" : "by remote command"),
      kpi("Truck rolls", String(r.bricked), "boxes needing a visit"),
      kpi("Silently wrong", String(r.wrong), "up, but bad outputs"),
      kpi("Rollout time", r.hours + " h", r.halted ? "halted" : rs.strategy === "canary" ? "3 waves × 4 h soak" : "one wave"),
    );
    document.querySelectorAll("[data-fl-strategy]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.flStrategy === rs.strategy)));
    document.querySelectorAll("[data-fl-fault]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.flFault === rs.fault)));
    document.querySelectorAll("[data-fl-health]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.flHealth === rs.health)));
    document.querySelectorAll("[data-fl-ab]").forEach((c) => c.setAttribute("aria-pressed", String(rs.ab)));
  }
  const clearFl = () => document.querySelectorAll("[data-fl-preset]").forEach((c) => c.setAttribute("aria-pressed", "false"));
  document.querySelectorAll("[data-fl-preset]").forEach((c) => c.addEventListener("click", () => {
    Object.assign(rs, RP[c.dataset.flPreset]); share.value = rs.share;
    document.querySelectorAll("[data-fl-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b === c))); runFleet();
  }));
  [["flStrategy", "strategy"], ["flFault", "fault"], ["flHealth", "health"]].forEach(([ds, key]) => {
    const attr = "data-" + ds.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
    document.querySelectorAll("[" + attr + "]").forEach((c) => c.addEventListener("click", () => { rs[key] = c.dataset[ds]; clearFl(); runFleet(); }));
  });
  document.querySelectorAll("[data-fl-ab]").forEach((c) => c.addEventListener("click", () => { rs.ab = !rs.ab; clearFl(); runFleet(); }));
  share.addEventListener("input", () => { rs.share = Number(share.value); clearFl(); schedule(runFleet); });
  document.getElementById("fl-new").addEventListener("click", () => { rs.seed++; clearFl(); runFleet(); });

  window.addEventListener("resize", () => { schedule(runSf); schedule(runFleet); });
  document.fonts.ready.then(() => { runSf(); runFleet(); });
  document.querySelector('[data-sf-preset="normal"]').click();
  document.querySelector('[data-fl-preset="bang"]').click();
})();
