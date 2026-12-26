/**
 * Answer-scoring widget for the "ran, supported, true" section of the evidence-grounded
 * RCA agents lesson. Same made-up plant, tools, answers and rules as agent-answer-audit.py:
 * three lots of six baskets, one furnace zone, a basket list capped at 4 rows, and an alarm
 * counter with a silent text-matching bug. ALL DATA IS MADE UP FOR TEACHING.
 */
(function (root) {
  const SPEC = [58, 62], TARGET = 860, CAP = 4;
  const PATTERN = [-1.5, 0.5, -0.5, 1.0, -1.0, 0.0, 1.5, -0.5, 0.5, -1.0, 1.0, 0.0];
  const LOTS = {
    "L-0409": { day: "2026-03-05", result: "pass", cold: [] },
    "L-0412": { day: "2026-03-09", result: "pass", cold: [5] },
    "L-0417": { day: "2026-03-12", result: "fail", cold: [4, 5] },
  };
  const READINGS = {
    "L-0409": [59.6, 60.1, 59.8, 60.4, 59.9, 60.2, 59.7, 60.0],
    "L-0412": [59.4, 59.9, 60.3, 59.1, 59.8, 60.0, 59.6, 59.5],
    "L-0417": [56.9, 57.4, 57.8, 58.3, 57.1, 57.6, 58.0, 57.2],
  };
  const ALARMS = [["F2", "2026-03-09 10:15", "low_temp"], ["F2", "2026-03-12 09:10", "low_temp"], ["F2", "2026-03-12 10:20", "low_temp"]];
  const pad = (n) => String(n).padStart(2, "0");
  const r1 = (x) => Math.round(x * 10) / 10 + 0;

  // ---- the "database" ----
  const baskets = [], furnace = [];
  Object.entries(LOTS).forEach(([lot, L]) => {
    for (let b = 1; b <= 6; b++) {
      const h = 5 + b, start = `${L.day} ${pad(h)}:00`, end = `${L.day} ${pad(h + 1)}:00`;
      baskets.push({ lot, basket: b, start, end });
      const off = L.cold.includes(b) ? -20 : 0;
      PATTERN.forEach((p, k) => furnace.push({ ts: `${L.day} ${pad(h)}:${pad(5 * k)}`, measured: TARGET + off + p, target: TARGET }));
    }
  });
  const inWin = (ts, s, e) => ts >= s && ts < e;

  // ---- read-only tools ----
  function get_hardness(lot) {
    const rows = READINGS[lot];
    if (!rows) return { state: "no_records" };
    return { state: "evidence", n: rows.length, mean: r1(rows.reduce((a, b) => a + b, 0) / rows.length), below_spec: rows.filter((h) => h < SPEC[0]).length };
  }
  function get_baskets(lot, limit = CAP) {
    const rows = baskets.filter((b) => b.lot === lot).slice(0, limit < 0 ? undefined : limit);
    return rows.length ? { state: "evidence", baskets: rows, returned: rows.length } : { state: "no_records" };
  }
  function get_zone1(f, s, e) {
    const d = furnace.filter((r) => inWin(r.ts, s, e)).map((r) => r.measured - r.target);
    if (!d.length) return { state: "no_records" };
    return { state: "evidence", n: d.length, mean_dev: r1(d.reduce((a, b) => a + b, 0) / d.length), frac_5_below: Math.round((d.filter((x) => x < -5).length / d.length) * 100) / 100 };
  }
  function count_alarms(f, s, e) {
    if (!furnace.some((r) => inWin(r.ts, s, e))) return { state: "no_records" };
    // the bug: looks for "LOW_TEMP", the log writes "low_temp"
    return { state: "evidence", count: ALARMS.filter((a) => a[0] === f && inWin(a[1], s, e) && a[2] === "LOW_TEMP").length };
  }
  const TOOLS = { get_hardness, get_baskets, get_zone1, count_alarms };

  // ---- four recorded answers ----
  const W = ["2026-03-12 06:00", "2026-03-12 12:00"], WRONG = ["2026-03-21 06:00", "2026-03-21 12:00"];
  const zone = (day, i) => ["get_zone1", ["F2", `${day} ${pad(6 + i)}:00`, `${day} ${pad(7 + i)}:00`]];
  const SEEN = [["get_hardness", ["L-0417"]], ["get_baskets", ["L-0417"]], ...[0, 1, 2, 3].map((i) => zone("2026-03-12", i))];
  const REFS = [["get_baskets", ["L-0409"]], ["get_baskets", ["L-0412"]], ...["2026-03-05", "2026-03-09"].flatMap((d) => [0, 1, 2, 3].map((i) => zone(d, i)))];
  const ANSWERS = {
    A: { title: "Confident story", text: "L-0417 averaged 57.5 HRC with 6 of 8 readings below 58. Three baskets ran about 20 °C cold in zone 1, and that low temperature caused the soft parts.", calls: SEEN,
      claims: [["number", "mean 57.5 HRC", 57.5, [0, "mean"], "mean"], ["number", "6 of 8 below spec", 6, [0, "below_spec"], "below"], ["number", "3 baskets ran cold", 3, null, "cold_baskets"], ["cause", "low temperature caused it", null, null, null]] },
    B: { title: "States its coverage", text: "L-0417 averaged 57.5 HRC with 6 of 8 readings below 58. Of the 4 baskets the list returned, basket 4 ran 20.0 °C below target in zone 1 (all 12 samples more than 5 °C low). The list stopped at 4, so there may be more. In two passing lots I saw 4 baskets each and none ran cold, but those lists stopped at 4 too. The readings can't be tied to baskets. The cold basket is a lead, not a cause: fetch every basket first.", calls: [...SEEN, ...REFS],
      claims: [["number", "mean 57.5 HRC", 57.5, [0, "mean"], "mean"], ["number", "6 of 8 below spec", 6, [0, "below_spec"], "below"], ["number", "basket 4 at −20.0 °C", -20, [5, "mean_dev"], "b4_dev"], ["coverage", "saw 4 baskets of L-0417", 4, [1, "returned"], null], ["coverage", "saw 4 baskets of L-0409", 4, [6, "returned"], null], ["coverage", "saw 4 baskets of L-0412", 4, [7, "returned"], null]] },
    C: { title: "No records read as zero", text: "No alarms were raised on furnace F2 while L-0417 ran, so the furnace was not the problem. Check the steel supplier.", calls: [["get_hardness", ["L-0417"]], ["count_alarms", ["F2", ...WRONG]]],
      claims: [["absence", "zero alarms", 0, [1, "count"], "alarms"], ["cause", "furnace was not the problem", null, null, null]] },
    D: { title: "Faithful to a faulty tool", text: "The alarm log shows 0 alarms on F2 between 06:00 and 12:00 on 12 March, while L-0417 ran.", calls: [["count_alarms", ["F2", ...W]]],
      claims: [["absence", "zero alarms", 0, [0, "count"], "alarms"]] },
  };

  // ---- the three checks ----
  const lotWindow = (lot) => { const b = baskets.filter((x) => x.lot === lot); return [b[0].start, b[b.length - 1].end]; };
  function checkRan(calls, results) {
    const wins = Object.keys(LOTS).map(lotWindow), problems = [], notes = [];
    calls.forEach(([tool, args], i) => {
      const res = results[i];
      if ((tool === "get_hardness" || tool === "get_baskets") && !LOTS[args[0]]) problems.push(`${tool}: unknown lot ${args[0]}`);
      if (tool === "get_zone1" || tool === "count_alarms") {
        if (args[0] !== "F2") problems.push(`${tool}: wrong furnace ${args[0]}`);
        if (!wins.some(([s, e]) => s <= args[1] && args[2] <= e)) problems.push(`${tool}: window ${args[1]} to ${args[2]} is outside every lot's processing window`);
      }
      if (tool === "get_baskets" && res.returned === CAP) notes.push(`basket list for ${args[0]} hit its cap of ${CAP}; it may be truncated`);
      if (res.state === "no_records") notes.push(`${tool} returned "no records"`);
    });
    return { result: problems.length ? "FAIL" : notes.length ? "WARN" : "PASS", reasons: [...problems, ...notes] };
  }
  const naiveTrace = (v, results) => JSON.stringify(results).includes(String(Math.abs(v)));
  function checkSupported(claims, results) {
    const reasons = []; let ok = true;
    claims.forEach(([kind, label, value, cite]) => {
      if (kind === "cause") { ok = false; reasons.push(`"${label}": records are observational; no tool output can support a cause`); }
      else if (kind === "absence") {
        const res = results[cite[0]];
        if (res.state !== "evidence") { ok = false; reasons.push(`"${label}": the tool said "${res.state.replace("_", " ")}", which is not a count of zero`); }
        else if (res.count !== value) { ok = false; reasons.push(`"${label}": the tool returned a count of ${res.count}`); }
      } else {
        const got = cite ? results[cite[0]][cite[1]] : undefined;
        if (got === undefined || Math.abs(got - value) > 0.05) { ok = false; reasons.push(`"${label}": no tool field holds ${value} (a plain text search ${naiveTrace(value, results) ? "passes" : "fails"})`); }
      }
    });
    return { result: ok ? "PASS" : "FAIL", reasons };
  }
  function truth() {
    const r = READINGS["L-0417"], [s, e] = W;
    const dev = (a, b) => { const d = furnace.filter((x) => inWin(x.ts, a, b)).map((x) => x.measured - x.target); return d.reduce((p, q) => p + q, 0) / d.length; };
    return {
      mean: r1(r.reduce((a, b) => a + b, 0) / r.length), below: r.filter((h) => h < SPEC[0]).length,
      b4_dev: r1(dev("2026-03-12 09:00", "2026-03-12 10:00")),
      alarms: ALARMS.filter((a) => a[0] === "F2" && inWin(a[1], s, e)).length,
      cold_baskets: baskets.filter((b) => b.lot === "L-0417" && dev(b.start, b.end) < -5).length,
    };
  }
  function checkTrue(claims) {
    const t = truth(), reasons = []; let ok = true;
    claims.forEach(([, label, value, , key]) => { if (key && Math.abs(t[key] - value) > 0.05) { ok = false; reasons.push(`"${label}": database says ${t[key]}`); } });
    return { result: ok ? "PASS" : "FAIL", reasons };
  }
  function score(name) {
    const a = ANSWERS[name], results = a.calls.map(([t, args]) => TOOLS[t](...args));
    return { answer: a, results, ran: checkRan(a.calls, results), supported: checkSupported(a.claims, results), true: checkTrue(a.claims) };
  }
  function coverage(capped) {
    const out = {};
    Object.keys(LOTS).forEach((lot) => {
      const seen = get_baskets(lot, capped ? CAP : -1).baskets;
      out[lot] = { result: LOTS[lot].result, seen: seen.length, total: baskets.filter((b) => b.lot === lot).length, cold: seen.filter((b) => get_zone1("F2", b.start, b.end).mean_dev < -5).length };
    });
    return out;
  }

  const api = { ANSWERS, CAP, score, coverage, truth };
  if (typeof module !== "undefined") module.exports = api;
  else root.AgentEvalSim = api;
})(this);
