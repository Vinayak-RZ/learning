# Learner profile: Vinayak

Read this before writing a lesson. It decides **what to assume, which examples to use, and what
to skip**. Source: Vinayak's own docs (`Personal-Website/docs/my documentations`: technical
interests, soul, thoughts, startup journey), summarised October 2026.

## Who is learning

- Third-year B.Tech Electrical Engineering at IIT Roorkee. Co-founder of **Stamped**: AI for plant
  operations across process, quality, planning and maintenance, starting with process and quality.
  Target plants: auto components (forging, heat treatment, machining), steel, cement.
- A strong builder: games in Unity and Godot with hand-written physics, Go/Python/Node backends,
  C/C++ for image processing, Rust, Solidity and DeFi (designed a lending protocol and its
  interest-rate model), a PR to LLVM, and RAG pipelines.
- Learns for momentum on real work, mostly Stamped, and for curiosity. Not for exams.

## How he learns (matches this repo's surface-first default)

- Gets the surface first: what the idea is trying to do, its **critical part**, and why it
  matters. Goes deeper only where the work needs it.
- Reading is his main channel: papers, good technical blogs, generated explainers. Faster than
  video.
- He has to explain hard ideas to non-technical plant owners, so a lesson should leave him able
  to say the core in one plain sentence.
- Practical: "does this need to be this complex?" Cost and simplicity are part of the answer.

## What to assume, and what to define

| Assume (don't over-explain) | Still define in plain words |
|---|---|
| Programming in general, data structures, APIs, git, web basics | Industrial terms: PLC, SCADA, MES, historian, OEE, setpoint, cycle time |
| Basic circuits and EE first-year maths | Control and process terms beyond basic PID |
| How LLMs are used; RAG; basic ML vocabulary | Domain terms in psychology and economics |
| Game loops, physics integration, rendering basics | Any symbol or acronym, every time (Feynman rule) |

When unsure, define it. One plain sentence costs little.

## Where examples should come from (in this order)

1. **His plants:** furnaces and heat treatment, forging presses, die casting (shift-start
   losses), machining lines, steel (power per tonne, yield), cement kilns (stability). Energy per
   good part, scrap, reheats, rejections.
2. **Stamped's product:** ranked actions that the team accepts, adjusts or declines, measured
   against the plant's own baseline. Self-improving loops. Human in the loop.
3. **Things he has built:** game physics and simulation, backend systems, DeFi mechanisms,
   image processing.
4. Everyday analogies when none of the above fits. Keep the one master analogy (Feynman skill).

## Interest map (use to rank "where you'll meet it" and "go deeper")

**Primary, tech (most lessons):**
- **Self-improving systems:** feedback loops, closed-loop optimisation, models that retrain on
  their own results, agent instructions as trainable state.
- **Control systems:** PID and process control, sensing and actuation, control policies beyond
  "repeat the best past run", the gap between control theory and what a shift team can act on.
- **AI in manufacturing and physical AI:** vision and sensor AI, models trained on one plant's
  history, agents that recommend actions with a human deciding, AI whose mistakes hit a machine.
- **Classical industrial systems:** PLC, SCADA, MES, historians, EMS, OEE, bottlenecks,
  maintenance engineering, plant electrical systems (capacity charges, load timing).

**Secondary, tech (depth already, or strong opinions):** LLM inference (prefill and decode, KV
cache), federated learning and distributed inference, distributed systems, language trade-offs
(Go, Rust, Zig, the JVM), low-level design and SOLID, game engines and procedural generation,
DeFi primitives.

**Beyond tech (welcome, less often):** psychology (decisions, motivation, habits, persuasion,
trust in automation), economics (value and pricing, scarcity, unit economics, energy markets,
how AI changes labour), and founder topics (strategy, go-to-market).

## Tone

Direct, plain, a little playful. He likes trade-offs stated clearly, with a real use case, not
rankings or hype. Never pad. Name the honest limits.
