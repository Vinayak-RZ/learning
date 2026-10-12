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

1. Read `docs/learner-profile.md`. Pick the area: `software`, `electrical`, `ai`,
   `manufacturing`, `psychology`, `economics`, `other`.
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
- **Where you'll meet it**: concrete real cases. Prefer the profile's order: his plants
  (furnaces, forging, die casting, steel, cement), then Stamped, then things he has built.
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

## Checks before replying

- Open the page via a local server (`python -m http.server` in `site/`) when a browser tool is
  available and confirm: no console errors, the diagram renders, widgets respond.
- Every `class="term"` has a `data-def`; links to `../../assets/...` resolve.
- No horizontal scrolling at phone width (about 390px), and the page passes the design doc's
  squint test (§15): the accent shows up only where it means something.
- The library entry exists and its `id` matches `data-topic-id` on the page.
