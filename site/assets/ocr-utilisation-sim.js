(function () {
  "use strict";
  const root = document.getElementById("ocr-sim");
  if (!root) return;

  const PRESETS = {
    ceiling: { resPx: 1080, fovMm: 4800, charMm: 10, idleThresh: 1,  maskBreak: false },
    bench:   { resPx: 1080, fovMm: 350,  charMm: 10, idleThresh: 12, maskBreak: true  },
    fourk:   { resPx: 2160, fovMm: 900,  charMm: 12, idleThresh: 15, maskBreak: true  },
    spammy:  { resPx: 1080, fovMm: 400,  charMm: 10, idleThresh: 2,  maskBreak: false }
  };

  const state = { ...PRESETS.bench };

  const elKpis = document.getElementById("ocr-kpis");
  const elReadout = document.getElementById("ocr-readout");
  const elSvg = document.getElementById("ocr-svg");
  const elFov = document.getElementById("ocr-fov");
  const elChar = document.getElementById("ocr-char");
  const elIdle = document.getElementById("ocr-idle");
  const elFovVal = document.getElementById("ocr-fov-val");
  const elCharVal = document.getElementById("ocr-char-val");
  const elIdleVal = document.getElementById("ocr-idle-val");

  function sync() {
    elFov.value = String(state.fovMm);
    elChar.value = String(state.charMm);
    elIdle.value = String(state.idleThresh);
    elFovVal.textContent = (state.fovMm / 1000).toFixed(2) + " m";
    elCharVal.textContent = state.charMm + " mm";
    elIdleVal.textContent = state.idleThresh + " min";
    root.querySelectorAll("[data-ocr-res]").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.ocrRes) === state.resPx)));
    root.querySelector("[data-ocr-break]").setAttribute("aria-pressed", String(state.maskBreak));
  }

  function simulateAlerts(thresh, maskBreak) {
    // Same 480-min shift as ocr-utilisation-exercise.py
    const occ = new Array(480).fill(1);
    [40, 95, 150, 200, 300, 410].forEach(s => { occ[s] = 0; occ[s + 1] = 0; });
    for (let t = 240; t < 270; t++) occ[t] = 0;
    for (let t = 330; t < 348; t++) occ[t] = 0;
    let alerts = 0, streak = 0, cd = 0;
    for (let t = 0; t < 480; t++) {
      if (cd > 0) cd--;
      const inBreak = maskBreak && t >= 240 && t < 270;
      if (inBreak || occ[t] === 1) { streak = 0; }
      else {
        streak++;
        if (streak >= thresh && cd === 0) {
          alerts++;
          cd = thresh <= 1 ? 0 : 30;
        }
      }
    }
    return alerts;
  }

  function render() {
    sync();
    const ppc = (state.charMm / state.fovMm) * state.resPx;
    const alerts = simulateAlerts(state.idleThresh, state.maskBreak);

    let ocrTag = "ops-tag--success", ocrVerdict = "Crisp for PP-OCRv4";
    if (ppc < 15) { ocrTag = "ops-tag--critical"; ocrVerdict = "Unreadable blur"; }
    else if (ppc < 25) { ocrTag = "ops-tag--warning"; ocrVerdict = "Marginal · errors likely"; }

    let alertTag = "ops-tag--success", alertVerdict = "Actionable (1 real idle)";
    if (alerts === 0) { alertTag = "ops-tag--warning"; alertVerdict = "Missed the 18-min idle"; }
    else if (alerts > 2) { alertTag = "ops-tag--critical"; alertVerdict = "Alert fatigue (" + alerts + " alerts)"; }
    else if (alerts === 2) { alertTag = "ops-tag--warning"; alertVerdict = "Fired during lunch break"; }

    elKpis.innerHTML =
      '<div class="ops-kpi"><span class="ops-kpi__label">Pixels / char height</span><span class="ops-kpi__val">' + ppc.toFixed(1) + ' px</span><span class="ops-kpi__meta"><span class="ops-tag ' + ocrTag + '">' + ocrVerdict + '</span></span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Shift idle alerts</span><span class="ops-kpi__val">' + alerts + '</span><span class="ops-kpi__meta"><span class="ops-tag ' + alertTag + '">' + alertVerdict + '</span></span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Privacy mode</span><span class="ops-kpi__val">Zone-only</span><span class="ops-kpi__meta">93.3% active (0 worker IDs)</span></div>';

    const pct = Math.min(100, (ppc / 40) * 100);
    const barW = (pct / 100) * 420;
    const threshX = 120 + (25 / 40) * 420;

    elSvg.innerHTML =
      '<rect x="120" y="18" width="420" height="28" rx="4" fill="var(--surface-2)" stroke="var(--border)" />' +
      '<rect x="120" y="18" width="' + barW.toFixed(1) + '" height="28" rx="4" fill="' + (ppc >= 25 ? "var(--success)" : (ppc >= 15 ? "var(--warning)" : "var(--critical)")) + '" opacity="0.85" />' +
      '<line x1="' + threshX.toFixed(1) + '" y1="10" x2="' + threshX.toFixed(1) + '" y2="54" stroke="var(--text)" stroke-width="2" stroke-dasharray="4 3" />' +
      '<text x="10" y="36" fill="var(--text)" font-size="12" font-weight="600">px / char</text>' +
      '<text x="' + (threshX - 45).toFixed(1) + '" y="70" fill="var(--text-muted)" font-size="11">Reliable OCR floor: 25 px</text>';

    elReadout.textContent =
      "At " + state.resPx + "p vertical resolution covering a " + (state.fovMm / 1000).toFixed(2) +
      " m vertical field of view, a " + state.charMm + " mm stencil spans " + ppc.toFixed(1) +
      " pixels vertically (reliable OCR needs >= 25 px). On the 8-hour packing shift (6 two-minute walks, a 30-min lunch, and one real 18-min idle), your threshold of " +
      state.idleThresh + " min" + (state.maskBreak ? " with lunch break masked" : " with breaks unmasked") +
      " fires " + alerts + " alert(s).";
  }

  root.querySelectorAll("[data-ocr-preset]").forEach(b => b.addEventListener("click", () => { Object.assign(state, PRESETS[b.dataset.ocrPreset]); render(); }));
  root.querySelectorAll("[data-ocr-res]").forEach(b => b.addEventListener("click", () => { state.resPx = Number(b.dataset.ocrRes); render(); }));
  root.querySelector("[data-ocr-break]").addEventListener("click", () => { state.maskBreak = !state.maskBreak; render(); });
  elFov.addEventListener("input", () => { state.fovMm = Number(elFov.value); render(); });
  elChar.addEventListener("input", () => { state.charMm = Number(elChar.value); render(); });
  elIdle.addEventListener("input", () => { state.idleThresh = Number(elIdle.value); render(); });
  render();
})();
