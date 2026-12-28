/* The Concrete Index · money-flow geometry (PRD 7.2, Concept A). Pure: no DOM,
 * no clock. Runs in the browser (window.CIFlowLayout) and in Node at authoring
 * time (tools/render-flow.mjs), so the static SVG and the live one agree.
 *
 * Encoding, as specified and tested (test/flow.test.js):
 *   thickness  h = D * s, s = H / max(D), one scale for all four lanes
 *   minimum    a nonzero lane under 2px draws at 2px, hatched; label unchanged
 *   scale bar  a round amount drawn at exactly amount * s
 * Nothing here adds the lanes together: max(D) sets the scale, nothing else.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CIFlowLayout = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SCALE_STEPS = [1e9, 2e9, 5e9, 10e9, 20e9, 25e9, 50e9, 100e9, 200e9, 500e9];
  var MIN_PX = 2;

  /* Maximum band thickness: 64px at 720px wide and up, 48px at 390 and
     below, linear in between. */
  function bandMax(viewportW) {
    if (!(viewportW < 720)) return 64;
    if (viewportW <= 390) return 48;
    return Math.round(48 + (viewportW - 390) * (16 / 330));
  }

  function usable(v) { return typeof v === 'number' && isFinite(v) && v > 0; }

  /* Largest round amount at or under a tenth of the largest lane, so the bar
     stays a short reference mark next to its caption. */
  function pickScale(maxD) {
    var best = SCALE_STEPS[0];
    for (var i = 0; i < SCALE_STEPS.length; i++) if (SCALE_STEPS[i] <= maxD / 10) best = SCALE_STEPS[i];
    return best;
  }

  /* lanes: [{ id, value }] in display order. opts: { viewportW, mobile }.
     Returns the geometry the SVG and the tests read. */
  function layout(lanes, opts) {
    opts = opts || {};
    var mode = opts.mobile ? 'mobile' : 'desktop';
    var H = typeof opts.H === 'number' ? opts.H : bandMax(opts.viewportW);
    var vals = lanes.map(function (l) { return usable(l.value) ? l.value : null; });
    var maxD = 0;
    vals.forEach(function (v) { if (v != null && v > maxD) maxD = v; });
    var s = maxD > 0 ? H / maxD : 0;
    var out = lanes.map(function (l, i) {
      var D = vals[i];
      if (D == null) return { id: l.id, value: null, h: 0, exact: 0, hatched: false, missing: true };
      var exact = D * s;
      return {
        id: l.id, value: D, exact: exact,
        h: exact < MIN_PX ? MIN_PX : exact,
        hatched: exact < MIN_PX,
        missing: false
      };
    });
    var scaleAmount = maxD > 0 ? pickScale(maxD) : 0;
    return {
      mode: mode, H: H, s: s, maxD: maxD,
      minPx: MIN_PX, gapPx: 16,
      scale: { amount: scaleAmount, px: scaleAmount * s },
      lanes: out
    };
  }

  /* Split a lane in place: sub-bands of d * s stacked top to bottom, in the
     order given. With exact values the sub-bands tile the lane's exact
     thickness (sum d = D). */
  function splitBands(parts, s) {
    var y = 0;
    return parts.map(function (p) {
      var h = p.value * s, band = { name: p.name, value: p.value, y: y, h: h };
      y += h;
      return band;
    });
  }

  return { MIN_PX: MIN_PX, bandMax: bandMax, pickScale: pickScale, layout: layout, splitBands: splitBands };
}));
