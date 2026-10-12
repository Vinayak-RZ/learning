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

## New topic

1. Pick the area: `software`, `electrical`, `ai`, `manufacturing`, `psychology`, `other`.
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
  claims about it, and describe the result in words in a `.readout` element.
- **Where you'll meet it**: concrete real cases; prefer ones relevant to building products.
- **Where the picture breaks**: 1–3 honest limits of the analogy.
- **Think it through**: 1–3 situations where the user applies the idea. Every option's
  `data-why` explains the reasoning, right or wrong. These are for insight, not scoring.
- **Go deeper**: 2–4 specific directions as copyable prompts.
- Aim for a page someone can read in 5–8 minutes.

## "Go deeper on …" requests

Append a section before the `deep-dives` marker:

```html
<details class="deep-dive" open>
  <summary>Deep dive: {{aspect}}</summary>
  <div> … </div>
</details>
```

Go deep only on the named aspect, building on the surface picture already on the page — don't
re-explain the surface. Introduce maths in words first, define every symbol, and include
a diagram or widget where it helps. Remove that item from the "Go deeper" list.

## Checks before replying

- Open the page via a local server (`python -m http.server` in `site/`) when a browser tool is
  available and confirm: no console errors, the diagram renders, widgets respond.
- Every `class="term"` has a `data-def`; links to `../../assets/...` resolve.
- The library entry exists and its `id` matches `data-topic-id` on the page.
