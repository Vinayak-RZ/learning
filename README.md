# Learning

A workspace for learning any topic quickly with Cursor as the tutor: software, electrical
engineering, AI, manufacturing, psychology, or whatever a project needs right now.

The goal is not long-term study. It is to understand the core of something today, well enough
to explain it to someone else, and to go deeper only when I choose to.

## How to use it

Open this folder in Cursor and ask in the chat.

| Say | You get |
|---|---|
| `Teach me how a transformer steps down voltage` | A surface explanation: one-sentence summary, an analogy, how it works, an example, a 30-second script to explain it to others, and a list of ways to go deeper |
| `Go deeper on the maths` | Only that part, in depth, building on the surface picture |
| `Check me` / `Let me explain it back` | The agent listens to your explanation and points out gaps one at a time |
| `Don't save` | Skip writing the note for this topic |

Each topic is saved as a note in `notes/<area>/<topic>.md` so it can be re-read before
explaining it to someone.

## How it works

- `.cursor/rules/learning.mdc` is always on. It sets the default depth (surface first) and the
  answer shape.
- `.cursor/skills/feynman-technique/` is the explanation method: mechanism before names, one
  analogy carried through, every new term defined at first use, honest about simplifications.
- No external apps or API keys. The coding agent does all the teaching.

## Layout

```
.cursor/rules/learning.mdc       always-on learning behaviour
.cursor/skills/feynman-technique the explanation method
notes/_template.md               shape of a saved topic note
notes/<area>/                    one file per topic
docs/research/                   why the repo is set up this way
```
