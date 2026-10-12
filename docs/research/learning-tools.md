# Open-source AI learning tools: what was considered

Researched 2026-10-13. The question: which open-source projects should this repo use?

**In one sentence:** every full learning app found runs its own AI model calls and so needs its
own API key; this repo instead uses instruction files that the coding agent itself follows, so
nothing extra is needed.

## Two kinds of tool

- **An app** is a website you run on your own machine. To generate lessons it sends your request
  to an AI model, so it needs a key for a paid model service (an "API key" — the password that
  lets a program use that service and bills you for it) or a local model install.
- **A skill** is a markdown file of instructions. The coding agent in Cursor reads it and
  behaves accordingly. The agent is the AI, so there is no second bill and no second key.

## Requirements that decided it

1. No separate API key or model setup. The coding agent does the teaching.
2. Learn now, not long-term: no spaced-repetition schedules or curricula.
3. Surface understanding first, explained clearly without jargon and with diagrams. Depth only
   on request.

## Apps considered (rejected: need their own API key or local model)

| Project | What it does |
|---|---|
| [OpenMAIC](https://github.com/THU-MAIC/OpenMAIC) | Turns a topic or PDF into a classroom with slides, quizzes, simulations and AI teacher voices. Needs Node, PostgreSQL and a model key. Its agent skill only drives the OpenMAIC server, so it needs the key too. |
| [DeepTutor](https://github.com/HKUDS/DeepTutor) | Tutor grounded in your own documents, with question bank and practice. |
| [Open Notebook](https://github.com/lfnovo/open-notebook) | Open-source NotebookLM: chat with sources, generate podcasts. |
| [OpenTutor](https://github.com/zijinz456/OpenTutor) | Notes, flashcards, quizzes and knowledge graph from your materials. |

## Skills considered

| Skill | Decision |
|---|---|
| Feynman technique (already installed) | **Used.** Explains mechanism before names, with levels from simple to expert. The repo rule stops it at the simple levels by default. |
| [agent-tutor](https://github.com/Mohamed-El-Sharqawy/agent-tutor) | Rejected. Built around study plans and 1–90 day review schedules — long-term learning. |
| [ai-tutor](https://github.com/carlosceja27/ai-tutor) | Rejected. Withholds answers to force recall; useful for exam prep, slower for "explain it to me now". The Feynman skill's coach mode covers checking understanding. |
