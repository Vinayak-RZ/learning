/**
 * Shared behaviour for every lesson page. Pages opt in by markup only:
 *   <span class="term" data-def="...">word</span>   hover/focus tooltip
 *   <div class="steps"><ol><li>...</li></ol></div>   click-through steps
 *   <div class="think">...</div>                      "think it through" prompts
 *   <button class="got-it">                           mark lesson understood
 *   <button data-copy="...">                          copy a prompt to the clipboard
 *   <pre class="mermaid">                             diagrams (needs vendor/mermaid.min.js)
 */
(function () {
  const STORAGE_KEY = "learning.understood";

  function readUnderstood() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch { return {}; }
  }
  function writeUnderstood(map) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(map)); } catch { /* storage blocked: feature degrades silently */ }
  }

  function initTerms() {
    const tip = document.createElement("div");
    tip.className = "term-tip";
    tip.setAttribute("role", "tooltip");
    tip.id = "term-tip";
    document.body.appendChild(tip);

    function show(el) {
      tip.innerHTML = "";
      const title = document.createElement("strong");
      title.textContent = el.dataset.term || el.textContent.trim();
      const body = document.createElement("span");
      body.textContent = el.dataset.def;
      tip.append(title, body);
      const r = el.getBoundingClientRect();
      tip.classList.add("show");
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), window.innerWidth - tw - 8);
      const top = r.top - th - 8 < 8 ? r.bottom + 8 : r.top - th - 8;
      tip.style.left = left + "px";
      tip.style.top = top + "px";
      el.setAttribute("aria-describedby", "term-tip");
    }
    function hide(el) {
      tip.classList.remove("show");
      el.removeAttribute("aria-describedby");
    }

    document.querySelectorAll(".term[data-def]").forEach((el) => {
      el.tabIndex = 0;
      el.addEventListener("mouseenter", () => show(el));
      el.addEventListener("mouseleave", () => hide(el));
      el.addEventListener("focus", () => show(el));
      el.addEventListener("blur", () => hide(el));
    });
    window.addEventListener("scroll", () => tip.classList.remove("show"), { passive: true });
  }

  function initSteps() {
    document.querySelectorAll(".steps").forEach((box) => {
      const items = [...box.querySelectorAll("ol > li")];
      if (items.length < 2) return;
      let shown = 1;
      const controls = document.createElement("div");
      controls.className = "controls";
      const next = Object.assign(document.createElement("button"), { className: "primary", textContent: "Next step" });
      const all = Object.assign(document.createElement("button"), { textContent: "Show all" });
      const count = Object.assign(document.createElement("span"), { className: "count" });
      count.setAttribute("aria-live", "polite");
      controls.append(next, all, count);
      box.appendChild(controls);

      function render(freshIndex) {
        items.forEach((li, i) => {
          li.hidden = i >= shown;
          li.classList.toggle("fresh", i === freshIndex);
        });
        count.textContent = `${shown} of ${items.length}`;
        next.disabled = all.disabled = shown >= items.length;
      }
      next.addEventListener("click", () => { shown++; render(shown - 1); });
      all.addEventListener("click", () => { shown = items.length; render(-1); });
      render(-1);
    });
  }

  function initThink() {
    document.querySelectorAll(".think").forEach((box) => {
      const feedback = box.querySelector(".feedback");
      box.querySelectorAll(".options button").forEach((btn) => {
        btn.addEventListener("click", () => {
          box.querySelectorAll(".options button").forEach((b) => b.classList.remove("picked-good", "picked-bad"));
          btn.classList.add(btn.dataset.right === "true" ? "picked-good" : "picked-bad");
          feedback.textContent = btn.dataset.why;
          feedback.hidden = false;
        });
      });
    });
  }

  function initGotIt() {
    const btn = document.querySelector(".got-it");
    if (!btn) return;
    const id = document.body.dataset.topicId;
    const map = readUnderstood();
    const render = () => {
      const on = Boolean(map[id]);
      btn.setAttribute("aria-pressed", String(on));
      btn.textContent = on ? "Understood ✓" : "I've got the core of this";
    };
    btn.addEventListener("click", () => {
      if (map[id]) delete map[id]; else map[id] = new Date().toLocaleDateString("en-CA");
      writeUnderstood(map);
      render();
    });
    render();
  }

  function initCopy() {
    document.querySelectorAll("button[data-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const original = btn.textContent;
        try {
          await navigator.clipboard.writeText(btn.dataset.copy);
          btn.textContent = "Copied — paste in Cursor";
        } catch {
          btn.textContent = "Copy failed";
        }
        setTimeout(() => (btn.textContent = original), 1800);
      });
    });
  }

  function initProgressBar() {
    const bar = document.querySelector(".progress");
    if (!bar) return;
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.width = (max > 0 ? (window.scrollY / max) * 100 : 0) + "%";
    };
    window.addEventListener("scroll", update, { passive: true });
    update();
  }

  function initMermaid() {
    if (!window.mermaid) return;
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    window.mermaid.initialize({
      startOnLoad: false,
      theme: dark ? "dark" : "neutral",
      securityLevel: "strict",
      themeVariables: { fontSize: "16px" },
      flowchart: { nodeSpacing: 28, rankSpacing: 36, padding: 10, curve: "basis", minNodeWidth: 0 },
    });
    window.mermaid.run({ querySelector: ".mermaid" });
  }

  window.Learning = { readUnderstood };

  document.addEventListener("DOMContentLoaded", () => {
    initTerms();
    initSteps();
    initThink();
    initGotIt();
    initCopy();
    initProgressBar();
    initMermaid();
  });
})();
