/* The Concrete Index · Home text values from the nightly files. Pure. The
 * authoring script (tools/render-flow.mjs) writes these into the served HTML
 * so the hero, the tape, and the source dates are complete without
 * JavaScript; home.js computes the same map at load from the same files and
 * replaces a value only when it differs.
 *
 *   CIFlowStamp.values(pc, cbMeta, model, fmt) -> { key: text }
 *   CIFlowStamp.level(pc) -> the index level to print
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CIFlowStamp = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var CAP = 'A single number for how much new construction work the City is putting out, measured against its 2019 pace. Renewals and $500M megaprojects are stripped out so the reading tracks fresh demand.';

  function addMonths(ym, n) {   // '2026-10', -11 -> '2025-11'
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + '-' + String(m + 1).padStart(2, '0');
  }

  /* The level a page prints to one decimal. index_level carries two decimals
     (tools/build-index-points.js matches it exactly), and printing that rounds
     twice: 80.9477 -> 80.95 -> "81.0" where Analysis shows "80.9". The nightly
     file also carries index_level_exact; files written before it fall back. */
  function level(pc) {
    if (!pc) return null;
    var x = pc.index_level_exact;
    if (x != null && isFinite(+x)) return +x;
    return pc.index_level != null ? +pc.index_level : null;
  }

  /* The sentence that stands in for a step's figure sentence when its lane has
     no figure (index.html .step__miss; home.css hides the .step__ok after it). */
  var CHECKBOOK_OLD = function (l) { return 'The last Checkbook NYC file, from ' + l.lastFile + ', is too old to show'; };
  var MISS = {
    committed: function () { return 'The capital plan figure did not load in this build.'; },
    awarded: function () { return 'The twelve-month award total did not load in this build.'; },
    registered: function (l) { return (l.missingWhy === 'old' ? CHECKBOOK_OLD(l) : 'Checkbook NYC contracts did not load in this build') + ', so the registered amount is not shown.'; },
    paid: function (l) { return (l.missingWhy === 'old' ? CHECKBOOK_OLD(l) : 'Checkbook payments did not load in this build') + ', so the amount paid to date is not shown.'; }
  };
  var NONE = 'not in this build';

  function values(pc, cbMeta, model, fmt) {
    var v = {}, meta = (pc && pc.meta) || {}, g = (pc && pc.glimpse) || {};
    var day = function (s) { return s ? fmt(String(s).slice(0, 10), 'date-utc?') : ''; };
    // Without the nightly file the page keeps what was stamped into it.
    if (pc) {
      var month = pc.index_month ? fmt(pc.index_month, 'month-long') : '';
      if (level(pc) != null) v.index = fmt(level(pc), 'index');
      v['index-cap'] = CAP + (month ? ' As of ' + month + '.' : '');
      v['index-window'] = pc.index_month ? 'Trailing twelve months, ' + fmt(addMonths(pc.index_month, -11), 'ym-short') + '–' + fmt(pc.index_month, 'ym-short') : '';
      if (month) v['series-asof'] = month.toUpperCase();
      if (meta.generated) v['series-updated'] = day(meta.generated).toUpperCase();
      if (g.open_solicitations != null) v.sol = fmt(g.open_solicitations, 'int-compact');
      v['sol-cap'] = 'Construction notices still open for bids · Bidding';
      if (g.committed != null) v['month-pipe'] = fmt(g.committed, 'money');
      v['month-pipe-cap'] = 'Committed, unspent, ' + (meta.committed_period ? fmt(String(meta.committed_period), 'period-long?') + ' plan' : 'latest plan');
      v['src-awards'] = meta.generated ? 'as of ' + day(meta.generated) : NONE;
      v['src-plan'] = meta.committed_period ? fmt(String(meta.committed_period), 'period-long?') + ' plan' : (meta.generated ? 'file of ' + day(meta.generated) : NONE);
      v['src-sol'] = meta.generated ? 'file of ' + day(meta.generated) : NONE;
    }
    (model ? model.lanes : []).forEach(function (l) {
      v['flow-' + l.id] = l.missing ? '–' : fmt(l.value, 'money');
      v['flow-' + l.id + '-miss'] = l.missing ? MISS[l.id](l) : '';
    });
    v['src-cbk'] = cbMeta && cbMeta.as_of ? 'as of ' + day(cbMeta.as_of) : NONE;
    return v;
  }

  return { values: values, level: level, CAP: CAP, addMonths: addMonths };
}));
