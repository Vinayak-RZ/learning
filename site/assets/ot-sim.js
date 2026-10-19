/**
 * OT telemetry simulation for the "OT protocols" lesson.
 * One made-up tag: hydraulic line pressure (bar) over 10 minutes, with slow drift, a 3 s spike at t = 150 s,
 * a pump start (step) at t = 300 s, and optionally the PLC link dropping between t = 380 and 460 s.
 * Three ways to get it to a historian: Modbus polling, an OPC UA subscription (sampling interval, deadband,
 * publishing interval), and MQTT Sparkplug B report-by-exception from an edge node scanning every 0.5 s.
 * Byte counts are rough application + TCP/IP header estimates, stated in the lesson. Mirrors ot-exercise.py.
 */
(function (root) {
  const DT = 0.1, DURATION = 600, SPIKE = [150, 153], STEP_AT = 300, OUTAGE = [380, 460];
  const EDGE_SCAN = 0.5, TIMEOUT = 1.0, HDR = 54;          // s, s, bytes of Ethernet + IPv4 + TCP headers per frame

  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(u() || 1e-12)) * Math.cos(2 * Math.PI * u());
  }

  function truth(seed = 3) {
    const g = rng(seed), n = Math.round(DURATION / DT) + 1, x = new Array(n);
    let wander = 0;
    for (let i = 0; i < n; i++) {
      const t = i * DT;
      wander = 0.995 * wander + 0.004 * g();
      let v = 6.0 + 0.4 * (t / DURATION) + 0.15 * Math.sin((2 * Math.PI * t) / 240) + wander + 0.02 * g();
      if (t >= SPIKE[0] && t < SPIKE[1]) v += 2.0 * Math.sin((Math.PI * (t - SPIKE[0])) / (SPIKE[1] - SPIKE[0]));
      if (t >= STEP_AT) v += 0.8 * (1 - Math.exp(-(t - STEP_AT) / 4));
      x[i] = v;
    }
    return x;
  }
  const idx = (t) => Math.min(Math.round(t / DT), Math.round(DURATION / DT));
  const down = (t, s) => s.outage && t >= OUTAGE[0] && t < OUTAGE[1];

  /**
   * s: { method: "poll" | "opcua" | "sparkplug", interval, deadband, publish, outage, quality, tags, seed }
   * Returns the historian's stored points (time it arrived, source time, value, quality) and the KPIs.
   */
  function simulate(s) {
    const x = truth(s.seed || 3), pts = [];       // pts: { t: arrival, ts: source time, v, q: "good" | "bad" | "stale" }
    let msgs = 0, wireBytes = 0, detect = null;
    if (s.method === "poll") {
      let failing = false;
      for (let t = 0; t <= DURATION + 1e-9; t += s.interval) {
        msgs++;
        if (down(t, s)) {
          if (!failing) { failing = true; if (s.quality) { pts.push({ t: t + TIMEOUT, ts: t + TIMEOUT, v: null, q: "bad" }); detect = t + TIMEOUT - OUTAGE[0]; } }
          if (!s.quality && pts.length) { const last = pts[pts.length - 1]; pts.push({ t: t + TIMEOUT, ts: t + TIMEOUT, v: last.v, q: "good" }); }
          continue;
        }
        failing = false;
        pts.push({ t, ts: t, v: x[idx(t)], q: "good" });
      }
    } else if (s.method === "opcua") {
      let last = null, queue = [], failing = false;
      const flush = (tp) => { if (queue.length) { msgs++; queue.forEach((p) => pts.push({ ...p, t: tp })); queue = []; } };
      let nextPub = s.publish;
      for (let t = 0; t <= DURATION + 1e-9; t += s.interval) {
        while (nextPub <= t + 1e-9) { flush(nextPub); nextPub += s.publish; }
        if (down(t, s)) {
          if (!failing) { failing = true; if (s.quality) queue.push({ ts: t + TIMEOUT, v: null, q: "bad" }); }
          continue;                                  // quality ignored: client sees no notification, keeps last value
        }
        if (failing) { failing = false; last = null; }
        const v = x[idx(t)];
        if (last === null || Math.abs(v - last) > s.deadband) { queue.push({ ts: t, v, q: "good" }); last = v; }
      }
      flush(nextPub);
      const bad = pts.find((p) => p.q === "bad"); if (bad) detect = bad.t - OUTAGE[0];
    } else {
      let last = null, failing = false;
      for (let t = 0; t <= DURATION + 1e-9; t += EDGE_SCAN) {
        if (down(t, s)) {
          if (!failing) { failing = true; if (s.quality) { msgs++; pts.push({ t: t + TIMEOUT, ts: t + TIMEOUT, v: null, q: "stale" }); detect = t + TIMEOUT - OUTAGE[0]; } }
          continue;
        }
        if (failing) { failing = false; last = null; }   // DBIRTH re-sends every metric's current value
        const v = x[idx(t)];
        if (last === null || Math.abs(v - last) > s.deadband) { msgs++; pts.push({ t, ts: t, v, q: "good" }); last = v; }
      }
    }
    pts.sort((a, b) => a.t - b.t);

    // Reconstruct what the historian shows at every instant (step-hold of the newest arrived value)
    const n = x.length, shown = new Array(n), qual = new Array(n);
    let j = -1;
    for (let i = 0; i < n; i++) {
      const t = i * DT;
      while (j + 1 < pts.length && pts[j + 1].t <= t + 1e-9) j++;
      if (j < 0) { shown[i] = null; qual[i] = "none"; continue; }
      const p = pts[j];
      if (p.v === null) { shown[i] = null; qual[i] = p.q; }
      else { let k = j; while (k >= 0 && pts[k].v === null) k--; shown[i] = p.v; qual[i] = "good"; }
    }
    // Accuracy is judged on source timestamps (what the historian stores), separately from latency
    const byTs = pts.filter((p) => p.v !== null).slice().sort((a, b) => a.ts - b.ts);
    let sse = 0, cnt = 0, lieSeconds = 0, k = -1;
    for (let i = 0; i < n; i++) {
      const t = i * DT;
      if (down(t, s)) { if (qual[i] === "good") lieSeconds += DT; continue; }   // flat line during outage shown as Good
      while (k + 1 < byTs.length && byTs[k + 1].ts <= t + 1e-9) k++;
      if (k < 0 || t < 2) continue;
      sse += (byTs[k].v - x[i]) ** 2; cnt++;
    }
    const rms = Math.sqrt(sse / Math.max(1, cnt));
    const spikePeak = Math.max(...x.slice(idx(SPIKE[0]), idx(SPIKE[1])));
    const stored = pts.filter((p) => p.v !== null && p.ts >= SPIKE[0] && p.ts < SPIKE[1]).map((p) => p.v);
    const spikeSeen = stored.length ? Math.max(...stored) : null;
    const spikeCaught = spikeSeen !== null && spikeSeen - 6.2 > 0.5 * (spikePeak - 6.2);
    const latency = s.method === "poll" ? s.interval : s.method === "opcua" ? s.interval + s.publish : EDGE_SCAN;
    const bw = bandwidth(s, msgs, pts);
    return { x, pts, shown, qual, msgs, rms, lieSeconds, detect, spikeCaught, spikeSeen, spikePeak, latency, bw, DT, DURATION, SPIKE, STEP_AT, OUTAGE };
  }

  /**
   * Rough bytes per second for `tags` tags: a share `busy` behave like this one, the rest are quiet
   * (one real change per 10 minutes, like setpoints, valve states, alarms). Polling pays for every tag every cycle.
   */
  function bandwidth(s, msgs, pts) {
    const N = s.tags || 1, busy = s.busy === undefined ? 0.2 : s.busy;
    const busyRate = pts.filter((p) => p.v !== null).length / DURATION, quietRate = 1 / DURATION;
    const changes = N * (busy * busyRate + (1 - busy) * quietRate);            // value updates per second, all tags
    if (s.method === "poll") {
      const regs = 2 * N, reads = Math.ceil(regs / 125);              // float32 = 2 registers; 125 registers per read
      const perCycle = reads * ((12 + HDR) + (9 + HDR)) + regs * 2;   // request ADU 12 B, response ADU 9 B + 2 B per register
      return perCycle / s.interval;
    }
    if (s.method === "opcua") {
      const notif = 34;                                               // ~ bytes per MonitoredItemNotification (value + status + 2 timestamps)
      const perPublish = 120 + HDR;                                   // Publish response framing + chunk/security headers, rough
      return changes * notif + perPublish / s.publish;
    }
    const metric = 22, frame = HDR + 2 + 2 + 32 + 12;                 // per-metric protobuf; MQTT fixed hdr + topic + payload header
    const pAny = 1 - Math.exp(-changes * EDGE_SCAN);                  // chance a scan has at least one change to send
    return changes * metric + (pAny / EDGE_SCAN) * frame;
  }

  const api = { simulate, truth, bandwidth, DT, DURATION, SPIKE, STEP_AT, OUTAGE, EDGE_SCAN };
  if (typeof module !== "undefined") module.exports = api;
  else root.OtSim = api;
})(this);
