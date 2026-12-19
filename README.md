# Learning

A personal learning website where Cursor's coding agent is the tutor. Ask about anything
(software, electrical engineering, AI, manufacturing, psychology, whatever a project needs)
and the agent writes an interactive lesson page: the core idea first, in plain words, with
diagrams and things you can play with. Depth only when you ask for it.

Every lesson is built to be used, not just read. You change a setting and watch the chart
answer, click through a mechanism one step at a time, work a small example by hand, run the
matching Python script, and try questions that explain the reasoning behind each answer.

No API keys, no servers, no build step, no accounts.

**Live site:** <https://learning.vinayak.stamped.work>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/library-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/library-light.png">
  <img alt="The learning library: 39 lessons, summary counts, area tabs and search" src="docs/images/library-light.png" width="100%">
</picture>

*The library. It counts the lessons, how many you have marked as understood, and how many have a
simulation. Area tabs and search narrow the list.*

## How lessons teach interactively

Most lessons follow the same pattern: a simulation you can play with, the mechanism step by step,
a worked example, practice you can run, questions to think through, and a glossary. Here is each
part as it looks on the site.

### Simulations with presets

Each simulation starts from a few named presets, so you can see the main cases in one click and
then move the sliders yourself. The chart, the status word and the numbers update together, and a
short "what the presets show" note says what to notice.

<img alt="PID lesson simulation: the shower, with the 'Add future' preset selected" src="docs/images/sim-pid-shower.png" width="760">

*PID control as a shower. With the "Add future" preset, the water reaches 38 °C after 6.3 s with
almost no overshoot. The other presets stall, overshoot, or swing forever.*

<img alt="MPC lesson simulation comparing PI and MPC on a furnace zone" src="docs/images/sim-mpc-furnace.png" width="760">

*PI versus MPC on a made-up furnace zone, with a tight 853 °C limit. MPC looks ahead and stays
under the limit; PI goes above it for 17 minutes. Sliders change the horizon, the move penalty,
the limit and the model.*

<img alt="Multivariate SPC simulation: the box versus the ellipse, correlation break preset" src="docs/images/sim-spc-ellipse.png" width="760">

*Multivariate SPC. In the "Correlation break" preset, each tag stays inside its own limits, so the
box catches 9 of 30 faulty points, while the ellipse, which knows the usual correlation, catches
all 30.*

### Click-through steps and diagrams

"How it works" is revealed one step at a time, so you follow the mechanism before the names pile
up. Diagrams show the same idea as a picture, and every technical word has a hover tooltip.

<table>
  <tr>
    <td width="50%" valign="top"><img alt="MPC lesson: How it works, shown up to step 4 of 7" src="docs/images/steps-mechanism.png" width="100%"></td>
    <td width="50%" valign="top"><img alt="MPC lesson diagrams: one minute of the loop, and where MPC sits between the plant optimiser and PID loops" src="docs/images/diagram-mpc-loop.png" width="100%"></td>
  </tr>
  <tr>
    <td valign="top">The MPC mechanism at step 4 of 7: measure how the zone responds, look ahead, score each plan, respect the hard limits. "Next step" reveals the rest.</td>
    <td valign="top">Diagrams from the same lesson: what happens in one minute of the MPC loop, and where MPC sits between a slower plant optimiser and the fast PID loops.</td>
  </tr>
</table>

### Worked examples and practice you can run

A worked example does one small case by hand, with the numbers written out. The practice set then
gives you tasks to try first. Each task has a reveal, so you can check your own answer, and a
downloadable Python script prints the same numbers as the page.

<table>
  <tr>
    <td width="50%" valign="top"><img alt="MPC lesson worked example: solve one tiny MPC on paper" src="docs/images/worked-example-mpc.png" width="100%"></td>
    <td width="50%" valign="top"><img alt="MPC lesson practice set with a downloadable Python script, its output table, and two task answers revealed" src="docs/images/practice-python.png" width="100%"></td>
  </tr>
  <tr>
    <td valign="top">A tiny MPC solved on paper: the model, the predictions, the cost, the best move, and a table of how the move penalty and the heater cap change the answer.</td>
    <td valign="top">The practice set. Download the script, run it, and compare with the output printed on the page. Two of the task answers are opened here.</td>
  </tr>
</table>

### Think-it-through cards and glossary

"Think it through" gives short situations to decide on. You pick an answer, and the card explains
why, including why the other choices are tempting. The glossary lists every word the lesson
introduced, in one plain sentence each.

<table>
  <tr>
    <td width="50%" valign="top"><img alt="MPC lesson: Think it through, with the first question answered and the explanation shown" src="docs/images/think-it-through.png" width="100%"></td>
    <td width="50%" valign="top"><img alt="MPC lesson glossary: words introduced here, with plain meanings" src="docs/images/glossary.png" width="100%"></td>
  </tr>
  <tr>
    <td valign="top">One card answered: should a fast gas-flow loop swap PID for MPC? The explanation says why PID stays.</td>
    <td valign="top">The glossary at the end of the MPC lesson.</td>
  </tr>
</table>

## A gallery of lesson simulations

The same few interactive patterns show up across the library, each shaped to its topic: lobes,
curves, scatter plots, safe regions, budgets and state machines. Every one of these starts from
named presets and updates as you change the settings.

<table>
  <tr>
    <td width="33%" valign="top"><img alt="CNC chatter stability lobes, with the stability marker" src="docs/images/gallery-chatter-lobes.png" width="100%"></td>
    <td width="33%" valign="top"><img alt="Furnace digital twin: heat-up curve, innovation trace and timing KPIs" src="docs/images/gallery-furnace-twin.png" width="100%"></td>
    <td width="33%" valign="top"><img alt="CNC circle test on a ballbar plot, with 10 µm X backlash" src="docs/images/gallery-cnc-circle.png" width="100%"></td>
  </tr>
  <tr>
    <td align="center" valign="top"><sub>Chatter stability lobes</sub></td>
    <td align="center" valign="top"><sub>Furnace digital twin</sub></td>
    <td align="center" valign="top"><sub>CNC circle test</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="Causal inference scatter: fitted slope versus the true effect" src="docs/images/gallery-causal-scatter.png" width="100%"></td>
    <td width="33%" valign="top"><img alt="Counterfactual calculator: sliders and the safe envelope" src="docs/images/gallery-counterfactual.png" width="100%"></td>
    <td width="33%" valign="top"><img alt="Counting pipeline: presets, counts and the two-zone state machine" src="docs/images/gallery-counting-zones.png" width="100%"></td>
  </tr>
  <tr>
    <td align="center" valign="top"><sub>Causal inference scatter</sub></td>
    <td align="center" valign="top"><sub>Counterfactual calculator</sub></td>
    <td align="center" valign="top"><sub>Counting across two zones</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img alt="Conformal prediction under drift: coverage and bar width over time" src="docs/images/gallery-conformal-drift.png" width="100%"></td>
    <td width="33%" valign="top"><img alt="E-graph growth: e-classes over rounds under different rules" src="docs/images/gallery-egraph-growth.png" width="100%"></td>
    <td width="33%" valign="top"><img alt="Multi-stream RTSP pipelines: decode load, CPU share and buffer RAM" src="docs/images/gallery-rtsp-decode.png" width="100%"></td>
  </tr>
  <tr>
    <td align="center" valign="top"><sub>Conformal bands under drift</sub></td>
    <td align="center" valign="top"><sub>E-graph growth by rules</sub></td>
    <td align="center" valign="top"><sub>Multi-camera decode budget</sub></td>
  </tr>
</table>

### Light, dark and phone

The site follows the Cobalt UI design system and has a light and a dark theme. On a phone the
layout stacks, and the areas move to a bar at the bottom.

<p>
  <img alt="The library on a phone in dark mode" src="docs/images/mobile-library-dark.png" width="300">
  <img alt="The PID shower simulation on a phone in dark mode" src="docs/images/mobile-lesson-pid-dark.png" width="300">
</p>

*The library and the PID simulation at phone width, in dark mode.*

## Use it

1. **Ask in Cursor** (with this folder open):

   | Say | You get |
   |---|---|
   | `Teach me how a transformer steps down voltage` | A new lesson page in the library |
   | `Go deeper on the transformer lesson: the maths` | A deep-dive section added to that page |
   | `Check me on PID controllers` | You explain it back; the agent points out gaps |

2. **Read it**: double-click `site/index.html`. It opens in your browser, offline.

Every lesson page has:

- a one-sentence core idea and one analogy to hold onto
- step-by-step "how it works" you click through
- at least one diagram, and an interactive simulation when it helps
- hover tooltips that explain every technical word
- real-world examples, and where the analogy stops being true
- "think it through" situations that explain the reasoning behind every answer
- "go deeper" prompts you copy back into Cursor
- an "I've got the core of this" marker, saved in your browser

## How it's built

```
.cursor/rules/learning.mdc          always on: surface first, plain words, lessons go to the site
.cursor/skills/feynman-technique/   how to explain (mechanism before names, honest analogies)
.cursor/skills/learn-page/          how to build a lesson page, plus the page template
site/index.html                     the library: counts, area tabs, search
site/assets/ui.css                  design-system tokens and components
site/assets/lesson.css, lesson.js   lesson-page pieces and behaviour
site/assets/vendor/                 Mermaid and the Geist fonts, bundled so it all works offline
site/assets/topics.js               the list of lessons the library shows
site/topics/<area>/<slug>.html      one lesson per topic
docs/learner-profile.md             background and interest map, used only for topic suggestions
docs/cobalt-ui-design-system.md     the design system the site follows
docs/images/                        screenshots used in this README
docs/research/                      why it's set up this way
```

The explaining follows the **Feynman technique** (`.cursor/skills/feynman-technique/`):
mechanism before names, one analogy to hold onto, every term defined at first use, and honesty
about where the picture breaks. Lessons lead with the surface: the core idea in plain words
first, and more depth only when you ask.

The look comes from the **Cobalt UI** design system (`docs/cobalt-ui-design-system.md`): warm
neutral surfaces, one cobalt accent for whatever needs your attention, copper as the second
data colour, and status always shown as a word, not colour alone.

## Deploy

Live at <https://learning.vinayak.stamped.work>, served as a static-assets Cloudflare Worker
(`wrangler.jsonc` points it at `site/`).

Every push or merged pull request on `main` deploys automatically through
`.github/workflows/deploy.yml`. It reads the
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets. You can also run it
by hand from the Actions tab.

To deploy from your machine instead, fill `.env` from `.env.example`, then in PowerShell:

```powershell
Get-Content .env | % { if ($_ -match '^([^#=]+)=(.*)$') { Set-Item "env:$($matches[1])" $matches[2] } }
npx wrangler@latest deploy
```

Cloudflare serves lessons at clean URLs (`/topics/electrical/pid-controller`), and `.html`
links redirect there automatically.
