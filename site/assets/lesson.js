/**
 * Shared behaviour for the library and lesson pages. Pages opt in by markup only:
 *   <span class="term" data-def="...">word</span>     popover definition on hover/focus
 *   <ol class="lesson-steps">                          click-through steps (adds its own controls)
 *   <div class="lesson-think">                         "think it through" situations
 *   <button data-got-it>                               mark lesson understood (localStorage)
 *   <button data-copy="...">                           copy a prompt to the clipboard
 *   <pre class="mermaid">                              diagrams (needs vendor/mermaid.min.js)
 *   <ol data-toc-list>                                 page outline from h2.ops-title and [data-toc="Label"]
 */
(function () {
  const STORAGE_KEY = "learning.understood";
  const COPY_RESET_MS = 1800;

  function readUnderstood() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; } catch { return {}; }
  }
  function writeUnderstood(map) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(map)); } catch { /* storage blocked: marker just won't persist */ }
  }
  function token(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function initTerms() {
    const terms = document.querySelectorAll(".term[data-def]");
    if (!terms.length) return;
    const pop = el("div", "ops-popover");
    pop.id = "term-popover";
    pop.setAttribute("role", "tooltip");
    document.body.appendChild(pop);

    function show(term) {
      pop.replaceChildren(el("div", "ops-heading", term.dataset.term || term.textContent.trim()), el("p", "", term.dataset.def));
      pop.classList.add("is-open");
      const r = term.getBoundingClientRect();
      const gap = 8;
      const left = Math.min(Math.max(gap, r.left + r.width / 2 - pop.offsetWidth / 2), window.innerWidth - pop.offsetWidth - gap);
      const above = r.top - pop.offsetHeight - gap;
      pop.style.left = left + "px";
      pop.style.top = (above < gap ? r.bottom + gap : above) + "px";
      term.setAttribute("aria-describedby", pop.id);
    }
    function hide(term) {
      pop.classList.remove("is-open");
      term.removeAttribute("aria-describedby");
    }
    terms.forEach((term) => {
      term.tabIndex = 0;
      term.addEventListener("mouseenter", () => show(term));
      term.addEventListener("mouseleave", () => hide(term));
      term.addEventListener("focus", () => show(term));
      term.addEventListener("blur", () => hide(term));
    });
    window.addEventListener("scroll", () => pop.classList.remove("is-open"), { passive: true });
  }

  function initSteps() {
    document.querySelectorAll("ol.lesson-steps").forEach((list) => {
      const items = [...list.children];
      if (items.length < 2) return;
      let shown = 1;

      const bar = el("div", "lesson-steps-bar");
      const next = el("button", "ops-btn ops-btn--primary", "Next step");
      const all = el("button", "ops-btn ops-btn--quiet", "Show all steps");
      const track = el("div", "ops-progress");
      const fill = el("span");
      track.appendChild(fill);
      track.setAttribute("aria-hidden", "true");
      const count = el("span", "ops-meta");
      count.setAttribute("aria-live", "polite");
      [next, all].forEach((b) => (b.type = "button"));
      bar.append(next, all, track, count);
      list.after(bar);

      function render(newIndex) {
        items.forEach((li, i) => {
          li.hidden = i >= shown;
          li.classList.toggle("is-current", i === shown - 1 && shown < items.length);
          li.classList.toggle("is-new", i === newIndex);
        });
        count.textContent = `Step ${shown} of ${items.length}`;
        fill.style.width = (shown / items.length) * 100 + "%";
        next.disabled = all.disabled = shown >= items.length;
      }
      next.addEventListener("click", () => { shown++; render(shown - 1); });
      all.addEventListener("click", () => { shown = items.length; render(-1); });
      render(-1);
    });
  }

  function initThink() {
    document.querySelectorAll(".lesson-think").forEach((box) => {
      const feedback = box.querySelector(".lesson-feedback");
      const options = box.querySelectorAll(".lesson-options button");
      options.forEach((btn) => {
        btn.addEventListener("click", () => {
          options.forEach((b) => { b.setAttribute("aria-pressed", "false"); b.querySelector(".ops-tag")?.remove(); });
          const isRight = btn.dataset.right === "true";
          btn.setAttribute("aria-pressed", "true");
          const tag = el("span", "ops-tag " + (isRight ? "ops-tag--success" : "ops-tag--warning"));
          tag.append(el("span", "ops-dot"), isRight ? "Right" : "Not quite");
          btn.appendChild(tag);
          feedback.replaceChildren(el("div", "ops-label", "Why"), el("p", "", btn.dataset.why));
          feedback.hidden = false;
        });
      });
    });
  }

  function initGotIt() {
    const btn = document.querySelector("[data-got-it]");
    if (!btn) return;
    const status = document.querySelector("[data-got-it-status]");
    const id = document.body.dataset.topicId;
    const map = readUnderstood();
    function render() {
      const date = map[id];
      btn.className = "ops-btn " + (date ? "ops-btn--quiet" : "ops-btn--primary");
      btn.textContent = date ? "Mark as not yet" : "I've got the core of this";
      btn.setAttribute("aria-pressed", String(Boolean(date)));
      if (status) {
        status.replaceChildren();
        if (date) {
          const tag = el("span", "ops-tag ops-tag--success");
          tag.append(el("span", "ops-dot"), "Understood");
          status.append(tag, el("span", "ops-meta", " " + date));
        }
      }
    }
    btn.addEventListener("click", () => {
      if (map[id]) delete map[id]; else map[id] = new Date().toLocaleDateString("en-CA");
      writeUnderstood(map);
      render();
    });
    render();
  }

  function initCopy() {
    document.querySelectorAll("button[data-copy]").forEach((btn) => {
      const original = btn.textContent;
      btn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copy);
          btn.textContent = "Copied, paste in Cursor";
        } catch {
          btn.textContent = "Copy failed";
        }
        setTimeout(() => (btn.textContent = original), COPY_RESET_MS);
      });
    });
  }

  function initReadingProgress() {
    const line = document.querySelector(".ops-progress-line");
    if (!line) return;
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      line.style.width = (max > 0 ? (window.scrollY / max) * 100 : 0) + "%";
    };
    window.addEventListener("scroll", update, { passive: true });
    update();
  }

  function slugify(text) {
    return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function initToc() {
    const list = document.querySelector("[data-toc-list]");
    if (!list) return;
    const marks = [...document.querySelectorAll("main .ops-main h2.ops-title, main .ops-main [data-toc]")];
    const entries = marks.map((mark) => {
      const target = mark.hasAttribute("data-toc") ? mark : mark.closest("section") || mark;
      const label = mark.dataset.toc || mark.textContent.trim();
      if (!target.id) target.id = slugify(label);
      const li = el("li");
      const a = el("a", "", label);
      a.href = "#" + target.id;
      li.appendChild(a);
      list.appendChild(li);
      return { target, link: a };
    });
    if (!entries.length) return;

    let ticking = false;
    function update() {
      ticking = false;
      const line = parseFloat(token("--crumb-h")) + window.innerHeight * 0.25;
      let active = entries[0];
      for (const e of entries) if (e.target.getBoundingClientRect().top <= line) active = e;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) active = entries[entries.length - 1];
      entries.forEach((e) => (e === active ? e.link.setAttribute("aria-current", "location") : e.link.removeAttribute("aria-current")));
    }
    window.addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    update();
  }

  const AREA_SLUGS = {
    Manufacturing: "manufacturing",
    AI: "ai",
    Electrical: "electrical",
    Software: "software",
    Psychology: "psychology",
    Economics: "economics",
    Other: "other",
  };

  function areaShort(label) {
    return label.split(" ")[0];
  }

  function currentAreaKey() {
    const fromQuery = new URLSearchParams(location.search).get("area");
    if (fromQuery) return fromQuery;
    const topicId = document.body.dataset.topicId || "";
    if (topicId.includes("/")) return topicId.split("/")[0];
    return "";
  }

  function initMobileRail() {
    const rail = document.querySelector(".ops-rail");
    const areas = window.LEARNING_AREAS;
    const topics = window.LEARNING_TOPICS || [];
    if (!rail || !areas) return;
    const current = currentAreaKey();
    const prefix = location.pathname.includes("/topics/") ? "../../" : "";
    Object.entries(areas).forEach(([key, area]) => {
      if (!topics.some((topic) => topic.area === key)) return;
      let link = rail.querySelector('.ops-rail__area[data-area="' + key + '"]');
      if (!link) {
        link = el("a", "ops-rail__area", areaShort(area.label));
        link.dataset.area = key;
        link.href = prefix + "index.html?area=" + key;
        rail.appendChild(link);
      }
      if (current === key) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function initAreaCrumb() {
    const nav = document.querySelector("nav.ops-crumbs");
    if (!nav || nav.id === "crumbs") return;
    const area = [...nav.children].find((node) => node.tagName === "SPAN" && !node.classList.contains("sep") && !node.classList.contains("ops-progress-line") && !node.hasAttribute("aria-current"));
    if (!area) return;
    const slug = AREA_SLUGS[area.textContent.trim()];
    if (!slug) return;
    const link = el("a", "", area.textContent.trim());
    link.href = "../../index.html?area=" + slug;
    area.replaceWith(link);
  }

  function initMermaid() {
    if (!window.mermaid) return;
    document.querySelectorAll(".mermaid").forEach((pre) => {
      if (pre.dataset.src === undefined) pre.dataset.src = pre.textContent;
      else { pre.removeAttribute("data-processed"); pre.textContent = pre.dataset.src; }
    });
    window.mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      themeVariables: {
        fontFamily: token("--font-sans"),
        fontSize: "14px",
        background: token("--surface"),
        primaryColor: token("--surface"),
        primaryBorderColor: token("--border-strong"),
        primaryTextColor: token("--text-primary"),
        secondaryColor: token("--surface-subtle"),
        tertiaryColor: token("--surface-subtle"),
        lineColor: token("--text-muted"),
        edgeLabelBackground: token("--surface"),
        clusterBkg: token("--surface-subtle"),
        clusterBorder: token("--border"),
      },
      themeCSS: `
        .node, .node * { filter: none !important; }
        .node.accent rect, .node.accent polygon, .node.accent circle, .node.accent path {
          fill: ${token("--accent-50")} !important; stroke: ${token("--accent-500")} !important; }
        .node.accent .nodeLabel { color: ${token("--accent-700")} !important; font-weight: 600; }
        .edgeLabel { color: ${token("--text-secondary")}; font-size: 12px; }`,
      flowchart: { nodeSpacing: 28, rankSpacing: 40, padding: 12, curve: "basis", minNodeWidth: 0 },
    });
    window.mermaid.run({ querySelector: ".mermaid" });
  }


  /* ---------- theme: light / dark ----------
   * The inline head script sets <html data-theme> before paint. This adds the toggle to the top bar
   * and repaints what can't follow CSS variables on its own (Mermaid SVGs, canvas sims).
   */
  const THEME_KEY = "learning.theme";
  const SUN = '<svg class="ops-theme-toggle__sun" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
  const MOON = '<svg class="ops-theme-toggle__moon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z"/></svg>';
  function currentTheme() { return document.documentElement.dataset.theme === "dark" ? "dark" : "light"; }
  function syncToggles() {
    const dark = currentTheme() === "dark";
    document.querySelectorAll(".ops-theme-toggle").forEach((b) => {
      b.setAttribute("aria-pressed", String(dark));
      b.title = dark ? "Switch to light mode" : "Switch to dark mode";
    });
  }
  function applyTheme(theme, save) {
    if (theme === currentTheme()) return;
    document.documentElement.dataset.theme = theme;
    if (save) { try { localStorage.setItem(THEME_KEY, theme); } catch { /* not persisted */ } }
    syncToggles();
    initMermaid();
    window.dispatchEvent(new CustomEvent("learning:themechange", { detail: { theme } }));
    window.dispatchEvent(new Event("resize"));      // every sim redraws on resize, reading the new tokens
  }
  function mountThemeToggle(nav) {
    nav = nav || document.querySelector("nav.ops-crumbs");
    if (!nav || nav.querySelector(".ops-theme-toggle")) return;
    const btn = el("button", "ops-theme-toggle");
    btn.type = "button";
    btn.setAttribute("aria-label", "Dark mode");
    btn.innerHTML = SUN + MOON;
    btn.addEventListener("click", () => applyTheme(currentTheme() === "dark" ? "light" : "dark", true));
    nav.appendChild(btn);
    syncToggles();
  }
  function initTheme() {
    mountThemeToggle();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => { let saved = null; try { saved = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
      if (saved !== "light" && saved !== "dark") applyTheme(mq.matches ? "dark" : "light", false); };
    if (mq.addEventListener) mq.addEventListener("change", follow);
    window.addEventListener("storage", (e) => { if (e.key === THEME_KEY && (e.newValue === "light" || e.newValue === "dark")) applyTheme(e.newValue, false); });
  }

  window.Learning = { readUnderstood, writeUnderstood, token, initMobileRail, mountThemeToggle };

  document.addEventListener("DOMContentLoaded", () => {
    initTerms();
    initSteps();
    initThink();
    initGotIt();
    initCopy();
    initReadingProgress();
    initToc();
    initAreaCrumb();
    initMobileRail();
    initMermaid();
    initTheme();
  });
})();
