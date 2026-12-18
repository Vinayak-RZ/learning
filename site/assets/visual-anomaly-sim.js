(function () {
  "use strict";
  const root = document.getElementById("qa-sim");
  if (!root) return;

  const PRESETS = {
    cctv_glare: { lighting: "overhead", rule: "1of1", defectRate: 2.0, fpr: 8.0, model: "local" },
    arch_effad: { lighting: "diffused", rule: "2of3", defectRate: 2.0, fpr: 4.0, model: "dual"  },
    strict_22:  { lighting: "diffused", rule: "2of2", defectRate: 2.0, fpr: 4.0, model: "dual"  },
    rare_def:   { lighting: "diffused", rule: "1of1", defectRate: 0.5, fpr: 4.0, model: "dual"  }
  };

  const state = { ...PRESETS.arch_effad };

  const elKpis = document.getElementById("qa-kpis");
  const elReadout = document.getElementById("qa-readout");
  const elSvg = document.getElementById("qa-svg");
  const elFpr = document.getElementById("qa-fpr");
  const elDef = document.getElementById("qa-def");
  const elFprVal = document.getElementById("qa-fpr-val");
  const elDefVal = document.getElementById("qa-def-val");

  function sync() {
    elFpr.value = String(state.fpr);
    elDef.value = String(state.defectRate);
    elFprVal.textContent = state.fpr.toFixed(1) + "% single-frame FPR";
    elDefVal.textContent = state.defectRate.toFixed(1) + "% true defect rate";
    root.querySelectorAll("[data-qa-light]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.qaLight === state.lighting)));
    root.querySelectorAll("[data-qa-rule]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.qaRule === state.rule)));
    root.querySelectorAll("[data-qa-model]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.qaModel === state.model)));
  }

  function render() {
    sync();
    // Overhead glare adds correlated false positives on glossy tubes (~+4% floor that multi-frame doesn't fully kill)
    const baseFpr = state.fpr / 100;
    const baseTpr = state.lighting === "diffused" ? 0.96 : 0.80;
    const corrGlare = state.lighting === "overhead" ? 0.035 : 0.0;

    let effFpr, effTpr;
    if (state.rule === "1of1") {
      effFpr = Math.min(1, baseFpr + corrGlare);
      effTpr = baseTpr;
    } else if (state.rule === "2of3") {
      effFpr = Math.min(1, 3 * baseFpr * baseFpr * (1 - baseFpr) + Math.pow(baseFpr, 3) + corrGlare);
      effTpr = 3 * baseTpr * baseTpr * (1 - baseTpr) + Math.pow(baseTpr, 3);
    } else {
      effFpr = Math.min(1, baseFpr * baseFpr + corrGlare);
      effTpr = baseTpr * baseTpr;
    }

    const totalParts = 1000;
    const badN = totalParts * (state.defectRate / 100);
    const goodN = totalParts - badN;
    const tp = badN * effTpr;
    const fp = goodN * effFpr;
    const prec = (tp + fp) > 0 ? (tp / (tp + fp)) * 100 : 0;
    const logicalNote = state.model === "dual" ? "Catches structural + logical" : "Misses logical (missing bracket)";

    let tag = "ops-tag--success", verdict = "Usable QA signal";
    if (prec < 45) { tag = "ops-tag--critical"; verdict = "Alert fatigue · operators mute"; }
    else if (prec < 75) { tag = "ops-tag--warning"; verdict = "Borderline · tune lighting/rule"; }

    elKpis.innerHTML =
      '<div class="ops-kpi"><span class="ops-kpi__label">QA precision</span><span class="ops-kpi__val">' + prec.toFixed(1) + '%</span><span class="ops-kpi__meta"><span class="ops-tag ' + tag + '">' + verdict + '</span></span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">False alarms / 1k</span><span class="ops-kpi__val">' + fp.toFixed(1) + '</span><span class="ops-kpi__meta">out of ' + goodN.toFixed(0) + ' good parts</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Defects caught</span><span class="ops-kpi__val">' + tp.toFixed(1) + ' / ' + badN.toFixed(0) + '</span><span class="ops-kpi__meta">' + logicalNote + '</span></div>';

    const maxAlerts = Math.max(tp + fp, 50);
    const tpW = (tp / maxAlerts) * 420;
    const fpW = (fp / maxAlerts) * 420;

    elSvg.innerHTML =
      '<rect x="120" y="18" width="420" height="28" rx="4" fill="var(--surface-2)" stroke="var(--border)" />' +
      '<rect x="120" y="18" width="' + tpW.toFixed(1) + '" height="28" rx="4" fill="var(--success)" opacity="0.85" />' +
      '<rect x="' + (120 + tpW).toFixed(1) + '" y="18" width="' + fpW.toFixed(1) + '" height="28" rx="2" fill="var(--critical)" opacity="0.85" />' +
      '<text x="10" y="36" fill="var(--text)" font-size="12" font-weight="600">Alerts / 1k</text>' +
      '<text x="120" y="68" fill="var(--text-muted)" font-size="11">Green = true defects (' + tp.toFixed(1) + ') · Red = false alarms (' + fp.toFixed(1) + ')</text>';

    elReadout.textContent =
      (state.lighting === "overhead"
        ? "Overhead CCTV suffers correlated specular glare on glossy curved parts (~3.5% floor), so multi-frame voting alone cannot fix precision. "
        : "Diffused dome/bar LED lighting removes specular hotspots so errors stay mostly independent across frames. ") +
      "With the " + state.rule + " rule on 1,000 parts (" + badN.toFixed(0) + " defective), QA sees " +
      tp.toFixed(1) + " real catches and " + fp.toFixed(1) + " false alarms (" + prec.toFixed(1) + "% precision). " +
      (state.model === "dual"
        ? "EfficientAD's dual student-teacher + autoencoder branch catches both local paint pinholes and global missing brackets."
        : "A local-patch-only detector catches paint pinholes but misses global logical errors such as a missing brake bracket.");
  }

  root.querySelectorAll("[data-qa-preset]").forEach(b => b.addEventListener("click", () => { Object.assign(state, PRESETS[b.dataset.qaPreset]); render(); }));
  root.querySelectorAll("[data-qa-light]").forEach(b => b.addEventListener("click", () => { state.lighting = b.dataset.qaLight; render(); }));
  root.querySelectorAll("[data-qa-rule]").forEach(b => b.addEventListener("click", () => { state.rule = b.dataset.qaRule; render(); }));
  root.querySelectorAll("[data-qa-model]").forEach(b => b.addEventListener("click", () => { state.model = b.dataset.qaModel; render(); }));
  elFpr.addEventListener("input", () => { state.fpr = Number(elFpr.value); render(); });
  elDef.addEventListener("input", () => { state.defectRate = Number(elDef.value); render(); });
  render();
})();
