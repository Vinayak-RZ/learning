/**
 * Small state machines for the eight plant-product lessons.
 * Numbers here are exercise values, not plant measurements.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (typeof document !== "undefined") {
    const start = () => api.mount(document);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
    else start();
  }
  root.DomainLessons = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const WINDOW_LO = 860;
  const WINDOW_HI = 900;
  const BALANCE = 870;

  function result(tag, label, sentence, extra) {
    return Object.assign({ tag, label, sentence }, extra || {});
  }

  function products(preset) {
    const fed = {
      quality: ["Quality"],
      process: ["Process"],
      both: ["Process", "Quality"],
      none: [],
    }[preset] || [];
    if (!fed.length) {
      return result("bad", "Nobody", "Nothing is installed, so the connector feeds nobody. Planning and maintenance stay unsubscribed.");
    }
    const names = fed.join(" and ");
    return result("ok", "Feeds " + names, "The connector feeds " + names + ". Any product not on that list is not started, including planning and maintenance.");
  }

  function wake(preset) {
    if (preset === "sample") {
      return result("bad", "3,600 runs", "One run every second is 3,600 runs an hour. The series already lives in the store. This count is the exercise, not a plant log.");
    }
    if (preset === "pause") {
      return result("ok", "Same run", "The bell already rang. The pause is stored on that same run until a person answers. A new minute does not open a new run.");
    }
    return result("ok", "4 runs", "Four meaningful events this hour: load, soak, quench, lab. Each one is a durable run. This count is the exercise, not a plant log.");
  }

  function connector(preset) {
    if (preset === "cross") {
      return result("bad", "Refused", "Quality does not open the process store. It keeps its own copy of the export the connector already delivered.");
    }
    return result("ok", "Two stores", "One connector delivers the export to both installed products. Each writes its own store.");
  }

  function filterMove(proposed) {
    const value = Math.round(Number(proposed));
    if (value < WINDOW_LO || value > WINDOW_HI) {
      const trimmed = Math.min(WINDOW_HI, Math.max(WINDOW_LO, value));
      return result(
        "warn",
        "Trimmed to " + trimmed,
        "Proposed " + value + ". The signed window is " + WINDOW_LO + " to " + WINDOW_HI + ". The filter trims the move to " + trimmed + ". The agent has no send path.",
        { sent: trimmed }
      );
    }
    return result(
      "ok",
      "Inside window",
      "Proposed " + value + " sits inside " + WINDOW_LO + " to " + WINDOW_HI + ". The writer may send it. The agent still does not.",
      { sent: value }
    );
  }

  function physics(preset, residual) {
    const correction = Math.round(Number(residual));
    if (preset === "new") {
      return result(
        "warn",
        "Balance only",
        "The balance says " + BALANCE + ". A residual of " + correction + " was fit on the old family, so it is not applied. Shown estimate: " + BALANCE + ".",
        { shown: BALANCE }
      );
    }
    const shown = BALANCE + correction;
    return result(
      "ok",
      "Balance plus residual",
      "Balance " + BALANCE + " plus residual " + correction + " gives " + shown + " for this family. Call it a model until a named job is checked.",
      { shown: shown }
    );
  }

  function path(preset) {
    if (preset === "none") {
      return result("bad", "Not a controller", "There is no checked model yet. A dream trained only on the tags does not get to plan setpoints.");
    }
    if (preset === "course") {
      return result("ok", "Practice", "Practice on the checked model. The plant's own controller stays. Nothing is sent.");
    }
    if (preset === "replay") {
      return result("ok", "Replay", "The candidate is played back over days that already happened. Still no send.");
    }
    return result("ok", "Dream, after the course", "A world model is allowed on the same moves, and only after the course and the replay exist.");
  }

  function offline(preset) {
    if (preset === "early") {
      return result("bad", "Too soon", "A better score on the logs is a reason to shadow, not a reason to send.");
    }
    if (preset === "shadow") {
      return result("ok", "Shadow", "The candidate sees this week's inputs and does not act. A person has not promoted it.");
    }
    return result("ok", "Person promotes", "A person promotes it after shadow. The signed window is unchanged. The old version remains the fallback.");
  }

  function improve(preset) {
    if (preset === "self") {
      return result("bad", "Refused", "The challenger does not turn itself on, even if it won the replay.");
    }
    if (preset === "widen") {
      return result("bad", "Window unchanged", "A good replay does not widen the signed window. Authority stays where a person left it.");
    }
    return result("ok", "Promoted", "A person promotes the challenger. The signed window is the same window. The previous champion remains the fallback.");
  }

  function run(kind, preset, value) {
    if (kind === "products") return products(preset);
    if (kind === "wake") return wake(preset);
    if (kind === "connector") return connector(preset);
    if (kind === "filter") return filterMove(value);
    if (kind === "physics") return physics(preset, value);
    if (kind === "path") return path(preset);
    if (kind === "offline") return offline(preset);
    if (kind === "improve") return improve(preset);
    return result("warn", "Missing", "This control is not wired.");
  }

  function mount(doc) {
    doc.querySelectorAll("[data-sim]").forEach((section) => {
      const kind = section.dataset.sim;
      const readout = section.querySelector(".lesson-readout");
      const chips = [...section.querySelectorAll("[data-preset]")];
      const range = section.querySelector("input[type=range]");
      const output = section.querySelector("output");
      if (!readout) return;

      function paint(item) {
        readout.replaceChildren();
        const tagName = item.tag === "ok" ? "ops-tag--success" : item.tag === "bad" ? "ops-tag--critical" : "ops-tag--warning";
        const tag = doc.createElement("span");
        tag.className = "ops-tag " + tagName;
        const dot = doc.createElement("span");
        dot.className = "ops-dot";
        tag.append(dot, item.label);
        const sentence = doc.createElement("p");
        sentence.textContent = item.sentence;
        readout.append(tag, sentence);
      }

      function selected() {
        const pressed = chips.find((chip) => chip.getAttribute("aria-pressed") === "true");
        return (pressed || chips[0] || {}).dataset ? (pressed || chips[0]).dataset.preset : "";
      }

      function render() {
        if (output && range) output.textContent = range.value;
        paint(run(kind, selected(), range ? range.value : undefined));
      }

      chips.forEach((chip) => {
        chip.addEventListener("click", () => {
          chips.forEach((other) => other.setAttribute("aria-pressed", other === chip ? "true" : "false"));
          render();
        });
      });
      if (range) range.addEventListener("input", render);
      render();
    });
  }

  return {
    run: run,
    mount: mount,
    products: products,
    wake: wake,
    connector: connector,
    filterMove: filterMove,
    physics: physics,
    path: path,
    offline: offline,
    improve: improve,
    WINDOW_LO: WINDOW_LO,
    WINDOW_HI: WINDOW_HI,
    BALANCE: BALANCE,
  };
});
