(function () {
  "use strict";
  const root = document.getElementById("rtsp-sim");
  if (!root) return;

  const PRESETS = {
    naive:  { cams: 12, mainCams: 12, decoder: "opencv", bufferSec: 60, bitrateKbps: 2000 },
    igpu:   { cams: 12, mainCams: 2,  decoder: "vaapi",  bufferSec: 60, bitrateKbps: 512  },
    nvdec:  { cams: 16, mainCams: 4,  decoder: "nvdec",  bufferSec: 60, bitrateKbps: 2000 },
    burst:  { cams: 12, mainCams: 0,  decoder: "vaapi",  bufferSec: 90, bitrateKbps: 512  }
  };

  const DECODERS = {
    opencv: { name: "CPU software (OpenCV)", capMp: 110, cpuFactor: 1.0, hwNote: "All decode runs on general CPU cores (18 MP/s per core across 6 cores)." },
    vaapi:  { name: "Intel VA-API / QuickSync", capMp: 260, cpuFactor: 0.14, hwNote: "Fixed-function iGPU media engine decodes H.264; CPU handles only pipeline routing." },
    nvdec:  { name: "NVIDIA NVDEC + DeepStream", capMp: 650, cpuFactor: 0.08, hwNote: "Dedicated NVDEC silicon decodes straight into GPU NVMM memory with zero host copy." }
  };

  const state = { ...PRESETS.igpu };

  const elKpis = document.getElementById("rtsp-kpis");
  const elReadout = document.getElementById("rtsp-readout");
  const elSvg = document.getElementById("rtsp-svg");
  const elCams = document.getElementById("rtsp-cams");
  const elMain = document.getElementById("rtsp-main");
  const elBuf = document.getElementById("rtsp-buf");
  const elCamsVal = document.getElementById("rtsp-cams-val");
  const elMainVal = document.getElementById("rtsp-main-val");
  const elBufVal = document.getElementById("rtsp-buf-val");

  function syncControls() {
    elCams.value = String(state.cams);
    elMain.max = String(state.cams);
    if (state.mainCams > state.cams) state.mainCams = state.cams;
    elMain.value = String(state.mainCams);
    elBuf.value = String(state.bufferSec);
    elCamsVal.textContent = state.cams + " cameras";
    elMainVal.textContent = state.mainCams + " main + " + (state.cams - state.mainCams) + " sub";
    elBufVal.textContent = state.bufferSec + " s";
    root.querySelectorAll("[data-rtsp-dec]").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.rtspDec === state.decoder));
    });
    root.querySelectorAll("[data-rtsp-rate]").forEach(btn => {
      btn.setAttribute("aria-pressed", String(Number(btn.dataset.rtspRate) === state.bitrateKbps));
    });
  }

  function render() {
    syncControls();
    const dec = DECODERS[state.decoder];
    const subCams = state.cams - state.mainCams;
    const subMp = subCams * (640 * 360 * 10) / 1e6;
    const mainMp = state.mainCams * (1920 * 1080 * 15) / 1e6;
    const totalMp = subMp + mainMp;
    const utilPct = (totalMp / dec.capMp) * 100;
    const cpuPct = Math.min(100, (totalMp / 110) * 100 * dec.cpuFactor);

    const ringPerCamMb = (state.bitrateKbps * 1000 / 8) * state.bufferSec / 1e6;
    const ringTotalMb = ringPerCamMb * state.cams;
    const rawRgbPerCamMb = (1920 * 1080 * 3 * 15 * state.bufferSec) / 1e6;

    let statusTag = "ops-tag--success";
    let statusText = "Healthy headroom";
    if (utilPct > 100) {
      statusTag = "ops-tag--critical";
      statusText = "Overloaded · frame drops";
    } else if (utilPct > 75) {
      statusTag = "ops-tag--warning";
      statusText = "Tight · little burst margin";
    }

    elKpis.innerHTML =
      '<div class="ops-kpi"><span class="ops-kpi__label">Decode load</span><span class="ops-kpi__val">' + totalMp.toFixed(1) + ' MP/s</span><span class="ops-kpi__meta">' + utilPct.toFixed(0) + '% of decoder budget</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Host CPU share</span><span class="ops-kpi__val">' + cpuPct.toFixed(0) + '%</span><span class="ops-kpi__meta">' + dec.name + '</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">GOP ring RAM</span><span class="ops-kpi__val">' + ringTotalMb.toFixed(1) + ' MB</span><span class="ops-kpi__meta">' + ringPerCamMb.toFixed(2) + ' MB/cam encoded</span></div>' +
      '<div class="ops-kpi"><span class="ops-kpi__label">Pipeline status</span><span class="ops-kpi__val"><span class="ops-tag ' + statusTag + '">' + statusText + '</span></span><span class="ops-kpi__meta">vs ' + rawRgbPerCamMb.toFixed(0) + ' MB/cam raw RGB</span></div>';

    const barMax = Math.max(dec.capMp, totalMp, 120);
    const subW = (subMp / barMax) * 440;
    const mainW = (mainMp / barMax) * 440;
    const capX = 110 + (dec.capMp / barMax) * 440;

    elSvg.innerHTML =
      '<rect x="110" y="20" width="440" height="28" rx="4" fill="var(--surface-2)" stroke="var(--border)" />' +
      '<rect x="110" y="20" width="' + subW.toFixed(1) + '" height="28" rx="4" fill="var(--accent)" opacity="0.85" />' +
      '<rect x="' + (110 + subW).toFixed(1) + '" y="20" width="' + mainW.toFixed(1) + '" height="28" rx="2" fill="var(--warning)" opacity="0.85" />' +
      '<line x1="' + capX.toFixed(1) + '" y1="12" x2="' + capX.toFixed(1) + '" y2="56" stroke="var(--critical)" stroke-width="2" stroke-dasharray="4 3" />' +
      '<text x="10" y="38" fill="var(--text)" font-size="12" font-weight="600">Decode MP/s</text>' +
      '<text x="' + Math.min(440, Math.max(115, capX - 45)).toFixed(1) + '" y="72" fill="var(--critical)" font-size="11">Decoder cap: ' + dec.capMp + ' MP/s</text>' +
      '<rect x="110" y="88" width="12" height="12" rx="2" fill="var(--accent)" opacity="0.85" />' +
      '<text x="128" y="98" fill="var(--text-muted)" font-size="11">Sub-stream (' + subMp.toFixed(1) + ' MP/s)</text>' +
      '<rect x="275" y="88" width="12" height="12" rx="2" fill="var(--warning)" opacity="0.85" />' +
      '<text x="293" y="98" fill="var(--text-muted)" font-size="11">Main-stream (' + mainMp.toFixed(1) + ' MP/s)</text>';

    elReadout.textContent =
      dec.hwNote + " Running " + subCams + " sub-streams and " + state.mainCams +
      " main-streams pushes " + totalMp.toFixed(1) + " MP/s (" + utilPct.toFixed(0) +
      "% of the illustrative " + dec.capMp + " MP/s budget). Keeping a " + state.bufferSec +
      " s encoded H.264 ring buffer at " + state.bitrateKbps + " kbps takes " +
      ringTotalMb.toFixed(1) + " MB total RAM across all " + state.cams +
      " cameras, compared with " + (rawRgbPerCamMb * state.cams / 1000).toFixed(1) +
      " GB if you buffered decoded 1080p RGB frames.";
  }

  root.querySelectorAll("[data-rtsp-preset]").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = PRESETS[btn.dataset.rtspPreset];
      if (!p) return;
      Object.assign(state, p);
      render();
    });
  });

  root.querySelectorAll("[data-rtsp-dec]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.decoder = btn.dataset.rtspDec;
      render();
    });
  });

  root.querySelectorAll("[data-rtsp-rate]").forEach(btn => {
    btn.addEventListener("click", () => {
      state.bitrateKbps = Number(btn.dataset.rtspRate);
      render();
    });
  });

  elCams.addEventListener("input", () => { state.cams = Number(elCams.value); render(); });
  elMain.addEventListener("input", () => { state.mainCams = Number(elMain.value); render(); });
  elBuf.addEventListener("input", () => { state.bufferSec = Number(elBuf.value); render(); });

  render();
})();
