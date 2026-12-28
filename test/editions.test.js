'use strict';
/* Monthly Briefing editions: published once, on time, and never rewritten; and
   the dated comparison table on Home. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const E = require('../tools/build-edition.js');
const whatChanged = require('../tools/what-changed.js');
const ROOT = path.join(__dirname, '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const render = import(pathToFileURL(path.join(ROOT, 'tools', 'render-editions.mjs')));

const pre = { index_month: '2026-11', index_level: 80.95, index_level_exact: 80.947732, index_prior_level: 80.27, index_prior_month: '2026-10', index_year_ago_level: 92.99, meta: { generated: '2026-12-28T16:45:56Z' } };
const award = (pin, day, amount, o) => ({ pin, start_date: day + 'T00:00:00.000', agency_name: 'Transportation', short_title: 'Job ' + pin, selection_method_description: 'Competitive Sealed Bids', contract_amount: String(amount), ...o });
const stage = (unspent, count) => ({ unspent, count });
const plan = { periods: [{ period: '202605', committed: { total: 120e9 } }, { period: '202609', committed: { total: 100e9 }, stages: { all: stage(100e9, 4000), pre: stage(55e9, 3000) }, by_agency: { DDC: [30e9, 1], DOT: [20e9, 1] } }],
  spend: [{ from: '202509', to: '202601', total: 5e9 }, { from: '202601', to: '202605', total: 3e9 }, { from: '202605', to: '202609', total: 2e9 }] };
const awards = [award('A', '2026-11-03', 10e6), award('A', '2026-11-20', 12e6), award('B', '2026-11-30', 4e6, { selection_method_description: 'Renewal' }), award('C', '2026-12-01', 9e6),
  award('D', '2026-11-09', 600e6), award('E', '2025-11-30', 24e6), award('F', '2026-12-23', 1e6, { short_title: 'Roof, call Jane 212-555-0100' })];

test('an edition is due from the 10th, once, and only with its comparisons', () => {
  const never = () => false;
  assert.strictEqual(E.due(pre, '2026-12-09', never).month, undefined);
  assert.strictEqual(E.due(pre, '2026-12-10', never).month, '2026-11');
  assert.match(E.due(pre, '2026-12-10', () => true).why, /already published/);
  assert.strictEqual(E.due({ ...pre, index_year_ago_level: null }, '2026-12-10', never).month, undefined);
});

test('the month counts every award; the year holds out renewals and megaprojects', () => {
  const e = E.compose({ pre, awards, plan }, '2026-12-28'), f = e.figures;
  assert.strictEqual(f.month_count, 3);
  assert.strictEqual(f.month_value, 616e6);
  assert.strictEqual(f.year_value, 12e6);
  assert.strictEqual(f.prior_year_value, 24e6);
  assert.strictEqual(f.coverage_years, 10);
  assert.deepStrictEqual(e.largest.map((r) => r[0]), ['Job D', 'Job A']);
  assert.match(e.lede, /\{80\.9\} for November 2026, up from \{80\.3\}.*down from \{93\.0\}/);
  assert.match(e.sections[1][1], /−50%/);
});

test('every published edition still matches its hash, and an altered one is refused', async () => {
  const R = await render, all = R.load();
  assert.ok(all.length, 'no editions in data/briefings');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ed-'));
  const put = (e) => fs.writeFileSync(path.join(dir, e.month + '.json'), JSON.stringify(e));
  put({ ...all[0], corrections: [{ date: '2027-01-15', text: 'A <b>note</b>.' }] });
  const [noted] = R.load(dir), { html } = R.editionPage(noted);
  assert.match(html, /Correction, <time datetime="2027-01-15">January 15, 2027<\/time>/);
  assert.ok(html.includes('A &lt;b&gt;note&lt;/b&gt;.'));
  put({ ...all[0], figures: { ...all[0].figures, index: 99 } });
  assert.throws(() => R.load(dir), /changed/);
  fs.rmSync(dir, { recursive: true });
});

test('the repository keeps the edition lists empty; the deploy fills them', () => {
  for (const f of ['briefing/index.html', 'sitemap.xml'])
    assert.ok(fs.readFileSync(path.join(ROOT, f), 'utf8').includes('<!-- ci:editions --><!-- /ci:editions -->'), `${f}: run node tools/render-editions.mjs --clean`);
});

test('What changed: two dated weeks, the index and the plan; a missing source drops its row', () => {
  const bid = (pin, d) => ({ pin, start_date: d + 'T00:00:00.000' });
  const html = whatChanged({ pre, awards, plan, solicitations: [bid('X', '2026-12-22'), bid('X', '2026-12-28'), bid('Y', '2026-12-21')] }, globalThis.ci.fmt);
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Contracts awarded \$1\.0+M 1 notice, Dec 22 to 28 None Dec 15 to 21/);
  assert.match(text, /New bids posted 1 Dec 22 to 28 1 Dec 15 to 21/);
  assert.match(text, /The Concrete Index 80\.9 Nov 2026 80\.3 Oct 2026/);
  assert.match(text, /not yet spent \$100(\.0)?B Sep 2026 \$120(\.0)?B May 2026/);
  assert.doesNotMatch(whatChanged({ pre, plan: null, awards: null, solicitations: null }, globalThis.ci.fmt), /awarded|Capital plan/);
  assert.strictEqual(whatChanged({ pre: null }, globalThis.ci.fmt), '');
});

test('titles printed in an edition carry no phone number', () => {
  assert.doesNotMatch(E.records(awards).find((r) => r.day === '2026-12-23').title, /555/);
  for (const [t] of E.compose({ pre: rd('precomputed.json'), awards: rd('awards.json'), plan: rd('plan-history.json') }, '2026-12-28').largest) assert.doesNotMatch(t, /\d{3}[.-]\d{4}|@/);
});
