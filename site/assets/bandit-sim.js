/**
 * Contextual-bandit logging simulation for the contextual-bandits lesson.
 * ILLUSTRATIVE heat-treat numbers (made up, not plant data). Six contexts (last hardness band x load size),
 * four arms (A lower soak 5 °C, B shorten soak 10 min, C leave settings, D lower soak 20 °C = outside the safe window).
 * An old logging policy shows cards; operators accept or decline; accepted cards are run and verified.
 * We estimate how a NEW policy would do from the old log: raw accept rate, naive "worked" rate,
 * IPS with logged propensities, IPS with guessed propensities. Seeded. Mirrors bandit-exercise.py.
 */
(function (root) {
  const CONTEXTS = ["High · light", "High · heavy", "On · light", "On · heavy", "Low · light", "Low · heavy"];
  const ARMS = ["A · soak −5 °C", "B · soak −10 min", "C · leave as is", "D · soak −20 °C"];
  const SAFE = [true, true, true, false];                      // D sits below the (illustrative) metallurgical window
  // P(batch verified in spec | context, arm): the truth nobody sees directly
  const GOOD = [[0.80, 0.65, 0.35, 0.70], [0.60, 0.80, 0.30, 0.75], [0.55, 0.50, 0.85, 0.30],
                [0.50, 0.55, 0.80, 0.25], [0.25, 0.30, 0.55, 0.10], [0.20, 0.35, 0.60, 0.10]];
  // what the new model believes: right about A-C, over-confident about D when hardness is high
  const MODEL = GOOD.map((row, x) => row.map((p, a) => (a === 3 && x < 2 ? 0.9 : p)));
  const OLD = [0.25, 0.15, 0.60, 0.00];                       // old rule: context-blind, never shows D

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  /** P(operator accepts) rises with how good the arm really is, plus a status-quo bonus for "leave as is". */
  const accept = (x, a, sq) => Math.min(1, 0.3 + 0.5 * GOOD[x][a] + (a === 2 ? sq : 0));

  /** New policy: share g on the model's best allowed arm, the rest spread evenly over the other allowed arms. */
  function newPolicy(g, safeOnly) {
    return MODEL.map((row) => {
      const allowed = row.map((_, a) => !safeOnly || SAFE[a]);
      let best = -1; row.forEach((p, a) => { if (allowed[a] && (best < 0 || p > row[best])) best = a; });
      const others = allowed.filter(Boolean).length - 1;
      return row.map((_, a) => (!allowed[a] ? 0 : a === best ? g : (1 - g) / others));
    });
  }
  /** Value of a policy = P(card accepted AND batch verified in spec), averaged over contexts. */
  function value(pi, sq) {
    let v = 0; for (let x = 0; x < 6; x++) for (let a = 0; a < 4; a++) v += pi[x][a] * accept(x, a, sq) * GOOD[x][a];
    return v / 6;
  }
  function pick(p, u) { let c = 0; for (let a = 0; a < p.length; a++) { c += p[a]; if (u < c) return a; } return p.length - 1; }

  /** One log from the old policy, plus the decline -> "what would you do instead?" follow-up. */
  function makeLog({ n = 1000, sq = 0.15, seed = 1 }) {
    const u = rng(seed), rows = [];
    for (let i = 0; i < n; i++) {
      const x = Math.floor(u() * 6), a = pick(OLD, u()), acc = u() < accept(x, a, sq) ? 1 : 0;
      const good = acc && u() < GOOD[x][a] ? 1 : 0;
      let asked = 0, pref = -1;
      if (!acc) {
        const heavy = x % 2 === 1;                             // busy on heavy loads: asked less often
        asked = u() < (heavy ? 0.3 : 0.8) ? 1 : 0;
        if (asked) { const bestSafe = [0, 1, 2].reduce((b, k) => (GOOD[x][k] > GOOD[x][b] ? k : b), 0); pref = u() < 0.6 ? bestSafe : 2; }
      }
      rows.push({ x, a, p: OLD[a], acc, r: good, asked, pref });
    }
    return rows;
  }
  function estimate(rows, pi) {
    let accSum = 0, rSum = 0, ips = 0, guess = 0, w1 = 0, w2 = 0;
    for (const o of rows) {
      accSum += o.acc; rSum += o.r;
      const w = pi[o.x][o.a] / o.p; ips += w * o.r; w1 += w; w2 += w * w;
      guess += (pi[o.x][o.a] / (1 / 3)) * o.r;                  // propensities not logged: someone assumes "1 in 3"
    }
    const n = rows.length;
    const holes = pi.reduce((s, row) => s + row.reduce((t, q, a) => t + (OLD[a] === 0 ? q : 0), 0), 0) / 6;
    return { acceptRate: accSum / n, workedRate: rSum / n, ips: ips / n, guessed: guess / n, ess: (w1 * w1) / w2, unsupported: holes };
  }
  function adjustStats(rows) {
    const asked = rows.filter((o) => o.asked), declines = rows.filter((o) => !o.acc).length;
    const heavyShare = declines ? rows.filter((o) => !o.acc && o.x % 2 === 1).length / declines : 0;
    const heavyAsked = asked.length ? asked.filter((o) => o.x % 2 === 1).length / asked.length : 0;
    const match = asked.length ? asked.filter((o) => o.pref === [0, 1, 2].reduce((b, k) => (GOOD[o.x][k] > GOOD[o.x][b] ? k : b), 0)).length / asked.length : 0;
    const saidC = asked.length ? asked.filter((o) => o.pref === 2).length / asked.length : 0;
    return { declines, asked: asked.length, heavyShare, heavyAsked, match, saidC };
  }
  function run({ n = 1000, g = 0.8, sq = 0.15, safeOnly = true, seed = 1 }) {
    const pi = newPolicy(g, safeOnly), rows = makeLog({ n, sq, seed });
    return { pi, truth: value(pi, sq), old: value(Array(6).fill(OLD), sq), est: estimate(rows, pi), adjust: adjustStats(rows), rows };
  }
  /** Repeat the whole logging exercise many times: spread and bias of each estimator. */
  function repeat({ n = 1000, g = 0.8, sq = 0.15, safeOnly = true, reps = 200 }) {
    const pi = newPolicy(g, safeOnly), out = { acceptRate: [], workedRate: [], ips: [], guessed: [] };
    for (let s = 1; s <= reps; s++) { const e = estimate(makeLog({ n, sq, seed: 1000 + s }), pi); for (const k in out) out[k].push(e[k]); }
    const stat = (a) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return { mean: m, sd: Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)) }; };
    const res = { truth: value(pi, sq) }; for (const k in out) res[k] = stat(out[k]); return res;
  }
  root.BanditSim = { CONTEXTS, ARMS, SAFE, GOOD, MODEL, OLD, accept, newPolicy, value, makeLog, estimate, adjustStats, run, repeat };
})(typeof window !== "undefined" ? window : globalThis);
