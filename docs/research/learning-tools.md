# Open-source AI learning tools: what was considered

Researched 2026-10-13. The question: which open-source projects should this repo use?

**In one sentence:** every full learning app found runs its own AI model calls and so needs its
own API key; this repo instead has the coding agent write interactive lesson pages into a small
static website, so nothing extra is needed.

## Two kinds of tool

- **An app** is a website you run on your own machine. To generate lessons it sends your request
  to an AI model, so it needs a key for a paid model service (an "API key" — the password that
  lets a program use that service and bills you for it) or a local model install.
- **A skill** is a markdown file of instructions. The coding agent in Cursor reads it and
  behaves accordingly. The agent is the AI, so there is no second bill and no second key.

## Requirements that decided it

1. No separate API key or model setup. The coding agent does the teaching.
2. Learning for interest, self-improvement and a startup — not mainly exams. No spaced
   repetition, curricula or scored tests.
3. Surface understanding first, explained clearly without jargon. Depth only on request.
4. Shown as a learning-focused website with diagrams and interactive pieces, not plain
   markdown files.

## Apps considered (rejected: need their own API key or local model)

| Project | What it does |
|---|---|
| [OpenMAIC](https://github.com/THU-MAIC/OpenMAIC) | Turns a topic or PDF into a classroom with slides, quizzes, simulations and AI teacher voices. Needs Node, PostgreSQL and a model key. Its exported HTML comes out of that generation pipeline, and its agent skill only drives the OpenMAIC server. |
| [DeepTutor](https://github.com/HKUDS/DeepTutor) | Tutor grounded in your own documents, with question bank and practice. |
| [Open Notebook](https://github.com/lfnovo/open-notebook) | Open-source NotebookLM: chat with sources, generate podcasts. |
| [OpenTutor](https://github.com/zijinz456/OpenTutor) | Notes, flashcards, quizzes and knowledge graph from your materials. |

## Tutor skills considered

| Skill | Decision |
|---|---|
| Feynman technique (already installed) | **Used** for how to explain. The repo rule stops it at the simple levels by default. |
| [agent-tutor](https://github.com/Mohamed-El-Sharqawy/agent-tutor) | Rejected. Built around study plans and 1–90 day review schedules. |
| [ai-tutor](https://github.com/carlosceja27/ai-tutor) | Rejected. Withholds answers to force recall; suited to exam prep. |

## Websites considered

Markdown-to-website tools ([Quartz](https://github.com/jackyzha0/quartz),
[Docsify](https://github.com/docsifyjs/docsify), VitePress, Material for MkDocs — the last is in
maintenance mode since Nov 2025) display notes nicely but aren't designed for learning.

Skills where a coding agent writes an interactive HTML lesson are the right category:

| Project | Strength | Reuse |
|---|---|---|
| [codebase-to-course](https://github.com/zarazhangrui/codebase-to-course) (~5.7k stars) | Best design ideas: mostly visual screens, glossary tooltips on every term, animated flows, quizzes about applying an idea | Ideas only — the repo has no license, so its code can't be copied |
| [paper-to-course](https://github.com/ZeroxZhang/paper-to-course) (Apache 2.0) | Rich components: click-through derivations, toggles, flow animations | Not used — its files appear derived from the unlicensed repo above |
| [StudyForge](https://github.com/zeta-loop/studyforge) (MIT) | Single-file courses with quizzes, reveals, saved progress | Not used — exam-oriented (sections + scored final exam) |

**Decision:** a small site written for this repo (`site/`), borrowing those ideas but not their
code, with a `learn-page` skill that tells the agent how to build each lesson. Mermaid
(MIT, v12.1.0) is bundled locally so diagrams work offline.
