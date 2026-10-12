# Learning

A workspace for learning any topic quickly with Cursor as the tutor: software, electrical
engineering, AI, manufacturing, psychology, or whatever a project needs right now.

The goal is not long-term study. It is to understand the core of something today, explained
clearly and without jargon, with diagrams, and to go deeper only when I choose to.

## How to use it

Open this folder in Cursor and ask in the chat.

| Say | You get |
|---|---|
| `Teach me how a transformer steps down voltage` | A clear surface explanation: one-sentence summary, an analogy, how it works step by step, a diagram, a real example, where the analogy breaks, and ways to go deeper |
| `Go deeper on the maths` | Only that part, in depth, building on the surface picture |
| `Check me` | You explain it back; the agent points out gaps one at a time |
| `Don't save` | Skip writing the note for this topic |

Each topic is saved as a note in `notes/<area>/<topic>.md`. Open it with **Markdown: Open
Preview** (`Ctrl+Shift+V`) to see the diagrams rendered.

## How it works

- `.cursor/rules/learning.mdc` is always on. It sets the default depth (surface first), the
  answer shape, plain-language rules, and requires a diagram in every explanation.
- `.cursor/skills/feynman-technique/` is the explanation method: mechanism before names, one
  analogy carried through, every new term defined at first use, honest about simplifications.
- Diagrams are Mermaid (text that the markdown preview draws as a chart). No extra tools.
- No external apps or API keys. The coding agent does all the teaching.

## Layout

```
.cursor/rules/learning.mdc       always-on learning behaviour
.cursor/skills/feynman-technique the explanation method
notes/_template.md               shape of a saved topic note
notes/<area>/                    one file per topic
docs/research/                   why the repo is set up this way
```
