(function () {
  "use strict";
  const root = document.getElementById("drishti-sim");
  if (!root) return;

  const PRESETS = {
    services:   { arch: "cloud_gpu", camsPerEng: 10,  shifts: 2, eventVlm: false },
    edge_early: { arch: "edge",      camsPerEng: 25,  shifts: 2, eventVlm: true  },
    edge_scale: { arch: "edge",      camsPerEng: 120, shifts: 2, eventVlm: true  },
    cont_vlm:   { arch: "cont_vlm",  camsPerEng: 60,  shifts: 2, eventVlm: false }
  };

  const state = { ...PRESETS.edge_scale };

  const elKpis = document.getElementById("drishti-kpis");
  const elReadout = document.getElementById("drishti-readout");
  const elSvg = document.getElementById("drishti-svg");
  const elCpe = document.getElementById("drishti-cpe");
  const elCpeVal = document.getElementById("drishti-cpe-val");

  function sync() {
    elCpe.value = String(state.camsPerEng);
    elCpeVal.textContent = state.camsPerEng + " live cams / engineer";
    root.querySelectorAll("[data-dr-arch]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.drArch === state.arch)));
    root.querySelectorAll("[data-dr-shifts]").forEach(b => b.setAttribute("aria-pressed", String(Number(b.dataset.drShifts) === state.shifts)));
    root.querySelector("[data-dr-vlm]").setAttribute("aria-pressed", String(state.eventVlm));
  }

  function render() {
    sync();
    const hrs = state.shifts * 8;
    // Edge box (₹72k / 36 mo / 12 cams = ₹166.7 HW + power scaling with hours)
    const edgeHw = 166.7;
    const edgePow = (0.120 * hrs * 30 * 8.0) / 12.0;
    let computeCost = 0;
    let uplinkMbps = 0.05; // event JSON + occasional thumbnails
    let archLabel = "";

    if (state.arch === "edge") {
      computeCost = edgeHw + edgePow + (state.eventVlm ? 113.5 : 0);
      archLabel = state.eventVlm ? "Edge PC + event VLM" : "Edge PC only";
    } else if (state.arch === "cloud_gpu") {
      computeCost = ((49.0 * hrs * 30) / 12.0) + 500.0;
      uplinkMbps = 24.0;
      archLabel = "Cloud GPU streaming";
    } else {
      computeCost = ((hrs * 3600 * 30 * 70) / 1e6) * 0.25 * 86.0;
      uplinkMbps = 6.0;
      archLabel = "Continuous 1 FPS VLM";
    }

    const engCost = 150000.0 / state.camsPerEng;
    const totalCost = computeCost + engCost;
    const engShare = (engCost / totalCost) * 100;

    let tag = "ops-tag--success", verdict = "Lean unit economics";
    if (totalCost > 5000) { tag = "ops-tag--critical"; verdict = "Services-heavy · low margin"; }
    else if (totalCost > 2500) { tag = "ops-tag--warning"; verdict = "Moderate · scale cams/eng"; }

    elKpis.innerHTML =
      '<div class="ops-kpi"><span class="ops-kpi__label">Total / cam / mo</span><span class="ops-kpi__val">₹' + totalCost.toFixed(0) + '</span><span class="ops-kpi__meta"><span class="ops-tag ' + tag + '">' + verdict + '</span></span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Compute + net</span><span class="ops-kpi__val">₹' + computeCost.toFixed(0) + '</span><span class="ops-kpi__meta">' + archLabel + '</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Engineering / cam</span><span class="ops-kpi__val">₹' + engCost.toFixed(0) + '</span><span class="ops-kpi__meta">' + engShare.toFixed(1) + '% of total cost</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">12-cam uplink</span><span class="ops-kpi__val">' + uplinkMbps.toFixed(1) + ' Mbps</span><span class="ops-kpi__meta">' + (uplinkMbps > 5 ? "Needs dedicated leased line" : "Fits basic plant broadband") + '</span></div>';

    const maxBar = Math.max(totalCost, 4000);
    const compW = (computeCost / maxBar) * 420;
    const engW = (engCost / maxBar) * 420;

    elSvg.innerHTML =
      '<rect x="120" y="18" width="420" height="28" rx="4" fill="var(--surface-2)" stroke="var(--border)" />' +
      '<rect x="120" y="18" width="' + compW.toFixed(1) + '" height="28" rx="4" fill="var(--accent)" opacity="0.85" />' +
      '<rect x="' + (120 + compW).toFixed(1) + '" y="18" width="' + engW.toFixed(1) + '" height="28" rx="2" fill="var(--warning)" opacity="0.85" />' +
      '<text x="10" y="36" fill="var(--text)" font-size="12" font-weight="600">₹ / cam / mo</text>' +
      '<text x="120" y="68" fill="var(--text-muted)" font-size="11">Blue = compute &amp; network (₹' + computeCost.toFixed(0) + ') · Amber = engineering &amp; labelling (₹' + engCost.toFixed(0) + ')</text>';

    elReadout.textContent =
      "Illustrative engineering cost model (not published Drishti financials). At " + state.shifts +
      " shift(s)/day (" + hrs + " hr) and " + state.camsPerEng + " live cameras per engineer, compute + network is ₹" +
      computeCost.toFixed(0) + "/cam/mo while engineering is ₹" + engCost.toFixed(0) + "/cam/mo (" +
      engShare.toFixed(1) + "% of the total ₹" + totalCost.toFixed(0) + "/cam/mo). Moving video compute to the edge cuts cloud bills and uplink bandwidth by >10x, but scaling reusable config-driven pipelines so one engineer supports 60–120 cameras is what makes the business work.";
  }

  root.querySelectorAll("[data-dr-preset]").forEach(b => b.addEventListener("click", () => { Object.assign(state, PRESETS[b.dataset.drPreset]); render(); }));
  root.querySelectorAll("[data-dr-arch]").forEach(b => b.addEventListener("click", () => { state.arch = b.dataset.drArch; render(); }));
  root.querySelectorAll("[data-dr-shifts]").forEach(b => b.addEventListener("click", () => { state.shifts = Number(b.dataset.drShifts); render(); }));
  root.querySelector("[data-dr-vlm]").addEventListener("click", () => { state.eventVlm = !state.eventVlm; render(); });
  elCpe.addEventListener("input", () => { state.camsPerEng = Number(elCpe.value); render(); });
  render();
})();
