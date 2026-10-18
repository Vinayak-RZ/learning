/**
 * Review-loop simulation for the automation-bias lesson.
 * ILLUSTRATIVE numbers (made up, not plant data and not the Beck et al. results).
 * A recommender writes heat-treat / forging cards; some are wrong (an "obvious" slip such as a wrong
 * furnace or swapped digits, or a "subtle" error that needs process knowledge to see). Six reviewers with
 * different trust in the system accept or decline. Declining can cost one tap or a typed correction.
 * Seeded audit cards with known answers estimate the crew's catch and false-flag rates, which then
 * correct the decline rate into an estimate of the model's real accuracy. Seeded. Mirrors autobias-exercise.py.
 */
(function (root) {
  const REVIEWERS = ["R1", "R2", "R3", "R4", "R5", "R6"];
  const TRUST = [0.15, 0.30, 0.45, 0.55, 0.70, 0.85];         // 0 = sceptic, 1 = takes the card as given
  const CAP = { obvious: 0.92, subtle: 0.50 };                  // best-case catch rate per error type
  const TRUST_PULL = 0.55, EFFORT_PULL = 0.30, FALSE_FLAG = 0.14;
  const LEVELS = ["One tap", "Tap + pick a reason", "Type the correct value + reason"];

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
  const trustOf = (r, shift) => clamp(TRUST[r] + shift);
  /** P(decline) for a card. effort 0..1 (0 = one tap, 1 = typed correction). */
  function pDecline(wrong, type, t, effort) {
    if (wrong) return CAP[type] * (1 - TRUST_PULL * t) * (1 - EFFORT_PULL * effort);
    return FALSE_FLAG * (1 - 0.7 * t) * (1 - 0.5 * effort);
  }
  function wilson(k, n, z = 1.645) {
    if (!n) return [0, 1];
    const p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
    return [clamp(c - h), clamp(c + h)];
  }
  /** One week of cards. Returns truth, what the dashboard would show, and the audit estimates. */
  function run(o) {
    const { n = 1000, err = 0.15, subtle = 0.5, shift = 0, effort = 0, split = false, audit = 0.1, easyAudit = false, seed = 1 } = o;
    const R = rng(seed), eff = split ? 0 : effort;
    const per = REVIEWERS.map(() => ({ cards: 0, acc: 0, wrong: 0, caught: 0 }));
    let wrong = 0, caught = 0, decl = 0, falseFlags = 0, subtleWrong = 0, subtleCaught = 0;
    for (let i = 0; i < n; i++) {
      const r = Math.floor(R() * 6), w = R() < err, type = R() < subtle ? "subtle" : "obvious";
      const d = R() < pDecline(w, type, trustOf(r, shift), eff), p = per[r];
      p.cards++; if (!d) p.acc++;
      if (w) { wrong++; p.wrong++; if (type === "subtle") subtleWrong++; if (d) { caught++; p.caught++; if (type === "subtle") subtleCaught++; } }
      if (d) { decl++; if (!w) falseFlags++; }
    }
    const nSeed = Math.round(n * audit), nsW = Math.ceil(nSeed / 2), nsR = nSeed - nsW;
    let sC = 0, sF = 0;
    for (let i = 0; i < nsW; i++) { const r = Math.floor(R() * 6), type = (R() < subtle && !easyAudit) ? "subtle" : "obvious"; if (R() < pDecline(true, type, trustOf(r, shift), eff)) sC++; }
    for (let i = 0; i < nsR; i++) { const r = Math.floor(R() * 6); if (R() < pDecline(false, "obvious", trustOf(r, shift), eff)) sF++; }
    const D = decl / n, cHat = nsW ? sC / nsW : NaN, fHat = nsR ? sF / nsR : NaN;
    const eHat = nSeed && cHat - fHat > 0.02 ? clamp((D - fHat) / (cHat - fHat)) : NaN;
    return {
      n, accept: 1 - D, accuracy: 1 - wrong / n, catchRate: wrong ? caught / wrong : 0,
      subtleCatch: subtleWrong ? subtleCaught / subtleWrong : 0, obviousCatch: wrong - subtleWrong ? (caught - subtleCaught) / (wrong - subtleWrong) : 0,
      slipped: wrong - caught, falseFlags, wrong, corrections: split ? decl : 0,
      audit: { n: nSeed, wrong: nsW, caught: sC, right: nsR, flagged: sF, cHat, fHat, ci: wilson(sC, nsW), accuracyHat: 1 - eHat },
      reviewers: per.map((p, i) => ({ id: REVIEWERS[i], trust: trustOf(i, shift), cards: p.cards, accept: p.cards ? p.acc / p.cards : 0, catchRate: p.wrong ? p.caught / p.wrong : NaN, wrong: p.wrong })),
    };
  }
  /** Average many weeks: shows what is systematic and what is noise. */
  function repeat(o, reps = 200) {
    const ks = ["accept", "accuracy", "catchRate"], acc = { accept: [], accuracy: [], catchRate: [], cHat: [], accuracyHat: [] };
    for (let s = 1; s <= reps; s++) { const r = run({ ...o, seed: 1000 + s }); ks.forEach((k) => acc[k].push(r[k])); if (!isNaN(r.audit.cHat)) acc.cHat.push(r.audit.cHat); if (!isNaN(r.audit.accuracyHat)) acc.accuracyHat.push(r.audit.accuracyHat); }
    const stat = (a) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return { mean: m, sd: Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, a.length - 1)) }; };
    const out = {}; for (const k in acc) out[k] = acc[k].length ? stat(acc[k]) : { mean: NaN, sd: NaN }; return out;
  }
  root.AutobiasSim = { REVIEWERS, TRUST, CAP, LEVELS, pDecline, wilson, run, repeat };
})(typeof window !== "undefined" ? window : globalThis);
