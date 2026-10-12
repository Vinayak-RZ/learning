// Library catalogue. The agent appends one entry per lesson; newest first.
// A .js file (not .json) so the library works when opened straight from disk.
window.LEARNING_TOPICS = [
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

window.LEARNING_AREAS = {
  software: "Software",
  electrical: "Electrical engineering",
  ai: "AI",
  manufacturing: "Manufacturing",
  psychology: "Psychology",
  other: "Other",
};
