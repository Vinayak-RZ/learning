---
name: learn-page
description: Build or extend an interactive lesson page in this repo's learning website (site/). Use for every "teach me", "explain", "how does X work", "help me understand" request in this repo, and for "go deeper on ..." follow-ups to an existing lesson.
---

# Learn page

The user learns for interest, self-improvement and their startup — not for exams. A lesson
gives them the **core** of a topic, clearly and visually, and goes deep only when asked.
The agent is the only AI involved: no API keys, no servers, no build step.

Explanations follow `.cursor/skills/feynman-technique/SKILL.md` (mechanism before names, one
master analogy, every term defined at first use, honest about where the picture breaks).
This skill decides the **form**: a page in the website.

## Design system

Every page uses the **Cobalt UI** design system: `docs/cobalt-ui-design-system.md`. Its tokens
and `ops-*` components live in `site/assets/ui.css`; lesson-only pieces (`lesson-*`) live in
`site/assets/lesson.css`. Build from those classes. Don't add raw hex colours, new font sizes,
shadows or a second primary button. Read the doc before adding a new kind of component.

| Lesson part | Component |
|---|---|
| Core sentence | `ops-reco ops-reco--primary` (the page's one accent block) |
| Analogy, feedback, notes | `ops-inset` |
| Each content block | `ops-section` with `ops-section__header` (label + title) |
| Where the picture breaks | `ops-banner ops-banner--warning` |
| Presets / toggles | `ops-chip` with `aria-pressed` |
| Results in words | `ops-tag--success / --warning / --critical` plus a sentence; never colour alone |
| Glossary | `ops-table` |
| Area tag | `ops-tag` + the area's `cat` class from `LEARNING_AREAS` in `site/assets/topics.js` |
| Page layout | `ops-content--split`: reading column (`ops-main`) + sticky context column (`ops-aside`) |
| "On this page" | Built automatically from every `h2.ops-title`; add `data-toc="Label"` to blocks without one |

Light mode only. Only one primary button is visible per region; "I've got the core of this"
is the page's main one.

## New topic

1. Pick the area: `software`, `electrical`, `ai`, `manufacturing`, `psychology`, `economics`,
   `other`.
   Slug: short kebab-case (`pid-controller`, `lithium-battery-ageing`).
2. Copy `template.html` (next to this file) to `site/topics/<area>/<slug>.html` and fill every
   `{{…}}`. Remove unused optional blocks and all template comments except the
   `deep-dives` marker.
3. Add an entry at the top of `window.LEARNING_TOPICS` in `site/assets/topics.js`
   (`id`, `title`, `area`, `summary`, `tags`, `learned`, `interactive`).
4. Reply in chat with a short summary (the one-sentence thesis, the analogy, 2–3 key points)
   and the file path to open. Don't paste the whole lesson into chat.

Reference example of a finished lesson: `site/topics/electrical/pid-controller.html`.

## Content rules (surface level by default)

- **Surface only**: what it is, why it exists, how it works as a mechanism, real examples.
  No formulas, derivations, internals or edge cases unless asked.
- **Plain words.** Every technical term gets `<span class="term" data-def="…">` at first use
  with a plain-language definition, and appears in "Words introduced here".
  No "basically / simply / obviously".
- **Steps**: 3–7 click-through steps, each one idea, each building on the last.
- **Diagram**: at least one Mermaid diagram. Keep labels to 1–3 words and ≤ 8 nodes; put
  the explanation in the caption, not in the boxes. Pick the type that fits the shape of the
  idea (`flowchart` process/loop, `sequenceDiagram` parts talking over time,
  `stateDiagram-v2` changing states, `mindmap` branching ideas, `timeline` history,
  `xychart-beta` comparing quantities). Use inline SVG when Mermaid can't draw it
  (circuits, physical layouts).
- **Interactive widget** (optional): add one when changing something and watching the result
  makes the idea click (a slider, a toggle, a small simulation). Write any reusable logic to
  `site/assets/<topic>-sim.js`, verify the behaviour numerically with `node` before writing
  claims about it, and describe the result in words in a `.lesson-readout` element. Charts
  follow the design doc's chart rules (§9.12); read colours with `Learning.token("--name")`.
- **Where you'll meet it**: concrete real cases; prefer ones relevant to building products.
- **Where the picture breaks**: 1–3 honest limits of the analogy.
- **Think it through**: 1–3 situations where the user applies the idea. Every option's
  `data-why` explains the reasoning, right or wrong. These are for insight, not scoring.
- **Go deeper**: 2–4 specific directions as copyable prompts.
- Aim for a page someone can read in 5–8 minutes.

## "Go deeper on …" requests

Append a section before the `deep-dives` marker:

```html
<details class="lesson-deep-dive" open>
  <summary>Deep dive: {{aspect}}</summary>
  <div class="lesson-prose"> … </div>
</details>
```

Go deep only on the named aspect, building on the surface picture already on the page — don't
re-explain the surface. Introduce maths in words first, define every symbol, and include
a diagram or widget where it helps. Remove that item from the "Go deeper" list.

## Full lessons: the reference pattern

When Vinayak asks for a real lesson (not a quick note), copy the shape of these four. They are the reference examples:

- `site/topics/electrical/pid-controller.html`: the original pattern.
- `site/topics/manufacturing/evidence-grounded-rca-agents.html`: interactive sim, practice set, Python download.
- `site/topics/ai/conformal-prediction-under-drift.html`: sim with drift controls, worked examples by hand.
- `site/topics/manufacturing/statistical-process-control.html` + `multivariate-spc.html`: a linked **learning set** (series nav + pager) feeding into the RCA lesson.

Checklist (every item, in this order on the page):

1. **Core sentence** (`lesson-core`) plus an everyday **analogy**.
2. **3–7 click-through steps** (`ol.lesson-steps`). Every new term is a `.term[data-def]` tooltip. Words come before formulas, and every symbol is defined where it first appears.
3. **Mermaid diagrams** with 1–3-word node labels.
4. **A strong sim** in `site/assets/<topic>-sim.js`: seeded, numbered presets in teaching order, sliders, a readout with a status tag, KPIs. Then a "What the presets show" list whose numbers you **verified by running the sim** (node).
5. **Worked example by hand** (`lesson-worked`), with arithmetic a reader can follow on paper.
6. **Real world** section, plus **where the picture breaks** (`lesson-breaks`).
7. **Think it through** cards (`.lesson-think` with `data-right` / `data-why`). These are for explaining, never for grading.
8. **Practice set** (`lesson-tasks`): a downloadable numpy-only script in `site/assets/<topic>-exercise.py`. Actually run it, and paste the reveal answers from that real run.
9. **Maths deep dive**, with symbols defined.
10. **Go deeper** prompts, **sources** (open every link first; cite only verified ones), and a **glossary**.
11. Multi-part topics: a `lesson-series` nav at the top and a `lesson-pager` at the bottom. Cross-link related lessons and add the reverse link on the older page.
12. Tables go inside `.lesson-table-wrap`. Never let a page scroll sideways at 390px.
13. Add the entry at the top of `site/assets/topics.js` (`interactive: true` if it has a sim).
14. **Verify like production**: `npx wrangler dev` (Node 22) plus headless Chrome at 1280 and 390. Check for no console errors, no 4xx, Mermaid SVGs rendered, every preset clicked, downloads returning 200. Never touch secrets or `.env`.

## Checks before replying

- Open the page via a local server (`python -m http.server` in `site/`) when a browser tool is
  available and confirm: no console errors, the diagram renders, widgets respond.
- Every `class="term"` has a `data-def`; links to `../../assets/...` resolve.
- No horizontal scrolling at phone width (about 390px), and the page passes the design doc's
  squint test (§15): the accent shows up only where it means something.
- The library entry exists and its `id` matches `data-topic-id` on the page.
