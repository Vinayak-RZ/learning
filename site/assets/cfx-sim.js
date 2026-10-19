// Counterfactual card line from a 2x2 Jacobian, clipped to a safe envelope; plus a reliance matrix.
// Toy mesh-belt hardening furnace. All numbers are illustrative.
(function () {
  "use strict";
  // Inputs u = (gas flow q [m3/h], belt speed v [mm/min]); outputs y = (part temperature T [degC], hardness H [HRC]).
  const J = [[2.0, -0.10], [0.05, -0.02]];        // dT/dq, dT/dv ; dH/dq, dH/dv
  const U0 = { q: 40, v: 200 };
  const TARGET = { T: 850, H: 58 }, BAND = { T: [840, 860], H: [57, 61] };
  const det = J[0][0] * J[1][1] - J[0][1] * J[1][0];
  const INV = [[J[1][1] / det, -J[0][1] / det], [-J[1][0] / det, J[0][0] / det]];
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1);

  // env: { qMin, qMax, vMin, vMax } absolute limits on settings
  function solve(Tm, Hm, env) {
    const dy = [TARGET.T - Tm, TARGET.H - Hm];
    const raw = [INV[0][0] * dy[0] + INV[0][1] * dy[1], INV[1][0] * dy[0] + INV[1][1] * dy[1]];
    const qRaw = U0.q + raw[0], vRaw = U0.v + raw[1];
    const q = clamp(qRaw, env.qMin, env.qMax), v = clamp(vRaw, env.vMin, env.vMax);
    const du = [q - U0.q, v - U0.v];
    const pred = { T: Tm + J[0][0] * du[0] + J[0][1] * du[1], H: Hm + J[1][0] * du[0] + J[1][1] * du[1] };
    const clipped = { q: Math.abs(q - qRaw) > 1e-9, v: Math.abs(v - vRaw) > 1e-9 };
    const inBand = (x, b) => x >= b[0] - 1e-9 && x <= b[1] + 1e-9;
    const onTarget = Math.abs(dy[0]) < 1 && Math.abs(dy[1]) < 0.25;
    const TRUST = 0.30; // illustrative: flag steps above 30% of an input's current value
    const frac = Math.max(Math.abs(du[0]) / U0.q, Math.abs(du[1]) / U0.v);
    const bigStep = frac > TRUST ? frac : 0;
    const inSpec = inBand(pred.H, BAND.H) && inBand(pred.T, BAND.T);
    let line, kind;
    if (onTarget) { line = "No change. Temperature and hardness read on target, so the current settings are right."; kind = "success"; }
    else {
      const gap = `Your settings (${U0.q} m³/h, ${U0.v} mm/min) would be right if hardness read ${f1(TARGET.H)} HRC (${dy[1] >= 0 ? "+" : "−"}${f1(Math.abs(dy[1]))}) and temperature ${TARGET.T} °C. It reads ${f1(Hm)} HRC and ${f1(Tm)} °C`;
      const lim = [clipped.v ? `belt held at its ${Math.round(v)} mm/min limit` : "", clipped.q ? `gas held at its ${f1(q)} m³/h limit` : ""].filter(Boolean).join(", ");
      const act = `set belt ${Math.round(v)} mm/min and gas ${f1(q)} m³/h${lim ? ` (${lim})` : ""}`;
      if (inSpec) {
        line = `${gap}, so ${act}; the model expects ${f1(pred.H)} HRC and ${f1(pred.T)} °C.`; kind = clipped.q || clipped.v ? "warning" : "success";
        if (bigStep) { line += ` That is a ${Math.round(bigStep * 100)}% change, too far for the model's local slopes: take a smaller first step and re-measure.`; kind = "warning"; }
      }
      else { line = `${gap}. The furthest the safe envelope allows is to ${act}, which the model expects to give ${f1(pred.H)} HRC and ${f1(pred.T)} °C, still out of spec. Don't push harder: escalate to the process engineer.`; kind = "critical"; }
    }
    return { bigStep, dy, raw, rawU: { q: qRaw, v: vRaw }, u: { q, v }, du, pred, clipped, inSpec, onTarget, line, kind };
  }

  // Reliance on contradicting cards. In a two-option disagreement, "AI right" means the operator's first choice was wrong.
  const STYLES = {
    none: { right: 0.30, wrong: 0.20, label: "No explanation" },
    persuasive: { right: 0.51, wrong: 0.34, label: "Persuasive counterfactual" },
    checkable: { right: 0.50, wrong: 0.15, label: "Checkable counterfactual" },
  };
  function reliance(pRight, style, n) {
    const s = STYLES[style]; n = n || 100;
    const R = pRight * n, W = n - R;
    const m = { switchRight: R * s.right, holdRight: R * (1 - s.right), switchWrong: W * s.wrong, holdWrong: W * (1 - s.wrong) };
    return {
      ...m, n,
      acceptance: (m.switchRight + m.switchWrong) / n,
      rair: s.right, rsr: 1 - s.wrong,
      finalCorrect: (m.switchRight + m.holdWrong) / n,
      operatorAlone: W / n, alwaysFollow: R / n,
    };
  }

  window.CfxSim = { J, INV, det, U0, TARGET, BAND, solve, STYLES, reliance };
})();
