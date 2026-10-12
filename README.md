# Learning

A personal learning website where Cursor's coding agent is the tutor. Ask about anything
(software, electrical engineering, AI, manufacturing, psychology, whatever a project needs)
and the agent writes an interactive lesson page: the core idea first, in plain words, with
diagrams and things you can play with. Depth only when you ask for it.

No API keys, no servers, no build step, no accounts.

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
docs/research/                      why it's set up this way
```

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
