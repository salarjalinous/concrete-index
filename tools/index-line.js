/* The Concrete Index by month as a static line for Home (tools/render-flow.mjs).
 *
 * indexLine(history, pre, fmt) returns the <svg>, or '' when the history does
 * not end on the level and month precomputed.json publishes: the line and the
 * number above it are one series or the line is not drawn.
 *
 * The line is drawn in a 100 by 100 box stretched to the column, with strokes
 * kept at their own width; labels are placed in percent so they stay readable
 * at any size. No style attributes (CSP); colors are classes in home.css.
 */
'use strict';
const HEIGHT = 150, TOP = 12, BASE = 122;

module.exports = function indexLine(history, pre, fmt){
  const months = history && history.months, levels = history && history.levels;
  if(!pre || !months || !levels || months.length < 24 || months.length !== levels.length) return '';
  const n = levels.length, last = n - 1;
  if(months[last] !== pre.index_month || levels[last] !== pre.index_level) return '';
  const max = Math.ceil(Math.max(...levels) / 20) * 20;
  const r = v => Math.round(v * 100) / 100;
  const x = i => r(i / last * 100);
  const y = v => r(BASE - (BASE - TOP) * v / max);
  let peak = 0;
  levels.forEach((v, i) => { if(v > levels[peak]) peak = i; });
  const path = 'M' + levels.map((v, i) => `${x(i)} ${y(v)}`).join('L');
  const label = `The Concrete Index by month, ${fmt(months[0], 'ym-short')} to ${fmt(months[last], 'ym-short')}. ` +
    `Latest ${fmt(pre.index_level_exact != null ? pre.index_level_exact : levels[last], 'index')}, highest ${fmt(levels[peak], 'index')} in ${fmt(months[peak], 'ym-short')}.`;
  const years = [];
  for(let i = 0; i < n; i++) if(/-01$/.test(months[i]) && +months[i].slice(0, 4) % 5 === 0 && x(i) > 4 && x(i) < 96)
    years.push(`<text class="hx-t" x="${x(i)}%" y="${HEIGHT - 8}" text-anchor="middle">${months[i].slice(0, 4)}</text>`);
  return `<svg class="hx" width="100%" height="${HEIGHT}" role="img" aria-label="${label}">` +
    `<svg x="0" y="0" width="100%" height="${HEIGHT}" viewBox="0 0 100 ${HEIGHT}" preserveAspectRatio="none" overflow="visible">` +
    `<path class="hx-base" d="M0 ${BASE}H100"/><path class="hx-ref" d="M0 ${y(100)}H100"/><path class="hx-line" d="${path}"/></svg>` +
    `<text class="hx-t" x="0" y="${y(100) - 6}">2019 = 100</text>` +
    `<circle class="hx-dot" cx="100%" cy="${y(levels[last])}" r="4"/>${years.join('')}</svg>`;
};
