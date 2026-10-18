/**
 * Induction-heating line twin + controllers for the smart-forging RL lesson.
 * Structure follows Ma et al. (2022, arXiv 2201.10268): a 1-D bar cut into equal segments with uniform
 * temperature and no heat exchange between them (their eq. 1), coil efficiency k ≈ 0.9 below the Curie
 * point (~800 °C) and ≈ 0.2 above, free convection 1.86·ΔT^1.33 and radiation σε(T⁴−Tₐ⁴) (eqs. 2–3),
 * five zones with zones 1–2 fixed and zones 3–5 controlled, and their reward R = R_even + R_heat + R_move.
 * ALL physical numbers (bar diameter, powers, zone lengths, emissivity, specific heat) are ILLUSTRATIVE,
 * chosen so the toy line reaches forging temperature; they are not the paper's plant.
 * The learner is a cross-entropy search over a 6-number feedback policy, not PPO. Seeded. Mirrors forge-exercise.py.
 */
(function (root) {
  const SIG = 5.67e-8, D = 0.15, L = 0.2, N = 20, RHO = 7850, CV = 600, TA = 20, TC = 800, DT = 1;
  const M = Math.PI * (D / 2) ** 2 * L * RHO, AREA = Math.PI * D * L;
  const ZLEN = 4, ZONES = [[0, 4], [4, 8], [8, 12], [12, 16], [16, 20]], EXIT = 21, V = 0.04, BAR = N * L;
  const FIXED = [1.6e6, 1.6e6], PMAX = 4e6;
  const TARGET = [700, 800, 960, 1040, 1085], FINAL = 1070;
  const REQ = [1010, 1090], DES = [1060, 1080], TMAX = 1100;
  const TWIN = { kLow: 0.9, kHigh: 0.2, eps: 0.8 }, PLANT = { kLow: 0.9, kHigh: 0.16, eps: 0.85 };
  const HOLD = { start: 16, time: 540, turns: [64, 60, 60, 64, 64, 60, 60, 64], speed: 0.04 };

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const gauss = (R) => Math.sqrt(-2 * Math.log(R() + 1e-12)) * Math.cos(2 * Math.PI * R());
  const loss = (T, eps) => AREA * 1.86 * Math.max(0, T - TA) ** 1.33 + AREA * SIG * eps * ((T + 273) ** 4 - (TA + 273) ** 4);
  /** Zone index (0-4) under position x, or -1. */
  const zoneAt = (x) => { for (let z = 0; z < 5; z++) if (x >= ZONES[z][0] && x < ZONES[z][1]) return z; return -1; };

  /**
   * Policy: P_z = clip(b_z + g_z·(target_z − mean measured T in zone z), 0, PMAX) for z = 3..5.
   * params = [b3, b4, b5, g3, g4, g5] in MW and MW/K·100. Hold policy uses holdTarget instead of TARGET.
   */
  function powers(params, Tz, hold) {
    const out = [...FIXED, 0, 0, 0];
    for (let j = 0; j < 3; j++) {
      const z = j + 2, b = params[j] * 1e6, g = params[3 + j] * 1e4, tgt = hold ? params[6 + j] ?? 900 : TARGET[z];
      out[z] = isNaN(Tz[z]) ? b : Math.min(PMAX, Math.max(0, b + g * (tgt - Tz[z])));
    }
    if (hold) { out[0] = 0; out[1] = 0; }
    return out;
  }
  /**
   * One episode. mode "normal": cold bar enters and leaves. mode "hold": bar heated up to head = HOLD.start,
   * then oscillates for HOLD.time s under the hold controller, then resumes under the run controller.
   * opts: { ctrl, holdCtrl, physics, mask, noise, seed, startJitter }
   */
  function episode(o) {
    const P = o.physics || TWIN, R = rng(o.seed || 1), noise = o.noise ?? 3;
    const T = new Array(N).fill(TA + (o.noise ? gauss(R) * 5 : 0));
    let head = 0, t = 0, reward = 0, rEven = 0, rHeat = 0, rMove = 0, overheated = false, maxT = 0;
    const holdAt = o.mode === "hold" ? HOLD.start + (o.startJitter ? (R() - 0.5) * 2 * o.startJitter : 0) : Infinity;
    let phase = "run", holdT = 0, dir = -1, turn = 0, turnT = 0;
    const trace = [], Tout = new Array(N).fill(NaN), segMax = new Array(N).fill(-Infinity);
    while (head - BAR < EXIT && t < 4000) {
      if (phase === "run" && head >= holdAt) { phase = "hold"; }
      const ctrl = phase === "hold" ? o.holdCtrl : (o.mode === "hold" && head >= holdAt ? o.afterCtrl || o.ctrl : o.ctrl);
      // measured mean temperature per zone (pyrometer noise)
      const sum = [0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0];
      for (let i = 0; i < N; i++) { const z = zoneAt(head - (i + 0.5) * L); if (z >= 0) { sum[z] += T[i] + gauss(R) * noise; cnt[z]++; } }
      const Tz = sum.map((s, z) => (cnt[z] ? s / cnt[z] : NaN));
      const p = ctrl.fixed ? (phase === "hold" ? [0, 0, ...ctrl.fixed.map((v) => v * 1e6)] : [...FIXED, ...ctrl.fixed.map((v) => v * 1e6)]) : powers(ctrl.params, Tz, phase === "hold");
      if (o.mask) for (let i = 0; i < N; i++) { const z = zoneAt(head - (i + 0.5) * L); if (z >= 2 && T[i] > o.mask) p[z] = 0; }
      for (let i = 0; i < N; i++) {
        const z = zoneAt(head - (i + 0.5) * L), q = z >= 0 ? p[z] / (ZLEN / L) : 0, k = T[i] < TC ? P.kLow : P.kHigh;
        T[i] += ((k * q - loss(T[i], P.eps)) * DT) / (M * CV);
        if (T[i] > maxT) maxT = T[i];
        if (T[i] > segMax[i]) segMax[i] = T[i];
      }
      // reward (paper's three parts; per-element target = target of the zone it is in, FINAL outside)
      let mae = 0; for (let i = 0; i < N; i++) { const z = zoneAt(head - (i + 0.5) * L); mae += Math.abs(T[i] - (z >= 0 ? TARGET[z] : FINAL)); } mae /= N;
      const re = Math.min(1, Math.max(-2, -Math.log10(mae))), hot = T.some((v) => v > TMAX), rh = hot ? -5 : 0, rm = 3 * Math.min(1, Math.max(0, head / EXIT));
      if (T.some((v) => v > TMAX)) overheated = true;
      rEven += re; rHeat += rh; rMove += rm; reward += re + rh + rm;
      if (phase === "hold") {
        head += dir * HOLD.speed * DT; turnT += DT; holdT += DT;
        if (turnT >= HOLD.turns[turn % HOLD.turns.length]) { turnT = 0; turn++; dir = -dir; }
        if (holdT >= HOLD.time) phase = "after";
      } else head += V * DT;
      for (let i = 0; i < N; i++) if (isNaN(Tout[i]) && head - (i + 0.5) * L >= EXIT) Tout[i] = T[i];
      t += DT;
      if (o.trace && t % 10 === 0) trace.push([t, head, ...T]);
    }
    for (let i = 0; i < N; i++) if (isNaN(Tout[i])) Tout[i] = T[i];
    const ok = (i) => segMax[i] <= TMAX;   // a piece that went above 1100 °C anywhere is degraded, whatever it leaves at
    const inDes = Tout.filter((v, i) => ok(i) && v >= DES[0] && v <= DES[1]).length / N, inReq = Tout.filter((v, i) => ok(i) && v >= REQ[0] && v <= REQ[1]).length / N;
    const hotPieces = segMax.filter((v) => v > TMAX).length / N;
    return { T: Tout, segMax, hotPieces, reward, rEven, rHeat, rMove, steps: t, maxT, overheated, inDes, inReq, trace };
  }
  /** Run many stochastic episodes (pyrometer noise, start temperature, hold start position). */
  function evaluate(o, n = 40, seed0 = 100) {
    const all = [];
    for (let s = 0; s < n; s++) all.push(episode({ ...o, noise: 3, startJitter: 1, seed: seed0 + s }));
    const seg = Array.from({ length: N }, (_, i) => { const v = all.map((e) => e.T[i]).sort((a, b) => a - b); return { min: v[0], med: v[Math.floor(n / 2)], max: v[n - 1], peak: Math.max(...all.map((e) => e.segMax[i])) }; });
    const mean = (f) => all.reduce((s, e) => s + f(e), 0) / n;
    return { seg, inDes: mean((e) => e.inDes), inReq: mean((e) => e.inReq), overheat: mean((e) => (e.overheated ? 1 : 0)), hotPieces: mean((e) => e.hotPieces), reward: mean((e) => e.reward), maxT: Math.max(...all.map((e) => e.maxT)), n };
  }
  /** Cross-entropy search over policy parameters, scored by the paper-style episode reward in the twin. */
  function train(o) {
    const { mode = "normal", iters = 12, pop = 24, elite = 6, eps = 3, seed = 7, init } = o;
    const R = rng(seed), dim = mode === "hold" ? 9 : 6;
    let mu = init ? [...init] : [2, 2, 2, 1, 1, 1, 900, 900, 900].slice(0, dim), sd = [1, 1, 1, 1, 1, 1, 60, 60, 60].slice(0, dim);
    const lo = [0, 0, 0, 0, 0, 0, 700, 700, 700], hi = [4, 4, 4, 5, 5, 5, 1050, 1050, 1050];
    const history = [];
    const score = (th) => { let s = 0; for (let e = 0; e < eps; e++) {
      const c = { params: th.slice(0, 6) }, h = { params: [...th.slice(0, 6), ...(th.slice(6).length ? th.slice(6) : [900, 900, 900])] };
      s += episode({ mode, ctrl: o.runCtrl || c, holdCtrl: h, noise: 3, startJitter: 1, seed: 1000 + e }).reward; } return s / eps; };
    for (let it = 0; it < iters; it++) {
      const cand = [];
      for (let p = 0; p < pop; p++) { const th = mu.map((m, d) => Math.min(hi[d], Math.max(lo[d], m + sd[d] * gauss(R)))); cand.push([score(th), th]); }
      cand.sort((a, b) => b[0] - a[0]); const el = cand.slice(0, elite).map((c) => c[1]);
      mu = mu.map((_, d) => el.reduce((s, th) => s + th[d], 0) / elite);
      sd = sd.map((_, d) => Math.max(d < 6 ? 0.05 : 5, Math.sqrt(el.reduce((s, th) => s + (th[d] - mu[d]) ** 2, 0) / elite)));
      history.push(cand[0][0]);
    }
    return { params: mu, history };
  }
  root.ForgeSim = { N, L, ZONES, EXIT, TARGET, REQ, DES, TMAX, FIXED, PMAX, TWIN, PLANT, HOLD, episode, evaluate, train, loss, M, AREA, CV };
})(typeof window !== "undefined" ? window : globalThis);
