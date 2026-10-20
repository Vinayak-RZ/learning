// Base rates and alarm precision: the arithmetic behind the lesson's widget.
(function () {
  function counts(n, prev, sens, fpr) {
    const pos = n * prev, neg = n - pos, tp = pos * sens, fn = pos - tp, fp = neg * fpr, tn = neg - fp;
    return { pos, neg, tp, fn, fp, tn, precision: tp + fp > 0 ? tp / (tp + fp) : 0, npv: tn + fn > 0 ? tn / (tn + fn) : 1 };
  }
  const precision = (prev, sens, fpr) => counts(1, prev, sens, fpr).precision;
  // log slider 0..100 <-> prevalence 0.001..0.5
  const PMIN = 0.001, PMAX = 0.5;
  const toPrev = (v) => PMIN * Math.pow(PMAX / PMIN, v / 100);
  const fromPrev = (p) => (100 * Math.log(p / PMIN)) / Math.log(PMAX / PMIN);
  window.BaseRateSim = { counts, precision, toPrev, fromPrev, PMIN, PMAX };
})();
