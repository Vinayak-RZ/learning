// Forking paths vs a pre-committed, host-governed tool batch. Toy model, made-up numbers.
// Mirrors governed-agent-exercise.py (same tools, same rules; different random stream).
(function () {
  "use strict";

  // name, card scope ("type" may name the fault, "exists" may only say "something is wrong"),
  // role after the reference preflight, P(agree with "probe drift" | probe drift), P(agree | quench delay)
  const TOOLS = [
    { name: "CP mean shift, regime-matched", scope: "type", role: "corroborative", p: { probe: 0.75, quench: 0.08 } },
    { name: "Gas-flow variance shift", scope: "type", role: "advisory", p: { probe: 0.50, quench: 0.25 } },
    { name: "Probe vs IR CO₂ correlation break", scope: "type", role: "corroborative", p: { probe: 0.80, quench: 0.06 } },
    { name: "T² over limit", scope: "exists", role: "corroborative", p: { probe: 0.80, quench: 0.70 } },
    { name: "SPE over limit", scope: "exists", role: "corroborative", p: { probe: 0.75, quench: 0.70 } },
    { name: "Autoencoder residual", scope: "exists", role: "advisory", p: { probe: 0.70, quench: 0.65 } },
    { name: "Mean shift, pooled baseline", scope: "type", role: "advisory", p: { probe: 0.60, quench: 0.35 } },
    { name: "CP slope over the cycle", scope: "type", role: "advisory", p: { probe: 0.45, quench: 0.25 } },
  ];
  const TYPE_IDX = TOOLS.map((t, i) => (t.scope === "type" ? i : -1)).filter((i) => i >= 0);
  const ALL_IDX = TOOLS.map((_, i) => i);
  const BATCH = 3, MAX_BUDGET = 12, N_CASES = 4000;

  function rng(seed) { // mulberry32
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function pick(r, pool, n) {
    const a = pool.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a.slice(0, n);
  }

  // One investigation. Returns packets and the outcome: "confirmed" | "not" | "review".
  function investigate(strategy, truth, budget, r) {
    const packets = [];
    if (strategy === "forking") {
      for (let k = 0; k < budget; k++) {
        const i = Math.floor(r() * TOOLS.length), agree = r() < TOOLS[i].p[truth];
        packets.push({ i, agree, counts: "decides" });
        if (agree) return { packets, outcome: "confirmed", calls: k + 1 };
      }
      return { packets, outcome: "not", calls: budget };
    }
    const pool = strategy === "host" ? TYPE_IDX : ALL_IDX;
    pick(r, pool, BATCH).forEach((i) => packets.push({ i, agree: r() < TOOLS[i].p[truth] }));
    if (strategy === "vote") {
      packets.forEach((p) => (p.counts = "votes"));
      const yes = packets.filter((p) => p.agree).length;
      return { packets, outcome: yes >= 2 ? "confirmed" : "not", calls: BATCH };
    }
    packets.forEach((p) => (p.counts = TOOLS[p.i].role === "corroborative" ? "decides" : "advises"));
    const corr = packets.filter((p) => p.counts === "decides");
    const cYes = corr.some((p) => p.agree), cNo = corr.some((p) => !p.agree);
    let outcome = "not";
    if (cYes && !cNo) outcome = "confirmed";
    else if (!corr.length || (cYes && cNo)) outcome = "review";
    return { packets, outcome, calls: BATCH };
  }

  function rates(strategy, truth, budget, seed) {
    const r = rng(seed);
    let conf = 0, review = 0, calls = 0;
    for (let n = 0; n < N_CASES; n++) {
      const o = investigate(strategy, truth, budget, r);
      if (o.outcome === "confirmed") conf++;
      if (o.outcome === "review") review++;
      calls += o.calls;
    }
    return { confirmed: conf / N_CASES, review: review / N_CASES, calls: calls / N_CASES };
  }

  // Confirmation rate against budget for each strategy (vote and host do not depend on budget).
  function curves(truth, seed) {
    const forking = [];
    for (let b = 1; b <= MAX_BUDGET; b++) forking.push(rates("forking", truth, b, seed + b).confirmed);
    return { forking, vote: rates("vote", truth, BATCH, seed + 101).confirmed, host: rates("host", truth, BATCH, seed + 202).confirmed };
  }

  function example(strategy, truth, budget, seed) { return investigate(strategy, truth, budget, rng(seed * 7919 + 13)); }

  window.GovSim = { TOOLS, BATCH, MAX_BUDGET, N_CASES, rates, curves, example };
})();
