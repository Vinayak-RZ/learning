/* Furnace Gantt for the bottleneck scheduling lesson.
   The solver here tries every batch order (at most 6! = 720) and starts each batch as early as the
   calendar, outages and changeovers allow. For a fixed order that timing is optimal for lateness,
   so on these small cases it reaches the same optimum as the CP-SAT script on the page. */
(function () {
  const DAY = 1440, OPEN = 960;
  const TEMP = { CARB: 925, NORM: 900, HARD: 860 };
  const COLOR = { CARB: "--cat-1", NORM: "--cat-3", HARD: "--cat-2" };
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const P = (s) => { const [d, hm] = s.split(" "); const [h, m] = hm.split(":").map(Number); return DAYS.indexOf(d) * DAY + (h - 6) * 60 + m; };
  const clock = (t) => { let d = Math.floor(t / DAY), m = t - d * DAY + 360; if (m >= DAY) { d++; m -= DAY; } return `${DAYS[d]} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
  const co = (a, b) => (a === b ? 0 : TEMP[b] > TEMP[a] ? 60 : 120);
  const job = (id, r, h, due, w) => ({ id, r, p: Math.round(h * 60), due: P(due), w: w || 1 });
  const WEEK = [job("J1", "CARB", 8, "Mon 22:00"), job("J2", "HARD", 4, "Mon 22:00"), job("J3", "CARB", 6, "Tue 22:00"),
    job("J4", "NORM", 3, "Tue 22:00"), job("J5", "HARD", 4, "Wed 22:00"), job("J6", "CARB", 7, "Wed 22:00")];
  const MONDAY = [job("A", "CARB", 8, "Mon 22:00"), job("B", "CARB", 8, "Tue 22:00"), job("C", "CARB", 8, "Tue 22:00")];

  function fit(t, p, open, down) {
    for (let guard = 0; guard < 50; guard++) {
      const d = Math.floor(t / DAY), off = t - d * DAY;
      if (off >= open || off + p > open) { t = (d + 1) * DAY; continue; }
      const hit = down.find(([a, b]) => t < b && t + p > a);
      if (hit) { t = hit[1]; continue; }
      return t;
    }
    return t;
  }
  function timeSeq(seq, sc) {
    let t = sc.ready, prev = sc.init, cot = 0; const plan = {};
    for (const j of seq) { const c = co(prev, j.r); cot += c; t = fit(t + c, j.p, sc.open, sc.down); plan[j.id] = [t, t + j.p, c]; t += j.p; prev = j.r; }
    return { plan, co: cot };
  }
  function* perms(a) { if (a.length <= 1) { yield a.slice(); return; } for (let i = 0; i < a.length; i++) { const rest = a.slice(0, i).concat(a.slice(i + 1)); for (const p of perms(rest)) yield [a[i]].concat(p); } }
  function solve(jobs, sc) {
    let best = null, tried = 0;
    const fixed = sc.first ? jobs.filter((j) => j.id === sc.first) : [];
    const free = jobs.filter((j) => j.id !== sc.first);
    for (const p of perms(free)) {
      const seq = fixed.concat(p); tried++;
      const { plan, co: c } = timeSeq(seq, sc);
      let wt = 0, dev = 0;
      for (const j of jobs) { wt += j.w * Math.max(0, plan[j.id][1] - j.due); if (sc.old && sc.old[j.id] !== undefined) dev += Math.abs(plan[j.id][1] - sc.old[j.id]); }
      const obj = 1000 * wt + c + dev, ends = jobs.reduce((a, j) => a + plan[j.id][1], 0);   // ties: finish earlier
      if (!best || obj < best.obj || (obj === best.obj && ends < best.ends)) best = { obj, wt, co: c, dev, plan, seq, ends };
    }
    best.tried = tried; return best;
  }
  function scenario(st) {
    if (st.mode === "monday") return { jobs: MONDAY, sc: { ready: 0, init: "CARB", open: OPEN, down: [] }, days: 2 };
    if (st.mode === "week") return { jobs: WEEK, sc: { ready: 0, init: "HARD", open: OPEN, down: [] }, days: 4 };
    const base = solve(WEEK, { ready: 0, init: "HARD", open: OPEN, down: [] });
    const t0 = P("Tue 06:00"), fix = t0 + st.fixH * 60;
    const left = WEEK.filter((j) => base.plan[j.id][0] >= t0);
    const jobs = st.rushH > 0 ? left.concat([job("R", "HARD", st.rushH, "Tue 22:00", 3)]) : left;
    const old = {}; left.forEach((j) => (old[j.id] = base.plan[j.id][1]));
    return { jobs, sc: { ready: fix, init: "HARD", open: OPEN + st.phantom, down: [], first: st.frozen ? "J5" : null, old, outage: [t0, fix] }, days: 4, from: 1 };
  }
  window.BottleneckSched = { solve, scenario, clock, P, WEEK, MONDAY, OPEN };

  if (typeof document === "undefined") return;
  const t = (n) => window.Learning.token(n);
  const $ = (id) => document.getElementById(id);
  const presets = {
    mon_inf: { mode: "monday", infinite: true, fixH: 5, rushH: 4, frozen: true, phantom: 0 },
    mon_fin: { mode: "monday", infinite: false, fixH: 5, rushH: 4, frozen: true, phantom: 0 },
    week: { mode: "week", infinite: false, fixH: 5, rushH: 4, frozen: true, phantom: 0 },
    repair: { mode: "repair", infinite: false, fixH: 5, rushH: 4, frozen: true, phantom: 0 },
    unfreeze: { mode: "repair", infinite: false, fixH: 5, rushH: 4, frozen: false, phantom: 0 },
    phantom: { mode: "repair", infinite: false, fixH: 5, rushH: 4, frozen: true, phantom: 60 },
  };
  const state = Object.assign({}, presets.mon_inf);
  const chips = [...document.querySelectorAll("[data-sched-preset]")];

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function kpis(list) { $("sched-kpis").replaceChildren(...list.map(([l, v, m]) => { const k = el("div", "ops-kpi"); k.append(el("div", "ops-label", l), el("div", "ops-kpi__value", v), el("div", "ops-meta", m || "")); return k; })); }
  function readout(kind, word, text) { const tg = el("span", "ops-tag ops-tag--" + kind); tg.append(el("span", "ops-dot"), word); $("sched-readout").replaceChildren(tg, el("span", "", " " + text)); }

  function draw() {
    const S = scenario(state), cv = $("sched-chart");
    const days = S.from ? [1, 2, 3] : S.days === 2 ? [0, 1] : [0, 1, 2, 3];
    const span = OPEN + 60;                    // draw 06:00-23:00 so a phantom hour is visible
    const res = state.infinite ? null : solve(S.jobs, S.sc);
    const lanes = state.infinite ? S.jobs.length : 1;
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth;
    const laneH = state.infinite ? 30 : 46, top = 26, narrow = w < 520, h = top + lanes * laneH + (narrow ? 82 : 64);
    cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + "px";
    const ctx = cv.getContext("2d"); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.font = `400 12px ${t("--font-sans")}`;
    const gap = 8, padL = 6, colW = (w - padL * 2 - gap * (days.length - 1)) / days.length;
    const X = (tm) => { const d = Math.floor(tm / DAY), off = tm - d * DAY, k = days.indexOf(d); if (k < 0) return d < days[0] ? padL : w - padL; return padL + k * (colW + gap) + Math.min(off, span) / span * colW; };
    const laneY = (i) => top + i * laneH;
    // day columns, real closing line at 22:00, phantom band
    days.forEach((d, k) => {
      const x0 = padL + k * (colW + gap);
      ctx.fillStyle = t("--surface-sunken"); ctx.fillRect(x0, top, colW, lanes * laneH);
      const xc = x0 + OPEN / span * colW;
      ctx.fillStyle = t("--critical-tint"); ctx.globalAlpha = state.phantom ? 0.9 : 0.35; ctx.fillRect(xc, top, x0 + colW - xc, lanes * laneH); ctx.globalAlpha = 1;
      ctx.strokeStyle = t("--critical"); ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(xc + 0.5, top); ctx.lineTo(xc + 0.5, top + lanes * laneH); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = t("--text-secondary"); ctx.fillText(DAYS[d], x0 + 2, 16);
      const lab = w < 520 ? "" : "06:00–22:00"; ctx.fillStyle = t("--text-muted"); if (lab) ctx.fillText(lab, x0 + colW - ctx.measureText(lab).width - 2, 16);
    });
    if (S.sc.outage && S.sc.outage[1] > S.sc.outage[0]) {
      const [a, b] = S.sc.outage; ctx.fillStyle = t("--critical"); ctx.globalAlpha = 0.25; ctx.fillRect(X(a), top, X(b) - X(a), lanes * laneH); ctx.globalAlpha = 1;
      ctx.fillStyle = t("--critical-text"); const s = "fault"; if (X(b) - X(a) > ctx.measureText(s).width + 4) ctx.fillText(s, X(a) + 3, top + lanes * laneH - 5);
    }
    const blocks = S.jobs.map((j, i) => state.infinite ? { j, s: S.sc.ready, e: S.sc.ready + j.p, lane: i, c: 0 } : { j, s: res.plan[j.id][0], e: res.plan[j.id][1], lane: 0, c: res.plan[j.id][2] });
    blocks.forEach((b) => {
      const y = laneY(b.lane) + 5, bh = laneH - 10, late = b.e > b.j.due, overReal = (b.e % DAY) > OPEN && !state.infinite;
      if (b.c && !state.infinite) {     // changeover just before the batch, if it falls in open hours
        const cs = b.s - b.c; if (Math.floor(cs / DAY) === Math.floor(b.s / DAY) && cs % DAY < OPEN + 60) { ctx.fillStyle = t("--chart-muted"); ctx.globalAlpha = 0.5; ctx.fillRect(X(cs), y + bh * 0.3, X(b.s) - X(cs), bh * 0.4); ctx.globalAlpha = 1; }
      }
      ctx.fillStyle = t(COLOR[b.j.r]); ctx.fillRect(X(b.s), y, Math.max(2, X(b.e) - X(b.s)), bh);
      if (late || overReal) { ctx.strokeStyle = t("--critical"); ctx.lineWidth = 2.5; ctx.strokeRect(X(b.s) + 1, y + 1, Math.max(2, X(b.e) - X(b.s)) - 2, bh - 2); ctx.lineWidth = 1; }
      const lab = b.j.id; ctx.fillStyle = t("--surface"); if (X(b.e) - X(b.s) > ctx.measureText(lab).width + 6) ctx.fillText(lab, X(b.s) + 4, y + bh / 2 + 4);
    });
    // due dates under the lanes
    const yb = top + lanes * laneH; let row = 0; const used = [];
    S.jobs.slice().sort((a, b) => a.due - b.due).forEach((j) => {
      if (days.indexOf(Math.floor(j.due / DAY)) < 0) return;
      const x = X(j.due); const lab = j.id; const tw = ctx.measureText(lab).width;
      row = 0; while (used.some(([r, a, b]) => r === row && x - tw / 2 < b + 4 && x + tw / 2 > a - 4)) row++;
      used.push([row, x - tw / 2, x + tw / 2]);
      ctx.fillStyle = t("--text-muted"); ctx.beginPath(); ctx.moveTo(x, yb + 2); ctx.lineTo(x - 4, yb + 9); ctx.lineTo(x + 4, yb + 9); ctx.fill();
      ctx.fillText(lab, Math.max(2, Math.min(w - tw - 2, x - tw / 2)), yb + 22 + row * 14);
    });
    ctx.fillStyle = t("--text-muted"); const key = "▲ due  ·  dashed: shift ends 22:00  ·  outlined: late"; ctx.fillText(narrow ? "▲ due · dashed: 22:00 · outlined: late" : key, padL, narrow ? h - 24 : h - 6);
    // legend of recipes
    let lx = w - padL; ["HARD", "NORM", "CARB"].forEach((r) => { const s = `${r} ${TEMP[r]}`; const tw = ctx.measureText(s).width; lx -= tw + 18; ctx.fillStyle = t(COLOR[r]); ctx.fillRect(lx, h - 15, 10, 10); ctx.fillStyle = t("--text-secondary"); ctx.fillText(s, lx + 13, h - 6); });

    // numbers
    if (state.infinite) {
      const load = S.jobs.reduce((a, j) => a + j.p, 0) / 60;
      readout("critical", "Fiction", `Infinite loading books all ${S.jobs.length} batches at ${clock(S.sc.ready)} as if the furnace could hold them at once: ${load.toFixed(0)} h of soak against 16 h of furnace time on the first day (${Math.round(load / 16 * 100)}%). It says every batch finishes on time. Switch to finite.`);
      kpis([["Load on day 1", `${Math.round(load / 16 * 100)}%`, "of 16 h"], ["Plan says late", "0", "batches"], ["Changeovers", "ignored", ""], ["Batches", String(S.jobs.length), ""]]);
      return;
    }
    const late = S.jobs.filter((j) => res.plan[j.id][1] > j.due);
    const phantomUsers = S.jobs.filter((j) => res.plan[j.id][1] % DAY > OPEN);
    let kind = late.length ? "warning" : "success", word = late.length ? "Late" : "On time", text;
    const seq = res.seq.map((j) => j.id).join(" → ");
    if (state.mode === "monday") text = `Finite loading: ${seq}. Two 8 h batches fill Monday's 16 h and one moves to Tuesday, so whatever follows it (quench check, tempering, dispatch) moves a day too.`;
    else if (state.mode === "week") text = `Best order ${seq}: nothing late, ${res.co / 60} h of changeovers. Same-temperature batches are grouped, and hotter recipes follow cooler ones where possible (heating takes 1 h, cooling 2 h).`;
    else {
      text = `Re-plan from ${clock(S.sc.ready)}${S.sc.first ? ", J5 frozen first" : ", nothing frozen"}: ${seq}. ` +
        (late.length ? `Late: ${late.map((j) => `${j.id} ${Math.round((res.plan[j.id][1] - j.due) / 60)} h${j.w > 1 ? " ×" + j.w : ""}`).join(", ")}.` : "Nothing late.");
      if (phantomUsers.length) { kind = "critical"; word = "Phantom"; text += ` ${phantomUsers.map((j) => j.id).join(", ")} only fit${phantomUsers.length > 1 ? "" : "s"} because the calendar counts the shift overlap twice: on the floor ${phantomUsers.length > 1 ? "they" : "it"} can't finish by 22:00.`; }
    }
    readout(kind, word, text);
    kpis([["Weighted lateness", `${Math.round(res.wt / 60)} h`, "rush counts ×3"], ["Late batches", String(late.length), `of ${S.jobs.length}`],
      ["Changeovers", `${res.co / 60} h`, "1 h up, 2 h down"], [S.sc.old ? "Moved vs old plan" : "Orders tried", S.sc.old ? `${Math.round(res.dev / 60)} h` : String(res.tried), S.sc.old ? "sum of end shifts" : "every sequence"]]);
  }

  const sliders = [
    { id: "sched-fix", key: "fixH", fmt: (v) => (v ? `${String(6 + v).padStart(2, "0")}:00` : "no fault") },
    { id: "sched-rush", key: "rushH", fmt: (v) => (v ? `${v} h` : "none") },
    { id: "sched-phantom", key: "phantom", fmt: (v) => (v ? `+${v} min` : "none") },
  ];
  const toggles = [["sched-infinite", "infinite"], ["sched-frozen", "frozen"]];
  function sync() {
    sliders.forEach((s) => { $(s.id).value = state[s.key]; $(s.id + "-out").textContent = s.fmt(state[s.key]); });
    toggles.forEach(([id, k]) => $(id).setAttribute("aria-pressed", String(!!state[k])));
  }
  let pending = false;
  const go = () => { sync(); draw(); };
  const schedule = () => { if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; go(); }); } };
  const clear = () => chips.forEach((b) => b.setAttribute("aria-pressed", "false"));
  chips.forEach((c) => c.addEventListener("click", () => { Object.assign(state, presets[c.dataset.schedPreset]); chips.forEach((b) => b.setAttribute("aria-pressed", String(b === c))); go(); }));
  sliders.forEach((s) => $(s.id).addEventListener("input", (e) => { state[s.key] = Number(e.target.value); state.mode = "repair"; state.infinite = false; clear(); schedule(); }));
  $("sched-infinite").addEventListener("click", () => { state.infinite = !state.infinite; clear(); schedule(); });
  $("sched-frozen").addEventListener("click", () => { state.frozen = !state.frozen; if (state.mode !== "repair") state.mode = "repair"; state.infinite = false; clear(); schedule(); });
  window.addEventListener("resize", schedule);
  window.addEventListener("learning:themechange", schedule);
  new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => chips[0].click());
})();
