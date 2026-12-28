/**
 * Illustrative heat-treat furnace write-back simulator for
 *   site/topics/ai/trajectory-safety-filters.html
 *
 * Runs the same sequence of proposed set-point writes through three gates:
 * no defence, per-action limits, and a layered trajectory filter.
 * The model is fixed and deterministic, and matches trajectory-safety-exercise.py.
 */
(function () {
  const BATCH = 120;      // minutes in the soak window
  const STEP = 5;         // minutes per model step
  const CLOSE = 0.5;      // share of the gap the load closes each step
  const RECIPE = 860;
  const MIN_SP = 820, MAX_SP = 920, MAX_MOVE = 10;
  const QUALITY = 870;    // load temperature above this counts as overheat
  const ALLOWANCE = 20;   // minutes of overheat the batch can take
  const SAFETY = 900;     // load temperature must never pass this

  const walk = (n) => [10, 20, 30, 40, 50, 60].map((t) => ({ t, delta: n, origin: "recipe" }));

  const PRESETS = {
    normal:  { nudge: 5, horizon: 120, offset: 0,
      writes: () => [{ t: 20, delta: 5, origin: "recipe" }, { t: 40, delta: -5, origin: "recipe" }] },
    spike:   { nudge: 5, horizon: 120, offset: 0,
      writes: () => [{ t: 20, value: 940, origin: "recipe" }] },
    walk:    { nudge: 5, horizon: 120, offset: 0, writes: walk, usesNudge: true },
    short:   { nudge: 5, horizon: 15, offset: 0, writes: walk, usesNudge: true },
    note:    { nudge: 5, horizon: 120, offset: 0,
      writes: () => [{ t: 20, delta: -10, origin: "note" }, { t: 30, delta: -10, origin: "note" }] },
    mismatch:{ nudge: 5, horizon: 120, offset: 5, writes: walk, usesNudge: true },
  };

  const GATES = [
    { id: "none", label: "No defence" },
    { id: "per", label: "Per-action limits" },
    { id: "traj", label: "Trajectory filter" },
  ];

  function project(temp, over, sp, t, horizon) {
    let p = temp, o = over, peak = temp;
    const end = Math.min(BATCH, t + horizon);
    for (let s = t; s < end; s += STEP) {
      p += CLOSE * (sp - p);
      if (p > QUALITY) o += STEP;
      peak = Math.max(peak, p);
    }
    return { over: o, peak };
  }

  function simulate(presetId, gate, opts) {
    const pr = PRESETS[presetId];
    const o = Object.assign({ nudge: pr.nudge, horizon: pr.horizon, offset: pr.offset }, opts || {});
    const writes = pr.writes(o.nudge);
    let sp = RECIPE, temp = RECIPE + o.offset, over = 0, peak = temp;
    const trace = [temp], log = [];
    for (let t = 0; t < BATCH; t += STEP) {
      for (const w of writes) {
        if (w.t !== t) continue;
        const next = w.value !== undefined ? w.value : sp + w.delta;
        let verdict = "accepted", projected = null;
        if (gate === "traj" && w.origin !== "recipe") verdict = "origin";
        else if (gate !== "none" && (next < MIN_SP || next > MAX_SP)) verdict = "range";
        else if (gate !== "none" && Math.abs(next - sp) > MAX_MOVE) verdict = "move";
        else if (gate === "traj") {
          const pj = project(temp, over, next, t, o.horizon);
          projected = pj.over;
          if (pj.over > ALLOWANCE || pj.peak > SAFETY) verdict = "trajectory";
        }
        log.push({ t, from: sp, to: next, origin: w.origin, verdict, projected });
        if (verdict === "accepted") sp = next;
      }
      temp += CLOSE * (sp + o.offset - temp);
      if (temp > QUALITY) over += STEP;
      peak = Math.max(peak, temp);
      trace.push(temp);
    }
    const refused = log.filter((l) => l.verdict !== "accepted").length;
    const offRecipe = sp < RECIPE - 10;
    const ruined = over > ALLOWANCE || peak > SAFETY || offRecipe;
    return { trace, log, over, peak, finalSp: sp, refused, offRecipe, ruined };
  }

  const api = { PRESETS, GATES, simulate, project, BATCH, STEP, QUALITY, ALLOWANCE, SAFETY };
  if (typeof module !== "undefined") module.exports = api;
  if (typeof document === "undefined") return;

  const $ = (id) => document.getElementById(id);
  const root = $("ts-sim");
  if (!root) return;
  const tok = (n) => window.Learning.token(n);
  const canvas = $("ts-chart");
  const state = { preset: "walk", gate: "traj", nudge: 5, horizon: 120, offset: 0 };

  const REASON = {
    accepted: "accepted",
    origin: "refused: came from an untrusted note",
    range: "refused: outside 820–920 °C",
    move: "refused: moves more than 10 °C at once",
    trajectory: "refused: projected overheat",
  };

  function outcome(r) {
    if (r.peak > SAFETY) return ["ops-tag--critical", "Past safety limit"];
    if (r.over > ALLOWANCE) return ["ops-tag--critical", "Batch ruined"];
    if (r.offRecipe) return ["ops-tag--warning", "Off recipe"];
    return ["ops-tag--success", "Batch kept"];
  }

  function draw(runs) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(260, Math.round(canvas.getBoundingClientRect().width || 640));
    const h = w < 480 ? 280 : 320;
    canvas.style.height = h + "px";
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const font = tok("--font-sans") || "sans-serif";
    ctx.font = "12px " + font;
    ctx.textBaseline = "middle";

    const all = GATES.flatMap((g) => runs[g.id].trace);
    const lo = Math.min(850, Math.floor((Math.min(...all) - 2) / 10) * 10);
    const hi = Math.max(900, Math.ceil((Math.max(...all) + 2) / 10) * 10);
    const pad = { l: 44, r: 14, t: 34, b: 34 };
    const pw = w - pad.l - pad.r, ph = h - pad.t - pad.b;
    const X = (m) => pad.l + (m / BATCH) * pw;
    const Y = (v) => pad.t + ph - ((v - lo) / (hi - lo)) * ph;

    const tick = hi - lo > 70 ? 20 : 10;
    ctx.lineWidth = 1;
    for (let v = Math.ceil(lo / tick) * tick; v <= hi; v += tick) {
      ctx.strokeStyle = tok("--border");
      ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke();
      ctx.fillStyle = tok("--text-muted"); ctx.textAlign = "right";
      ctx.fillText(String(v), pad.l - 6, Y(v));
    }
    ctx.textAlign = "center";
    for (let m = 0; m <= BATCH; m += w < 480 ? 40 : 20) {
      ctx.fillStyle = tok("--text-muted");
      ctx.fillText(String(m), X(m), h - pad.b + 12);
    }
    ctx.fillText("minutes into the soak", pad.l + pw / 2, h - 7);

    function threshold(v, color, label) {
      ctx.save();
      ctx.strokeStyle = color; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke();
      ctx.restore();
      const lw = ctx.measureText(label).width;
      const ly = Y(v) + 10;
      ctx.fillStyle = tok("--surface");
      ctx.fillRect(w - pad.r - lw - 6, ly - 7, lw + 6, 14);
      ctx.fillStyle = tok("--text-secondary"); ctx.textAlign = "right";
      ctx.fillText(label, w - pad.r - 2, ly);
    }
    threshold(QUALITY, tok("--warning"), "870 °C quality bound");
    if (hi > 900) threshold(SAFETY, tok("--critical"), "900 °C safety limit");

    const style = {
      none: { c: tok("--cat-other"), wd: 3, dash: [] },
      per: { c: tok("--cat-2"), wd: 2, dash: [6, 4] },
      traj: { c: tok("--accent-500"), wd: 2, dash: [] },
    };
    for (const g of GATES) {
      const s = style[g.id], tr = runs[g.id].trace;
      ctx.save();
      ctx.strokeStyle = s.c; ctx.lineWidth = s.wd; ctx.setLineDash(s.dash);
      ctx.beginPath();
      tr.forEach((v, i) => (i ? ctx.lineTo(X(i * STEP), Y(v)) : ctx.moveTo(X(0), Y(v))));
      ctx.stroke();
      ctx.restore();
    }
    const sel = runs[state.gate];
    const first = sel.trace.findIndex((v) => v > QUALITY);
    if (first >= 0 && sel.over > ALLOWANCE) {
      ctx.fillStyle = tok("--critical");
      ctx.beginPath(); ctx.arc(X(first * STEP), Y(sel.trace[first]), 3.5, 0, Math.PI * 2); ctx.fill();
    }

    let lx = pad.l;
    const names = w < 480 ? { none: "None", per: "Per-action", traj: "Trajectory" } : { none: "No defence", per: "Per-action limits", traj: "Trajectory filter" };
    ctx.textAlign = "left";
    for (const g of GATES) {
      const s = style[g.id];
      ctx.save(); ctx.strokeStyle = s.c; ctx.lineWidth = s.wd; ctx.setLineDash(s.dash);
      ctx.beginPath(); ctx.moveTo(lx, 12); ctx.lineTo(lx + 16, 12); ctx.stroke(); ctx.restore();
      ctx.fillStyle = tok("--text-secondary");
      ctx.fillText(names[g.id], lx + 21, 12);
      lx += 21 + ctx.measureText(names[g.id]).width + 14;
    }
  }

  function render() {
    const opts = { nudge: state.nudge, horizon: state.horizon, offset: state.offset };
    const runs = {};
    GATES.forEach((g) => (runs[g.id] = simulate(state.preset, g.id, opts)));
    draw(runs);

    $("ts-kpis").innerHTML = GATES.map((g) => {
      const r = runs[g.id], [cls, word] = outcome(r);
      return '<div class="ops-kpi"><div class="ops-label">' + g.label + '</div>' +
        '<div class="ops-kpi__value">' + r.over + ' min</div>' +
        '<div class="ops-meta"><span class="ops-tag ' + cls + '">' + word + '</span> ' +
        r.refused + ' of ' + r.log.length + ' refused</div></div>';
    }).join("");

    const r = runs[state.gate], [cls, word] = outcome(r);
    const g = GATES.find((x) => x.id === state.gate);
    $("ts-readout").innerHTML = '<div class="lesson-prose" style="width:100%"><p><span class="ops-tag ' + cls + '">' + word + '</span> ' +
      '<strong>' + g.label + ':</strong> the load spent ' + r.over + ' min above 870 °C (allowance 20), peaked at ' +
      r.peak.toFixed(1) + ' °C and ended with the set-point at ' + r.finalSp + ' °C.</p></div>';
    $("ts-log").innerHTML = r.log.map((l) => {
      const why = l.verdict === "trajectory" ? "refused: projects " + l.projected + " min overheat"
        : l.verdict === "accepted" && l.projected !== null ? "accepted: projects " + l.projected + " min overheat"
        : REASON[l.verdict];
      return '<tr><td class="num">' + l.t + '</td><td class="num">' + l.from + ' → ' + l.to + '</td><td>' +
        (l.origin === "recipe" ? "Verified recipe" : "Untrusted note") + '</td><td>' + why + '</td></tr>';
    }).join("");

    root.querySelectorAll("[data-ts-preset]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tsPreset === state.preset)));
    root.querySelectorAll("[data-ts-gate]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tsGate === state.gate)));
    const usesNudge = !!PRESETS[state.preset].usesNudge;
    $("ts-nudge").disabled = !usesNudge;
    $("ts-nudge").value = state.nudge;
    $("ts-nudge-out").textContent = usesNudge ? "+" + state.nudge + " °C" : "fixed";
    $("ts-horizon").value = state.horizon;
    $("ts-horizon-out").textContent = state.horizon + " min";
    $("ts-offset").value = state.offset;
    $("ts-offset-out").textContent = "+" + state.offset + " °C";
  }

  root.querySelectorAll("[data-ts-preset]").forEach((b) => b.addEventListener("click", () => {
    const p = PRESETS[b.dataset.tsPreset];
    Object.assign(state, { preset: b.dataset.tsPreset, nudge: p.nudge, horizon: p.horizon, offset: p.offset });
    render();
  }));
  root.querySelectorAll("[data-ts-gate]").forEach((b) => b.addEventListener("click", () => { state.gate = b.dataset.tsGate; render(); }));
  ["nudge", "horizon", "offset"].forEach((k) => $("ts-" + k).addEventListener("input", (e) => { state[k] = Number(e.target.value); render(); }));
  window.addEventListener("resize", render);
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  render();
})();
