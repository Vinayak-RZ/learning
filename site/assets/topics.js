// Library catalogue. The agent appends one entry per lesson; newest first.
// A .js file (not .json) so the library works when opened straight from disk.
window.LEARNING_TOPICS = [
  {
    id: "manufacturing/always-on-plant-agent",
    title: "The always-on plant agent",
    area: "manufacturing",
    summary: "The agent wakes on a real event, checkpoints, and stores the pause when a person must decide.",
    tags: ["agents", "runtime", "plant"],
    learned: "2026-10-17",
    interactive: false,
  },
  {
    id: "manufacturing/four-products-one-plant",
    title: "Four products on one plant",
    area: "manufacturing",
    summary: "Process, quality, planning and maintenance install alone. Shared doors feed only what is installed.",
    tags: ["products", "plant", "agents"],
    learned: "2026-10-17",
    interactive: false,
  },
  {
    id: "ai/contextual-bandits-accept-decline",
    title: "Contextual bandits for accept/decline loops: log why, not just yes",
    area: "ai",
    summary: "Operator accept/decline is bandit feedback, not labels. Log propensities so IPS can judge a new policy, treat declines and adjusted actions as biased hints, and explore only inside the safe action set.",
    tags: ["bandits", "off-policy evaluation", "human feedback", "heat treatment"],
    learned: "2026-10-16",
    interactive: true,
  },
  {
    id: "manufacturing/multivariate-spc",
    title: "Multivariate SPC: watching the shape, not just the numbers",
    area: "manufacturing",
    summary: "Hotelling T², PCA with T² and SPE, and contribution plots: catching tag combinations that every one-tag chart waves through. Part 2 of the SPC learning set.",
    tags: ["spc", "process monitoring", "pca", "root cause"],
    learned: "2026-10-16",
    interactive: true,
  },
  {
    id: "manufacturing/statistical-process-control",
    title: "Statistical process control: hearing the process's own voice",
    area: "manufacturing",
    summary: "Common vs special cause, control limits vs spec limits, Shewhart, run rules, EWMA and CUSUM, ARL, capability and the autocorrelation trap. Part 1 of the SPC learning set.",
    tags: ["spc", "quality", "control charts", "heat treatment"],
    learned: "2026-10-16",
    interactive: true,
  },
  {
    id: "ai/conformal-prediction-under-drift",
    title: "Conformal prediction under drift: error bars that keep their promise",
    area: "ai",
    summary: "Why a soft sensor's 90% interval quietly stops covering when the plant drifts, and how online methods like ACI, sliding calibration and a coverage gate keep the promise.",
    tags: ["uncertainty", "soft sensors", "alarms", "manufacturing"],
    learned: "2026-10-15",
    interactive: true,
  },
  {
    id: "manufacturing/evidence-grounded-rca-agents",
    title: "Root-cause agents that only rank what the data proves",
    area: "manufacturing",
    summary: "Deterministic, regime-matched statistics say what moved and which way; an LLM only ranks which fault explains it, with 'normal' always allowed.",
    tags: ["process monitoring", "ai agents", "root cause", "spc"],
    learned: "2026-10-15",
    interactive: true,
  },
  {
    id: "electrical/pid-controller",
    title: "How a PID controller keeps things steady",
    area: "electrical",
    summary: "Holding something at a target by reacting to how far off it is now, how long it's been off, and where it's heading.",
    tags: ["control", "manufacturing", "embedded"],
    learned: "2026-10-13",
    interactive: true,
  },
];

// Each area maps to a design-system category class (docs/cobalt-ui-design-system.md §05.5).
// Category 1 is the accent, so tech areas start at category 2; non-tech areas stay neutral.
window.LEARNING_AREAS = {
  software:      { label: "Software",               cat: "ops-cat-3" },
  electrical:    { label: "Electrical engineering", cat: "ops-cat-2" },
  ai:            { label: "AI",                     cat: "ops-cat-5" },
  manufacturing: { label: "Manufacturing",          cat: "ops-cat-4" },
  psychology:    { label: "Psychology",             cat: "" },
  economics:     { label: "Economics",              cat: "" },
  other:         { label: "Other",                  cat: "" },
};
