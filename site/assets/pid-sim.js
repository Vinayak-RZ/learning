/**
 * Shower-temperature PID simulation used by the PID lesson.
 * Water temperature at the shower head lags the valve (pipe delay + mixing lag),
 * which is what makes over-eager control oscillate.
 */
(function (root) {
  const COLD_C = 15;
  const HOT_C = 60;
  const TARGET_C = 38;
  const DT_S = 0.05;
  const DURATION_S = 60;
  const PIPE_DELAY_S = 1.5;
  const MIXING_LAG_S = 2;

  function simulate({ kp, ki, kd }) {
    const steps = Math.round(DURATION_S / DT_S);
    const delaySteps = Math.round(PIPE_DELAY_S / DT_S);
    const valveHistory = new Array(delaySteps).fill(0);
    let temp = COLD_C;
    let integral = 0;
    let prevError = TARGET_C - temp;
    const temps = [];
    const valves = [];

    for (let i = 0; i < steps; i++) {
      const error = TARGET_C - temp;
      const derivative = (error - prevError) / DT_S;
      prevError = error;

      const unclamped = kp * error + ki * (integral + error * DT_S) + kd * derivative;
      const valve = Math.min(1, Math.max(0, unclamped));
      // Only accumulate while the valve can still move, so the sum doesn't run away when it's pinned.
      if (unclamped === valve) integral += error * DT_S;

      valveHistory.push(valve);
      const arrivingValve = valveHistory.shift();
      const incoming = COLD_C + arrivingValve * (HOT_C - COLD_C);
      temp += ((incoming - temp) / MIXING_LAG_S) * DT_S;

      temps.push(temp);
      valves.push(valve);
    }
    return { temps, valves, dt: DT_S, target: TARGET_C, cold: COLD_C, hot: HOT_C };
  }

  const api = { simulate, TARGET_C };
  if (typeof module !== "undefined") module.exports = api;
  else root.PidSim = api;
})(this);
