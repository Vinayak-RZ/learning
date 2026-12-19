(function () {
  "use strict";
  const root = document.getElementById("ct-sim");
  if (!root) return;

  const PRESETS = {
    naive:  { bytetrack: false, hysteresis: false, cooldown: false, stopFilter: false, wb: false },
    robust: { bytetrack: true,  hysteresis: true,  cooldown: true,  stopFilter: true,  wb: true  },
    no_bt:  { bytetrack: false, hysteresis: true,  cooldown: true,  stopFilter: true,  wb: true  },
    no_hys: { bytetrack: true,  hysteresis: false, cooldown: false, stopFilter: true,  wb: false }
  };

  const state = { ...PRESETS.robust };

  const elKpis = document.getElementById("ct-kpis");
  const elReadout = document.getElementById("ct-readout");
  const elSvg = document.getElementById("ct-svg");

  function sync() {
    root.querySelectorAll("[data-ct-opt]").forEach(b => {
      b.setAttribute("aria-pressed", String(Boolean(state[b.dataset.ctOpt])));
    });
  }

  function render() {
    sync();
    // Same 8-billet synthetic sequence from counting-tracking-exercise.py
    // 2 smoke dips (billets 3 & 6), 2 bounce-backs (billets 2 & 5), 1 spark burst near x=50
    let counted = 8;
    const issues = [];
    if (!state.bytetrack) {
      counted -= 2; // billets 3 & 6 drop when conf dips to 0.26-0.28
      issues.push("2 billets lost in smoke dips");
    }
    if (!state.hysteresis) {
      counted += 2; // billets 2 & 5 double-counted bouncing across x=50
      counted += 1; // spark burst near x=50 counted
      issues.push("2 bounce double-counts + 1 spark false count");
    } else if (!state.cooldown) {
      // hysteresis stops sparks & bounce, but without physical cooldown a split track could still fire
      issues.push("no physical cooldown guard");
    }

    const cycleMean = state.stopFilter ? "4.54 s" : "8.29 s";
    const cycleMeta = state.stopFilter ? "1 stoppage (42 s) separated" : "polluted by 42 s stoppage";
    const colorDe = state.wb ? "0.2" : "14.1";
    const colorMeta = state.wb ? "Locked on Crimson Red" : "Drifts near Flame Orange (18.2)";

    const err = counted - 8;
    const tag = err === 0 ? "ops-tag--success" : "ops-tag--critical";
    const errText = err === 0 ? "Exact (8 / 8)" : (err > 0 ? "+" + err + " over-count" : err + " missed");

    elKpis.innerHTML =
      '<div class="ops-kpi"><span class="ops-kpi__label">Billet count</span><span class="ops-kpi__val">' + counted + ' / 8</span><span class="ops-kpi__meta"><span class="ops-tag ' + tag + '">' + errText + '</span></span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Normal cycle mean</span><span class="ops-kpi__val">' + cycleMean + '</span><span class="ops-kpi__meta">' + cycleMeta + '</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Colour Delta-E</span><span class="ops-kpi__val">' + colorDe + '</span><span class="ops-kpi__meta">' + colorMeta + '</span></div>';

    // Draw Zone A / deadband / Zone B schematic
    elSvg.innerHTML =
      '<rect x="20" y="18" width="160" height="58" rx="4" fill="var(--accent)" opacity="0.16" stroke="var(--accent)" />' +
      '<text x="32" y="42" fill="var(--text)" font-size="12" font-weight="600">Zone A · Die exit</text>' +
      '<text x="32" y="58" fill="var(--text-muted)" font-size="11">x &le; 35 · arm track</text>' +
      '<rect x="195" y="18" width="170" height="58" rx="4" fill="var(--surface-2)" stroke="var(--border)" stroke-dasharray="4 3" />' +
      '<text x="208" y="42" fill="var(--text)" font-size="12" font-weight="600">' + (state.hysteresis ? "Deadband (smoke/bounce)" : "1-px tripwire (x = 50)") + '</text>' +
      '<text x="208" y="58" fill="var(--text-muted)" font-size="11">' + (state.bytetrack ? "ByteTrack keeps low-conf box" : "Low-conf box dropped") + '</text>' +
      '<rect x="380" y="18" width="160" height="58" rx="4" fill="var(--success)" opacity="0.16" stroke="var(--success)" />' +
      '<text x="392" y="42" fill="var(--text)" font-size="12" font-weight="600">Zone B · Chute exit</text>' +
      '<text x="392" y="58" fill="var(--text-muted)" font-size="11">' + (state.cooldown ? "Commit count + 1.5 s lock" : "Commit count (no lock)") + '</text>' +
      '<line x1="180" y1="47" x2="380" y2="47" stroke="var(--text-muted)" stroke-width="1.5" marker-end="url(#ct-arr)" />';

    elReadout.textContent =
      (issues.length ? "Active failure modes: " + issues.join("; ") + ". " : "All guards active: ByteTrack retains tracks through smoke, Zone A->B hysteresis ignores sparks and bounce, and physical cooldown enforces hammer physics. ") +
      (state.stopFilter ? "Stoppages (> 3x median = 13.65 s) are logged separately so the normal cycle mean stays at 4.54 s and EWMA tracks true drift (4.78 s). " : "Without stoppage filtering, one 42 s die-lubrication pause pulls the mean cycle time from 4.54 s to 8.29 s. ") +
      (state.wb ? "Clipping specular glare and white-balancing on a matte grey card cuts CIELAB Delta-E from 14.1 down to 0.2." : "Under warm sodium lamps without white balance, Crimson Red drifts to Delta-E 14.1, close to Flame Orange (18.2).");
  }

  root.querySelectorAll("[data-ct-preset]").forEach(b => b.addEventListener("click", () => { Object.assign(state, PRESETS[b.dataset.ctPreset]); render(); }));
  root.querySelectorAll("[data-ct-opt]").forEach(b => b.addEventListener("click", () => { const k = b.dataset.ctOpt; state[k] = !state[k]; render(); }));
  render();
})();
