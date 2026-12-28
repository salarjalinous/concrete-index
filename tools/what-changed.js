/* The "What changed" table on Home (tools/render-flow.mjs stamps it at deploy).
 *
 * whatChanged({ pre, awards, solicitations, plan }, fmt) returns the section, or
 * '' when no row can be written. Every row sets a reading beside the one before
 * it and prints the dates of both:
 *
 *   award notices  seven days ending the day the files were pulled, one record
 *                  per PIN at its largest amount, renewals included, against
 *                  the seven days before
 *   new bids       solicitations posted in the same two weeks, one per PIN
 *   the index      index_month against the month before it
 *   capital plan   unspent budget in the latest plan against the plan before
 *
 * A row whose source is missing is left out.
 */
'use strict';
const E = require('./build-edition.js');

const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

module.exports = function whatChanged({ pre, awards, solicitations, plan }, fmt) {
  if (!pre || !pre.meta || !pre.meta.generated) return '';
  const end = E.nyDay(pre.meta.generated);
  const weeks = [[addDays(end, -6), end], [addDays(end, -13), addDays(end, -7)]];
  const short = (d) => fmt(d, 'date-utc?').replace(/, \d{4}$/, '');
  const span = ([a, b]) => `${short(a)} to ${a.slice(0, 7) === b.slice(0, 7) ? +b.slice(8) : short(b)}`;
  const planShort = (p) => fmt(p.slice(0, 4) + '-' + p.slice(4), 'ym-short');
  const within = (rows, [a, b]) => rows.filter((r) => r.day >= a && r.day <= b);
  const rows = [];
  if (awards) {
    const [now, was] = weeks.map((w) => within(E.records(awards), w));
    const value = (r) => (r.length ? fmt(r.reduce((t, x) => t + x.amt, 0), 'money') : 'None');
    const when = (r, w) => (r.length ? `${fmt(r.length, 'int')} notice${r.length === 1 ? '' : 's'}, ` : '') + `<span class="chg__n">${span(w)}</span>`;
    rows.push(['Contracts awarded', '/awarded/', value(now), when(now, weeks[0]), value(was), when(was, weeks[1])]);
  }
  if (solicitations) {
    const [now, was] = weeks.map(([a, b]) => new Set(solicitations.map((r, i) => [(r.start_date || '').slice(0, 10), r.pin || r.request_id || i])
      .filter(([d]) => d >= a && d <= b).map(([, k]) => k)).size);
    rows.push(['New bids posted', '/bidding/', now ? fmt(now, 'int') : 'None', span(weeks[0]), was ? fmt(was, 'int') : 'None', span(weeks[1])]);
  }
  if (pre.index_level != null && pre.index_prior_level != null)
    rows.push(['The Concrete Index', '/analysis/', fmt(pre.index_level_exact != null ? pre.index_level_exact : pre.index_level, 'index'), fmt(pre.index_month, 'ym-short'), fmt(pre.index_prior_level, 'index'), fmt(pre.index_prior_month, 'ym-short')]);
  if (plan && plan.periods && plan.periods.length > 1) {
    const [was, now] = plan.periods.slice(-2);
    rows.push(['Capital plan, not yet spent', '/pipeline/', fmt(now.committed.total, 'money'), planShort(now.period), fmt(was.committed.total, 'money'), planShort(was.period)]);
  }
  if (!rows.length) return '';
  const cell = (v, d, cls) => `<td class="num ${cls}"><span class="chg__v">${v}</span> <span class="chg__d">${d}</span></td>`;
  return `
  <section class="lp-sec lp-changes" aria-labelledby="h-changes">
    <div class="sec-head"><h2 id="h-changes">What changed</h2><span class="cap">Data pulled ${fmt(end, 'date-utc?')}</span></div>
    <div class="ci-table-wrap" role="region" tabindex="0" aria-labelledby="h-changes">
      <table class="ci-table chg">
        <thead><tr><th scope="col">Reading</th><th scope="col" class="num">Latest</th><th scope="col" class="num">Before</th></tr></thead>
        <tbody>
${rows.map(([l, href, a, ad, b, bd]) => `          <tr><td><a href="${href}">${l}</a></td>${cell(a, ad, 'chg__now')}${cell(b, bd, 'chg__was')}</tr>`).join('\n')}
        </tbody>
      </table>
    </div>
  </section>
  `;
};
