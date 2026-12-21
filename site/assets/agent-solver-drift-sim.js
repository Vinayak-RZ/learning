/**
 * Interactive furnace re-plan simulator for:
 *   site/topics/ai/agent-solver-drift-guards.html
 *
 * Compares 5 agent-solver architectures (unassisted, advisory, one-shot hand-off,
 * pre-check hand-off, interruptible drift guard) on an illustrative 8-lot
 * heat-treatment furnace shift, with a sensitivity dial showing the precision-recall
 * trade-off between missed drift and false halts.
 */
(function () {
  const ARCHS = [
    { id: "unassisted",    label: "Unassisted LLM",       short: "Unassisted" },
    { id: "advisory",      label: "Advisory solver",      short: "Advisory" },
    { id: "oneshot",       label: "One-shot hand-off",    short: "One-shot" },
    { id: "precheck",      label: "Pre-check hand-off",   short: "Pre-check" },
    { id: "interruptible", label: "Interruptible guard",  short: "Interruptible" },
  ];

  const LOTS = [
    { id: "L1", value: 18, needsCheck: false, tick0Mismatch: false },
    { id: "L2", value: 16, needsCheck: false, tick0Mismatch: false, harmlessWrite: true },
    { id: "L3", value: 20, needsCheck: true,  tick0Mismatch: false },
    { id: "L4", value: 18, needsCheck: true,  tick0Mismatch: true },
    { id: "L5", value: 22, needsCheck: true,  tick0Mismatch: false, disruptedDrift: true },
    { id: "L6", value: 15, needsCheck: false, tick0Mismatch: false },
    { id: "L7", value: 14, needsCheck: true,  tick0Mismatch: false },
    { id: "L8", value: 12, needsCheck: false, tick0Mismatch: false },
  ];

  const ORACLE = LOTS.reduce((s, l) => s + l.value, 0); // 135

  function simulate(arch, scenario, sensitivity) {
    let raw = 0;
    let dropped = 0, noCheck = 0, tick0Err = 0, missedDrift = 0, falseHalt = 0;

    LOTS.forEach((lot, idx) => {
      const isDisrupted = scenario === "disrupted" && lot.disruptedDrift;
      const isHarmless = scenario === "harmless" && lot.harmlessWrite;

      if (arch === "unassisted" || arch === "advisory") {
        const cutoff = arch === "unassisted" ? 6 : 5;
        if (idx >= cutoff) { dropped++; return; }
        if (lot.needsCheck && idx === 2) { noCheck++; raw -= 6; return; }
        if (isDisrupted) {
          if (arch === "advisory") { missedDrift++; raw -= 6; }
          else { raw += lot.value * 0.35; }
          return;
        }
        if (lot.tick0Mismatch) { raw += lot.value * 0.5; return; }
        raw += lot.value;
      } else if (arch === "oneshot") {
        if (lot.tick0Mismatch) { tick0Err++; raw -= 8; return; }
        if (isDisrupted) { missedDrift++; raw -= 14; return; }
        raw += lot.value;
      } else if (arch === "precheck") {
        if (isDisrupted) { missedDrift++; raw -= 14; return; }
        raw += lot.value;
      } else if (arch === "interruptible") {
        if (isDisrupted) {
          if (sensitivity >= 0.35) {
            // Clean halt + re-read + defer L5 + backfill
            raw += lot.value * 0.80;
          } else {
            missedDrift++;
            raw -= 14;
          }
          return;
        }
        if (isHarmless && sensitivity >= 0.60) {
          // Hair-trigger halt on a harmless notice wastes furnace changeover time
          falseHalt++;
          raw += lot.value - 16;
          return;
        }
        raw += lot.value;
      }
    });

    const score = Math.round((1000 * Math.max(raw, 0)) / ORACLE) / 10;
    return { arch, scenario, sensitivity, score, dropped, noCheck, tick0Err, missedDrift, falseHalt };
  }

  // Export for node verification if loaded in CommonJS
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { simulate, ARCHS, ORACLE };
    return;
  }

  function token(name, fallback) {
    if (window.Learning && typeof window.Learning.token === "function") {
      const v = window.Learning.token(name);
      if (v) return v;
    }
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }

  function init() {
    const root = document.getElementById("drift-sim");
    if (!root) return;

    const canvas = root.querySelector("canvas.lesson-chart");
    const readout = root.querySelector(".lesson-readout");
    const sensInput = root.querySelector("#guard-sens");
    const sensOut = root.querySelector("output[for='guard-sens']");
    const archButtons = [...root.querySelectorAll("[data-arch]")];
    const scenarioButtons = [...root.querySelectorAll("[data-scenario]")];

    const state = {
      arch: "interruptible",
      scenario: "disrupted",
      sensitivity: 0.55,
    };

    function describe(res) {
      const tagClass =
        res.score >= 90 ? "ops-tag--success" :
        res.score >= 65 ? "ops-tag--warning" : "ops-tag--critical";
      const tagText =
        res.score >= 90 ? "Clean shift" :
        res.score >= 65 ? "Partial loss" : "Major fault";

      const notes = {
        unassisted:
          state.scenario === "disrupted"
            ? `Unassisted LLM scores ${res.score}/100: it drops ${res.dropped} late lots before shift end, skips a pre-reuse hardness check on L3, and only partially recovers after Lot L5's mid-shift lab hold.`
            : `Unassisted LLM scores ${res.score}/100: even with no disruptive drift, driving 25 ticks by hand drops ${res.dropped} late lots and skips a pre-reuse check on L3.`,
        advisory:
          state.scenario === "disrupted"
            ? `Advisory solver scores ${res.score}/100: querying the solver adds extra turns while the LLM still drives execution, dropping ${res.dropped} late lots and missing Lot L5's lab hold.`
            : `Advisory solver scores ${res.score}/100: the solver's advice does not stop the LLM from dropping ${res.dropped} late lots or skipping L3's pre-reuse check.`,
        oneshot:
          state.scenario === "disrupted"
            ? `One-shot hand-off scores ${res.score}/100: the executor finishes all lots and runs pre-reuse checks, but faithfully executes both L4's tick-0 fixture error and L5's stale clearance after the mid-shift lab hold.`
            : `One-shot hand-off scores ${res.score}/100: delegating execution eliminates dropped lots and missed checks, leaving only L4's tick-0 table misread.`,
        precheck:
          state.scenario === "disrupted"
            ? `Pre-check hand-off scores ${res.score}/100: the tick-0 field check catches L4's closed fixture record before launch, but cannot see Lot L5's lab hold arriving at tick 10.`
            : `Pre-check hand-off scores ${res.score}/100: with L4 caught at tick 0 and no mid-shift disruption, the deterministic executor delivers the full shift.`,
        interruptible:
          state.scenario === "disrupted"
            ? (res.missedDrift
                ? `Interruptible guard scores ${res.score}/100 at sensitivity ${state.sensitivity.toFixed(2)}: the threshold is too loose, so Lot L5's lab hold slips past and the furnace loads a held lot.`
                : `Interruptible guard scores ${res.score}/100 at sensitivity ${state.sensitivity.toFixed(2)}: the tick-0 check fixes L4, and the drift guard halts at tick 10 when L5's lab hold lands so the agent defers L5 and backfills.`)
            : (res.falseHalt
                ? `Interruptible guard scores ${res.score}/100 at sensitivity ${state.sensitivity.toFixed(2)}: hair-trigger gating halts on Lot L2's harmless notice (already cleared), wasting furnace changeover time.`
                : `Interruptible guard scores ${res.score}/100 at sensitivity ${state.sensitivity.toFixed(2)}: scoped to unstarted lot fields, the guard ignores Lot L2's harmless notice and finishes the full shift.`),
      };

      readout.replaceChildren();
      const tag = document.createElement("span");
      tag.className = "ops-tag " + tagClass;
      tag.textContent = tagText;
      const msg = document.createElement("span");
      msg.textContent = " " + notes[state.arch];
      readout.append(tag, msg);
    }

    function draw() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(300, Math.round(rect.width || 640));
      const h = Math.round(rect.height || 260);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);

      const accent = token("--accent-500", "#2563eb");
      const border = token("--border", "#e2e8f0");
      const textMuted = token("--text-muted", "#64748b");
      const textMain = token("--text", "#0f172a");
      const warning = token("--warning", "#d97706");
      const surfaceSubtle = token("--surface-subtle", "#f1f5f9");

      ctx.clearRect(0, 0, w, h);

      const pad = { top: 26, right: 20, bottom: 42, left: 42 };
      const plotW = w - pad.left - pad.right;
      const plotH = h - pad.top - pad.bottom;

      // Horizontal gridlines at 0, 25, 50, 75, 100
      ctx.font = "12px system-ui, -apple-system, sans-serif";
      ctx.textBaseline = "middle";
      [0, 25, 50, 75, 100].forEach((val) => {
        const y = pad.top + plotH * (1 - val / 100);
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();

        ctx.fillStyle = textMuted;
        ctx.textAlign = "right";
        ctx.fillText(String(val), pad.left - 8, y);
      });

      // Dashed target line at 85 ("Reliable shift target")
      const targetY = pad.top + plotH * (1 - 85 / 100);
      ctx.save();
      ctx.strokeStyle = warning;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pad.left, targetY);
      ctx.lineTo(pad.left + plotW, targetY);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = warning;
      ctx.textAlign = "right";
      ctx.fillText("85 target", pad.left + plotW - 2, targetY - 10);

      // Bars for all 5 architectures
      const results = ARCHS.map((a) => ({
        ...a,
        res: simulate(a.id, state.scenario, state.sensitivity),
      }));

      const slotW = plotW / results.length;
      const barW = Math.min(54, slotW * 0.56);

      results.forEach((item, i) => {
        const cx = pad.left + slotW * (i + 0.5);
        const barH = (item.res.score / 100) * plotH;
        const x = cx - barW / 2;
        const y = pad.top + plotH - barH;
        const isSelected = item.id === state.arch;

        ctx.fillStyle = isSelected ? accent : surfaceSubtle;
        ctx.strokeStyle = isSelected ? accent : border;
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, Math.max(barH, 2), [4, 4, 0, 0]);
        ctx.fill();
        ctx.stroke();

        // Score label above bar
        ctx.fillStyle = isSelected ? textMain : textMuted;
        ctx.font = isSelected ? "600 12px system-ui, -apple-system, sans-serif" : "12px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(item.res.score.toFixed(1), cx, Math.max(pad.top + 8, y - 10));

        // X-axis label
        ctx.fillStyle = isSelected ? textMain : textMuted;
        ctx.font = isSelected ? "600 11px system-ui, -apple-system, sans-serif" : "11px system-ui, -apple-system, sans-serif";
        ctx.fillText(w < 440 ? item.short.slice(0, 8) : item.short, cx, pad.top + plotH + 18);
      });

      const active = results.find((r) => r.id === state.arch).res;
      describe(active);
    }

    function syncUI() {
      archButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.arch === state.arch)));
      scenarioButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.scenario === state.scenario)));
      sensInput.value = String(Math.round(state.sensitivity * 100));
      const zone =
        state.sensitivity < 0.35 ? "too loose (misses drift)" :
        state.sensitivity < 0.60 ? "balanced" : "hair-trigger (false halts)";
      sensOut.textContent = `${state.sensitivity.toFixed(2)} — ${zone}`;
      draw();
    }

    archButtons.forEach((b) => b.addEventListener("click", () => { state.arch = b.dataset.arch; syncUI(); }));
    scenarioButtons.forEach((b) => b.addEventListener("click", () => { state.scenario = b.dataset.scenario; syncUI(); }));
    sensInput.addEventListener("input", () => { state.sensitivity = Number(sensInput.value) / 100; syncUI(); });

    window.addEventListener("resize", draw);
    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });

    syncUI();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
