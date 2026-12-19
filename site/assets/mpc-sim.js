// Toy furnace zone: PI controller vs linear MPC (projected-gradient QP). Illustrative numbers.
(function () {
  "use strict";
  // True plant: first-order plus dead time, 1-minute steps.
  // T[k+1] = a*T[k] + (1-a)*(Tamb + K*u[k-theta]) + w[k]
  const BASE = { K: 12, tau: 20, theta: 3, Tamb: 20, T0: 820, r0: 820, r1: 850, stepAt: 5, loadAt: 140, loadDrop: 25, steps: 240 };

  function plantStep(T, uDelayed, p) {
    const a = Math.exp(-1 / p.tau);
    return a * T + (1 - a) * (p.Tamb + p.K * uDelayed);
  }

  // PI with clamping anti-windup, SIMC tuning for the nominal model (K=12, tau=20, theta=3, tauC=2)
  function makePI(m) {
    const tauC = 2, Kc = m.tau / (m.K * (tauC + m.theta)), Ti = Math.min(m.tau, 4 * (tauC + m.theta));
    let I = null;
    return {
      Kc, Ti,
      step(T, r, uPrev) {
        const e = r - T;
        if (I === null) I = uPrev - Kc * e;              // bumpless start
        let u = Kc * e + I;
        const uc = Math.min(100, Math.max(0, u));
        if (u === uc) I += (Kc / Ti) * e;                  // integrate only when not saturated
        return uc;
      },
    };
  }

  // MPC: decision u_0..u_{M-1} (held after M), prediction horizon N, model may differ from plant.
  function makeMPC(m, N, M, lam, Tmax, rho) {
    const a = Math.exp(-1 / m.tau), b = (1 - a) * m.K, th = Math.max(0, Math.round(m.theta));
    // unit responses: effect of u_j on T at step i (1..N), u_j applied from time j onward (held for j=M-1)
    const G = [];
    for (let i = 1; i <= N; i++) {
      const row = new Array(M).fill(0);
      for (let j = 0; j < M; j++) {
        // contribution of input applied at time t (j<=t, t <= i-1-th) ... effect of u at time t reaches T at t+th+1
        let s = 0;
        for (let t = 0; t <= i - 1 - th; t++) {
          const owner = Math.min(t, M - 1);
          if (owner === j) s += Math.pow(a, i - 1 - th - t) * b;
        }
        row[j] = s;
      }
      G.push(row);
    }
    // Lipschitz constant by power iteration on G^T G (+ move term)
    let v = new Array(M).fill(1), L = 1;
    for (let it = 0; it < 40; it++) {
      const Gv = G.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
      const w = new Array(M).fill(0); for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) w[j] += G[i][j] * Gv[i];
      L = Math.hypot(...w); if (!(L > 1e-12)) { L = 0; break; } v = w.map((x) => x / L);
    }
    const Lip = Math.max(1e-6, 2 * (L * (1 + rho) + lam * 4));
    let dHat = 0, Tpred = null, uWarm = null;
    return {
      G,
      step(Tmeas, r, uHist) { // uHist: past inputs, last element = u[k-1]
        // free response: model from current measured T with past inputs, plus output bias estimate
        if (Tpred !== null) dHat += 0.1 * Math.max(-3, Math.min(3, Tmeas - Tpred)); // slow, clipped one-step model error, carried as a constant disturbance (offset-free); sudden jumps are already in the measured T
        const free = []; let T = Tmeas;
        for (let i = 1; i <= N; i++) {
          const idx = uHist.length - th + (i - 1);        // input reaching T at step i comes from time k+i-1-th
          const uPast = idx < uHist.length ? uHist[Math.max(0, idx)] : 0;
          T = a * T + (1 - a) * m.Tamb + (idx < uHist.length ? b * uPast : 0) + dHat;
          free.push(T);
        }
        const uPrev = uHist[uHist.length - 1];
        let u = uWarm ? uWarm.slice(1).concat([uWarm[M - 1]]) : new Array(M).fill(uPrev);
        let y = u.slice(), tk = 1;
        const grad = (x) => {
          const g = new Array(M).fill(0);
          for (let i = 0; i < N; i++) {
            let Ti = free[i]; for (let j = 0; j < M; j++) Ti += G[i][j] * x[j];
            const e = 2 * (Ti - r) + 2 * rho * Math.max(0, Ti - Tmax);
            for (let j = 0; j < M; j++) g[j] += G[i][j] * e;
          }
          for (let j = 0; j < M; j++) { const prev = j === 0 ? uPrev : x[j - 1]; const d = x[j] - prev; g[j] += 2 * lam * d; if (j > 0) g[j - 1] -= 2 * lam * d; }
          return g;
        };
        for (let it = 0; it < 250; it++) {               // FISTA with box projection [0, 100]
          const g = grad(y);
          const un = y.map((x, j) => Math.min(100, Math.max(0, x - g[j] / Lip)));
          const tn = (1 + Math.sqrt(1 + 4 * tk * tk)) / 2;
          y = un.map((x, j) => x + ((tk - 1) / tn) * (x - u[j]));
          u = un; tk = tn;
        }
        uWarm = u;
        // one-step model prediction for next bias update (model output without bias, matching free-response convention)
        const idx0 = uHist.length - th; const uIn = th === 0 ? u[0] : uHist[Math.max(0, idx0)];
        Tpred = a * Tmeas + (1 - a) * m.Tamb + b * uIn + dHat;
        return { u: u[0], plan: u, pred: free.map((f, i) => f + G[i].reduce((s, x, j) => s + x * u[j], 0)) };
      },
    };
  }

  // opts: { N, lam, Tmax, gainErr (fraction), thetaTrue, M, rho }
  function run(opts) {
    const p = { ...BASE, theta: opts.thetaTrue };
    const model = { ...BASE, K: BASE.K * (1 + opts.gainErr), theta: BASE.theta };
    if (opts.modelKnowsTheta) model.theta = opts.thetaTrue;
    const uSS = (BASE.T0 - BASE.Tamb) / BASE.K;
    const out = {};
    for (const kind of ["pi", "mpc"]) {
      const ctl = kind === "pi" ? makePI({ ...BASE }) : makeMPC(model, opts.N, opts.M || 6, opts.lam, opts.Tmax, opts.rho == null ? 30 : opts.rho);
      const T = [BASE.T0], U = [], R = [];
      let plan = null;
      const uHist = new Array(12).fill(uSS);
      for (let k = 0; k < p.steps; k++) {
        const r = k >= p.stepAt ? p.r1 : p.r0; R.push(r);
        let u;
        if (kind === "pi") u = ctl.step(T[k], r, uHist[uHist.length - 1]);
        else { const s = ctl.step(T[k], r, uHist); u = s.u; if (k === p.stepAt) plan = { at: k, pred: s.pred, u: s.plan }; }
        uHist.push(u); U.push(u);
        let Tn = plantStep(T[k], uHist[uHist.length - 1 - p.theta], p);
        if (k === p.loadAt) Tn -= p.loadDrop;                // cold load charged: sudden drop
        T.push(Tn);
      }
      T.pop();
      // metrics
      let peak = -Infinity, over = 0, moves = 0, settle = null;
      for (let k = 0; k < p.steps; k++) {
        if (k >= p.stepAt) peak = Math.max(peak, T[k]);
        if (T[k] > opts.Tmax + 1e-9) over++;
        if (k > 0) moves += Math.abs(U[k] - U[k - 1]);
      }
      settle = 0; for (let k = p.loadAt - 1; k >= p.stepAt; k--) if (Math.abs(T[k] - p.r1) > 2) { settle = k + 1 - p.stepAt; break; }
      if (settle >= p.loadAt - p.stepAt - 1) settle = null;          // never settled before the load arrived
      let rec = 0; for (let k = p.steps - 1; k > p.loadAt; k--) if (Math.abs(T[k] - p.r1) > 2) { rec = k + 1 - p.loadAt; break; }
      if (rec >= p.steps - p.loadAt - 1) rec = null;
      let peakStep = -Infinity, peakLoad = -Infinity;
      for (let k = p.stepAt; k < p.steps; k++) { if (k < p.loadAt) peakStep = Math.max(peakStep, T[k]); else if (k > p.loadAt) peakLoad = Math.max(peakLoad, T[k]); }
      out[kind] = { T, U, R, peak, peakStep, peakLoad, overshoot: peak - p.r1, minutesOver: over, moves, settle, recover: rec, plan };
    }
    return out;
  }

  // Open-loop heater schedule on the same zone (step-test style), used to rank models.
  function heaterOpenLoop(k, uSS) {
    if (k < 10) return uSS;
    if (k < 70) return 80;
    if (k < 120) return uSS;
    if (k < 180) return 50;
    return 90;
  }

  function recordOpenLoop() {
    const p = BASE;
    const uSS = (p.T0 - p.Tamb) / p.K;
    const T = [p.T0], U = [];
    const uHist = new Array(12).fill(uSS);
    for (let k = 0; k < p.steps; k++) {
      const u = heaterOpenLoop(k, uSS);
      uHist.push(u);
      U.push(u);
      T.push(plantStep(T[k], uHist[uHist.length - 1 - p.theta], p));
    }
    T.pop();
    return { T, U, uSS, steps: p.steps, theta: p.theta };
  }

  function uAt(rec, k) {
    return k < 0 ? rec.uSS : rec.U[k];
  }

  function fopdtPredict(Tnow, uDelayed, K, tau) {
    const a = Math.exp(-1 / tau);
    return a * Tnow + (1 - a) * (BASE.Tamb + K * uDelayed);
  }

  // Candidate models. Each has one(k) from the measurement, and a free-run that
  // starts at k0 then feeds its own predictions for H steps.
  function modelDefs() {
    const fopdt = (name, K, tau, theta) => ({
      id: name,
      one(rec, k) {
        return fopdtPredict(rec.T[k], uAt(rec, k - theta), K, tau);
      },
      freeFrom(rec, k0, H) {
        const pred = [rec.T[k0]];
        let y = rec.T[k0];
        for (let i = 0; i < H; i++) {
          y = fopdtPredict(y, uAt(rec, k0 + i - theta), K, tau);
          pred.push(y);
        }
        return pred;
      },
    });
    return [
      {
        id: "slope",
        label: "Keep last slope",
        one(rec, k) {
          const d = k === 0 ? 0 : rec.T[k] - rec.T[k - 1];
          return rec.T[k] + d;
        },
        freeFrom(rec, k0, H) {
          const d = k0 === 0 ? 0 : rec.T[k0] - rec.T[k0 - 1];
          const pred = [rec.T[k0]];
          let y = rec.T[k0];
          for (let i = 0; i < H; i++) {
            y = y + d;
            pred.push(y);
          }
          return pred;
        },
      },
      fopdt("dead5", 12, 20, 5),
      fopdt("tau40", 12, 40, 3),
      {
        id: "hold",
        label: "Hold last temperature",
        one(rec, k) {
          return rec.T[k];
        },
        freeFrom(rec, k0, H) {
          const pred = [rec.T[k0]];
          for (let i = 0; i < H; i++) pred.push(rec.T[k0]);
          return pred;
        },
      },
      fopdt("matched", 12, 20, 3),
    ];
  }

  const MODEL_LABELS = {
    slope: "Keep last slope",
    dead5: "Dead time 5 min",
    tau40: "Time constant 40 min",
    hold: "Hold last temperature",
    matched: "Matched zone model",
  };

  function meanAbs(arr) {
    let s = 0;
    for (let i = 0; i < arr.length; i++) s += arr[i];
    return arr.length ? s / arr.length : 0;
  }

  function rankModels(H) {
    const h = H == null ? 30 : H;
    const rec = recordOpenLoop();
    const models = modelDefs();
    const rows = models.map((m) => {
      const e1 = [];
      for (let k = 0; k < rec.steps - 1; k++) e1.push(Math.abs(m.one(rec, k) - rec.T[k + 1]));
      const eH = [];
      for (let k0 = 0; k0 < rec.steps - 1; k0++) {
        const Hloc = Math.min(h, rec.steps - 1 - k0);
        const pred = m.freeFrom(rec, k0, Hloc);
        for (let i = 1; i <= Hloc; i++) eH.push(Math.abs(pred[i] - rec.T[k0 + i]));
      }
      return {
        id: m.id,
        label: MODEL_LABELS[m.id] || m.id,
        oneStep: meanAbs(e1),
        freeRun: meanAbs(eH),
        model: m,
      };
    });
    const order = (key) => {
      const sorted = rows.map((r, i) => i).sort((a, b) => rows[a][key] - rows[b][key] || a - b);
      const rank = new Array(rows.length);
      sorted.forEach((i, p) => (rank[i] = p + 1));
      return rank;
    };
    const r1 = order("oneStep"), rH = order("freeRun");
    rows.forEach((r, i) => {
      r.rankOne = r1[i];
      r.rankFree = rH[i];
    });
    return { rec, rows, H: h };
  }

  window.MpcSim = { BASE, run, recordOpenLoop, rankModels, modelDefs, MODEL_LABELS, heaterOpenLoop };
})();
