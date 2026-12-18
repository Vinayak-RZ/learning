(function () {
  "use strict";
  const root = document.getElementById("edge-sim");
  if (!root) return;

  const BACKENDS = {
    fp32: { name: "Intel i7 · ONNX FP32", cap: 35, precision: "FP32 (32-bit float)", note: "Unquantised FP32 on CPU runs out of headroom well before 12 cameras." },
    ov:   { name: "Intel i7 + iGPU · OpenVINO INT8", cap: 100, precision: "INT8 PTQ (NNCF)", note: "OpenVINO INT8 uses AVX-512/VNNI and iGPU DP4a instructions for ~2-3x throughput over FP32." },
    trt:  { name: "Entry NVIDIA GPU · TensorRT FP16", cap: 420, precision: "FP16 batched", note: "Batched TensorRT FP16 on an entry GPU leaves massive room for bursts and Stage-2 tasks." }
  };

  const PRESETS = {
    ungated: { backend: "fp32", adaptive: false, motion: false, roi: false, duty: 50 },
    ov_opt:  { backend: "ov",   adaptive: true,  motion: true,  roi: true,  duty: 50 },
    trt_opt: { backend: "trt",  adaptive: true,  motion: true,  roi: true,  duty: 50 },
    peak:    { backend: "ov",   adaptive: true,  motion: false, roi: true,  duty: 100 }
  };

  const state = { ...PRESETS.ov_opt };

  const elKpis = document.getElementById("edge-kpis");
  const elReadout = document.getElementById("edge-readout");
  const elSvg = document.getElementById("edge-svg");
  const elDuty = document.getElementById("edge-duty");
  const elDutyVal = document.getElementById("edge-duty-val");

  function sync() {
    elDuty.value = String(state.duty);
    elDutyVal.textContent = state.duty + "% active motion";
    root.querySelectorAll("[data-edge-be]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.edgeBe === state.backend)));
    root.querySelector("[data-edge-opt='adaptive']").setAttribute("aria-pressed", String(state.adaptive));
    root.querySelector("[data-edge-opt='motion']").setAttribute("aria-pressed", String(state.motion));
    root.querySelector("[data-edge-opt='roi']").setAttribute("aria-pressed", String(state.roi));
  }

  function render() {
    sync();
    const be = BACKENDS[state.backend];
    const hFps = state.adaptive ? 12 : 15;
    const cFps = state.adaptive ? 8 : 15;
    const wFps = state.adaptive ? 2 : 15;
    const hDuty = state.motion ? state.duty / 100 : 1.0;
    const cDuty = state.motion ? Math.min(1.0, (state.duty + 25) / 100) : 1.0;
    const wDuty = state.motion ? Math.min(1.0, (state.duty + 30) / 100) : 1.0;

    const hammerInf = 7 * hFps * hDuty;
    const convInf = 2 * cFps * cDuty;
    const whInf = 3 * wFps * wDuty;
    const totalInf = hammerInf + convInf + whInf;
    const roiFactor = state.roi ? 0.90 : 1.0; // ROI crop trims resize/preproc cost & false detections
    const effectiveCap = be.cap / roiFactor;
    const util = (totalInf / effectiveCap) * 100;

    let tag = "ops-tag--success", status = "Comfortable headroom";
    if (util > 100) { tag = "ops-tag--critical"; status = "Overloaded · latency spikes"; }
    else if (util > 75) { tag = "ops-tag--warning"; status = "Tight · peak risk"; }

    elKpis.innerHTML =
      '<div class="ops-kpi"><span class="ops-kpi__label">Steady-state load</span><span class="ops-kpi__val">' + totalInf.toFixed(1) + ' inf/s</span><span class="ops-kpi__meta">vs 180.0 inf/s naive</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Compute load</span><span class="ops-kpi__val">' + util.toFixed(1) + '%</span><span class="ops-kpi__meta">' + be.precision + '</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Savings vs naive</span><span class="ops-kpi__val">' + ((1 - totalInf / 180) * 100).toFixed(1) + '%</span><span class="ops-kpi__meta">fewer detector calls</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Headroom</span><span class="ops-kpi__val"><span class="ops-tag ' + tag + '">' + status + '</span></span><span class="ops-kpi__meta">Cap ~' + effectiveCap.toFixed(0) + ' inf/s</span></div>';

    const maxScale = Math.max(effectiveCap, totalInf, 180);
    const hW = (hammerInf / maxScale) * 430;
    const cW = (convInf / maxScale) * 430;
    const wW = (whInf / maxScale) * 430;
    const capX = 115 + (effectiveCap / maxScale) * 430;

    elSvg.innerHTML =
      '<rect x="115" y="18" width="430" height="28" rx="4" fill="var(--surface-2)" stroke="var(--border)" />' +
      '<rect x="115" y="18" width="' + hW.toFixed(1) + '" height="28" rx="4" fill="var(--accent)" opacity="0.85" />' +
      '<rect x="' + (115 + hW).toFixed(1) + '" y="18" width="' + cW.toFixed(1) + '" height="28" rx="2" fill="var(--warning)" opacity="0.85" />' +
      '<rect x="' + (115 + hW + cW).toFixed(1) + '" y="18" width="' + wW.toFixed(1) + '" height="28" rx="2" fill="var(--success)" opacity="0.85" />' +
      '<line x1="' + capX.toFixed(1) + '" y1="10" x2="' + capX.toFixed(1) + '" y2="54" stroke="var(--critical)" stroke-width="2" stroke-dasharray="4 3" />' +
      '<text x="10" y="36" fill="var(--text)" font-size="12" font-weight="600">Load (inf/s)</text>' +
      '<text x="' + Math.min(430, Math.max(120, capX - 45)).toFixed(1) + '" y="70" fill="var(--critical)" font-size="11">Box cap: ' + effectiveCap.toFixed(0) + ' inf/s</text>' +
      '<text x="115" y="96" fill="var(--text-muted)" font-size="11">Hammers: ' + hammerInf.toFixed(1) + ' · Conveyors: ' + convInf.toFixed(1) + ' · Warehouse: ' + whInf.toFixed(1) + ' inf/s</text>';

    elReadout.textContent =
      be.note + " With these gates active, 12 plant cameras need " + totalInf.toFixed(1) +
      " detector inferences/second (" + util.toFixed(1) + "% of the illustrative " +
      effectiveCap.toFixed(0) + " inf/s capacity)." +
      (state.roi ? " Static ROI cropping trims pre-processing overhead and stops background forklifts from firing false triggers." : "");
  }

  root.querySelectorAll("[data-edge-preset]").forEach(b => b.addEventListener("click", () => { Object.assign(state, PRESETS[b.dataset.edgePreset]); render(); }));
  root.querySelectorAll("[data-edge-be]").forEach(b => b.addEventListener("click", () => { state.backend = b.dataset.edgeBe; render(); }));
  root.querySelectorAll("[data-edge-opt]").forEach(b => b.addEventListener("click", () => { const k = b.dataset.edgeOpt; state[k] = !state[k]; render(); }));
  elDuty.addEventListener("input", () => { state.duty = Number(elDuty.value); render(); });
  render();
})();
