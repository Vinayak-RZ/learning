/* Edge runtime simulators for site/topics/software/edge-runtimes-for-plants.html.
   1. Store and forward: one day at 1-minute steps, a WAN outage, a disk buffer, a drop policy and a send order.
   2. Fleet rollout: 200 edge boxes, an update that fails on some of them, big bang vs canary, A/B partitions and health checks.
   Pure functions; no DOM. Exported for the page and for node checks. */
(function (root) {
  const STEP = 60, MINUTES = 1440;
  // Share of raw bytes that leave the box after edge processing.
  const REDUCE = { raw: 1, deadband: 0.15, features: 0.005 };

  function buffer(p) {
    const R = p.tags * p.rateHz * p.bytes * REDUCE[p.reduce]; // bytes per second leaving the box
    const U = (p.uplink * 1000) / 8;                           // bytes per second the WAN can carry
    const cap = p.bufferMB * 1e6;
    const o0 = Math.round(p.outageStart * 60), o1 = o0 + Math.round(p.outageHours * 60);
    const queue = []; let q = 0;
    const backlog = new Float64Array(MINUTES), lost = new Float64Array(MINUTES), doneAt = new Int32Array(MINUTES).fill(-1);
    const sent = new Float64Array(MINUTES);
    for (let m = 0; m < MINUTES; m++) {
      const online = !(m >= o0 && m < o1);
      let budget = online ? U * STEP : 0;
      const chunk = { g: m, b: R * STEP, part: false };
      if (online && p.order === "live") {
        const s = Math.min(budget, chunk.b); chunk.b -= s; budget -= s; sent[m] += s;
        if (chunk.b <= 1e-6) doneAt[m] = m; else { chunk.part = true; queue.push(chunk); q += chunk.b; }
      } else { queue.push(chunk); q += chunk.b; }
      while (budget > 1e-6 && queue.length) {
        const c = queue[0], s = Math.min(budget, c.b);
        c.b -= s; budget -= s; q -= s; sent[m] += s;
        if (c.b <= 1e-6) { queue.shift(); if (lost[c.g] === 0) doneAt[c.g] = m; }
      }
      while (q > cap + 1e-6 && queue.length) {
        const c = p.full === "oldest" ? queue[0] : queue[queue.length - 1];
        const d = Math.min(q - cap, c.b);
        c.b -= d; q -= d; lost[c.g] += d;
        if (c.b <= 1e-6) (p.full === "oldest" ? queue.shift() : queue.pop());
      }
      if (q < 1) q = Math.max(0, q);
      backlog[m] = q;
    }
    let peak = 0; for (const b of backlog) peak = Math.max(peak, b);
    let lostBytes = 0, lostMin = 0, lostFrom = null, lostTo = null;
    for (let g = 0; g < MINUTES; g++) if (lost[g] > 0) { lostBytes += lost[g]; lostMin += lost[g] / (R * STEP); if (lostFrom === null) lostFrom = g; lostTo = g + 1; }
    const hadOutage = p.outageHours > 0 && o0 < MINUTES;
    const from = hadOutage ? Math.min(o1, MINUTES - 1) : 0;
    let caught = null;
    for (let m = from; m < MINUTES; m++) if (backlog[m] < 1) { caught = m; break; }
    const catchUp = caught === null ? null : caught - from;
    // An alarm raised five minutes after the link returns (or at 10:00 on a normal day).
    const alarmAt = hadOutage ? Math.min(o1 + 5, MINUTES - 1) : 600;
    const alarmDelay = doneAt[alarmAt] < 0 ? null : doneAt[alarmAt] - alarmAt;
    let liveDelay = 0, undelivered = 0;
    for (let g = from; g < MINUTES; g++) { if (doneAt[g] >= 0) liveDelay = Math.max(liveDelay, doneAt[g] - g); else if (lost[g] === 0) undelivered++; }
    return { R, U, cap, o0, o1, backlog, lost, doneAt, sent, peak, lostBytes, lostMin, lostFrom, lostTo, catchUp, alarmAt, alarmDelay,
      liveDelay, undelivered, overloaded: R >= U, daily: R * 86400, MINUTES, STEP, hadOutage };
  }

  function rng(seed) { let s = (Math.imul(seed | 0, 2654435761) ^ 0x9e3779b9) >>> 0 || 1; for (let i = 0; i < 12; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; } return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

  // Fleet rollout. status per device: idle | ok | rolledback | bricked | wrong
  function rollout(p) {
    const N = 200, r = rng(p.seed);
    const affected = Array.from({ length: N }, () => r() < p.share);
    // shuffle rollout order so the canary is a random sample of the fleet
    const order = Array.from({ length: N }, (_, i) => i);
    for (let i = N - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const waves = p.strategy === "canary" ? [10, 50, 200] : [200];
    const status = new Array(N).fill("idle");
    let done = 0, hours = 0, halted = false, haltWave = null;
    for (let w = 0; w < waves.length; w++) {
      let detected = 0;
      for (let k = done; k < waves[w]; k++) {
        const d = order[k];
        if (p.fault === "none" || !affected[d]) { status[d] = "ok"; continue; }
        if (p.fault === "crash") { status[d] = p.ab ? "rolledback" : "bricked"; detected++; continue; }
        // silent fault: the box boots and the service runs, but the model's outputs are wrong
        if (p.health === "output") { status[d] = "rolledback"; detected++; } else status[d] = "wrong";
      }
      done = waves[w]; hours += p.strategy === "canary" ? 4 : 1;
      if (detected > 0 && p.strategy === "canary" && w < waves.length - 1) { halted = true; haltWave = w; break; }
    }
    const count = (s) => status.filter((x) => x === s).length;
    const nAffected = affected.filter(Boolean).length;
    const pCatch = 1 - Math.pow(1 - p.share, 10);
    return { N, status, affected, order, waves, done, hours, halted, haltWave, nAffected, pCatch,
      ok: count("ok"), rolledback: count("rolledback"), bricked: count("bricked"), wrong: count("wrong"), idle: count("idle") };
  }

  const api = { buffer, rollout, REDUCE, rng };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.EdgeSim = api;
})(typeof window !== "undefined" ? window : globalThis);
