#!/usr/bin/env node
/* tools/build-edition.js  (Node 20)
 *
 * Publishes the monthly Briefing edition: data/briefings/<YYYY-MM>.json, for the
 * month the index stands on. archive.yml runs it nightly; it writes nothing
 * before the 10th of the following month, so late City Record notices are in,
 * and nothing when the edition already exists. A published edition is never
 * rewritten: figures and sentences are both stored, with a SHA-256 over them,
 * and tools/render-editions.mjs refuses to publish one that has changed.
 *
 * To correct an edition, leave its figures alone and add a dated note to its
 * "corrections" list: {"date":"2027-01-15","text":"..."}. Notes sit outside the
 * hash and print above the text.
 *
 *   node tools/build-edition.js [--data data] [--now 2026-12-28T12:00:00Z]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const A = require('../lib/award-core.js');
require('../assets/ci.js');
const ci = globalThis.ci, fmt = ci.fmt;

const PUBLISH_DAY = 10;
const NAMES = { DPR: 'Parks and Recreation', DDC: 'the Department of Design and Construction', DOT: 'the Department of Transportation', DEP: 'the Department of Environmental Protection',
  EDC: 'the Economic Development Corporation', HHC: 'NYC Health + Hospitals', DCAS: 'the Department of Citywide Administrative Services', DSNY: 'the Department of Sanitation', HPD: 'the Department of Housing Preservation and Development' };
const agency = (name) => NAMES[name] || NAMES[ci.agencyCode(name)] || name;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const monthLong = (ym) => new Date(ym + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLong = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const planLong = (p) => monthLong(p.slice(0, 4) + '-' + p.slice(4));
const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const nyDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(now));
const sum = (a) => a.reduce((t, r) => t + r.amt, 0);
const plural = (n, one) => `${fmt(n, 'int')} ${one}${n === 1 ? '' : 's'}`;

/* One record per PIN at its largest amount, the rule of lib/award-core.js, keeping the title. */
function records(rows) {
  const by = new Map();
  rows.forEach((r, i) => {
    const amt = parseFloat(r.contract_amount);
    if (!(amt > 0)) return;
    const pin = r.pin || '_np_' + i, prev = by.get(pin);
    if (!prev || amt > prev.amt) by.set(pin, { amt, day: (r.start_date || '').slice(0, 10), agency: r.agency_name || '', title: ci.scrubContact(String(r.short_title || '').replace(/\s+/g, ' ').trim()), renewal: A.isContinuation(r.selection_method_description) });
  });
  return [...by.values()].filter((r) => r.day);
}

/* Is there an edition to publish? Returns { month } or { why }. */
function due(pre, today, exists) {
  const month = pre && pre.index_month;
  if (!month) return { why: 'precomputed.json has no index month' };
  if (pre.index_prior_level == null || pre.index_year_ago_level == null) return { why: 'the index comparisons are missing' };
  if (exists(month)) return { why: `${month} is already published` };
  const opens = shiftMonth(month, 1) + '-' + String(PUBLISH_DAY).padStart(2, '0');
  return today >= opens ? { month } : { why: `${month} opens for publication on ${opens}` };
}

function compose({ pre, awards, plan }, today) {
  const month = pre.index_month, end = shiftMonth(month, 1) + '-01', start = month + '-01';
  const y1 = shiftMonth(month, -11) + '-01', y2 = shiftMonth(month, -23) + '-01';
  const all = records(awards);
  const inMonth = all.filter((r) => r.day >= start && r.day < end);
  const fresh = all.filter((r) => !r.renewal && r.amt < A.MEGA);
  const year = fresh.filter((r) => r.day >= y1 && r.day < end), before = fresh.filter((r) => r.day >= y2 && r.day < y1);
  if (!inMonth.length || !before.length) throw new Error(`no awards in ${month} or in the year before last`);
  const last = plan.periods[plan.periods.length - 1], spent = plan.spend.slice(-3).reduce((t, s) => t + s.total, 0);
  const open = last.stages.all, early = last.stages.pre.unspent / open.unspent * 100;
  const topPlan = Object.entries(last.by_agency).sort((a, b) => b[1][0] - a[1][0])[0];
  const byAgency = new Map();
  year.forEach((r) => byAgency.set(r.agency, (byAgency.get(r.agency) || 0) + r.amt));
  const topBuyer = [...byAgency].sort((a, b) => b[1] - a[1])[0];
  const renewals = inMonth.filter((r) => r.renewal);
  const level = pre.index_level_exact != null ? pre.index_level_exact : pre.index_level;
  const delta = (sum(year) - sum(before)) / sum(before) * 100;
  const than = (now, was) => (fmt(now, 'index') === fmt(was, 'index') ? 'level with' : now > was ? 'up from' : 'down from');
  const f = {
    index: level, index_prior: pre.index_prior_level, index_year_ago: pre.index_year_ago_level,
    month_value: Math.round(sum(inMonth)), month_count: inMonth.length,
    year_value: Math.round(sum(year)), year_count: year.length, prior_year_value: Math.round(sum(before)),
    pipeline: Math.round(open.unspent), pipeline_projects: open.count, spent_year: Math.round(spent), coverage_years: open.unspent / spent,
  };
  const name = monthLong(month), n = (s) => `{${s}}`;
  return {
    month, published: today,
    sources: { awards_through: all.reduce((m, r) => (r.day > m ? r.day : m), ''), plan_period: last.period },
    figures: f,
    title: `NYC public construction demand, ${name}`,
    lede: `The Concrete Index stood at ${n(fmt(level, 'index'))} for ${name}, ${than(level, f.index_prior)} ${n(fmt(f.index_prior, 'index'))} the month before and ${than(level, f.index_year_ago)} ${n(fmt(f.index_year_ago, 'index'))} a year earlier. The 2019 average is 100.`,
    tape: [
      ['The Concrete Index', fmt(level, 'index'), '2019 = 100'],
      ['New work awarded, twelve months', fmt(f.year_value, 'money'), `Through ${name}`],
      ['Open pipeline', fmt(f.pipeline, 'money'), `${planLong(last.period)} capital plan`],
      ['Backlog coverage', f.coverage_years.toFixed(1) + ' yrs', 'Open pipeline over a year of capital-plan spending'],
    ],
    sections: [
      [`Awards in ${name}`, `Agencies published ${n(plural(f.month_count, 'construction award'))} worth ${n(fmt(f.month_value, 'money'))} in the City Record during ${name}. ` +
        (renewals.length ? `${n(plural(renewals.length, 'notice'))} of those, ${n(fmt(sum(renewals), 'money'))}, renewed or extended a contract already in place.` : 'None of them renewed or extended a contract already in place.')],
      ['The year in new work', `New construction and construction-services awards came to ${n(fmt(f.year_value, 'money'))} across ${n(plural(f.year_count, 'contract'))} in the twelve months through ${name}, ${n((delta >= 0 ? '+' : '−') + fmt(Math.abs(delta), 'pct-abs'))} against the twelve months before. This total holds out renewals, extensions and single awards of $500M and up. ` +
        `${cap(agency(topBuyer[0]))} bought the most, ${n(fmt(topBuyer[1] / sum(year) * 100, 'pct-abs'))} of the value.`],
      ['The pipeline behind it', `The City's ${planLong(last.period)} capital plan holds ${n(fmt(f.pipeline, 'money'))} not yet spent on ${n(plural(f.pipeline_projects, 'open project'))}. ${n(fmt(early, 'pct-abs'))} of it sits with projects that have not reached construction. ${cap(agency(topPlan[0]))} holds the largest share, ${n(fmt(topPlan[1][0], 'money'))}.`],
      ['The pace of spending', `Capital-plan spending on matched projects came to ${n(fmt(spent, 'money'))} between the ${planLong(plan.spend.at(-3).from)} and ${planLong(last.period)} plans. At that pace the open pipeline is ${n(f.coverage_years.toFixed(1) + ' years')} of work. This is a reading of the whole City market and describes no single firm.`],
    ],
    largest: inMonth.filter((r) => !r.renewal).sort((a, b) => b.amt - a.amt || a.title.localeCompare(b.title)).slice(0, 5).map((r) => [r.title, r.agency, r.amt]),
  };
}

/* The hash covers everything a reader sees except the corrections list. */
function seal(edition) {
  const { sha256, corrections, ...frozen } = edition;
  return crypto.createHash('sha256').update(JSON.stringify(frozen)).digest('hex');
}

if (require.main === module) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const dir = arg('--data', path.join(__dirname, '..', 'data')), out = path.join(dir, 'briefings');
  const rd = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const pre = rd('precomputed.json'), today = nyDay(arg('--now', new Date().toISOString()));
  const file = (m) => path.join(out, m + '.json');
  const d = due(pre, today, (m) => fs.existsSync(file(m)));
  if (!d.month) { console.log(`edition: nothing to publish (${d.why})`); process.exit(0); }
  const e = compose({ pre, awards: rd('awards.json'), plan: rd('plan-history.json') }, today);
  fs.mkdirSync(out, { recursive: true });
  // 'wx' fails rather than overwrite, whatever due() was told.
  fs.writeFileSync(file(d.month), JSON.stringify({ ...e, sha256: seal(e), corrections: [] }, null, 1) + '\n', { flag: 'wx' });
  console.log(`edition: published ${d.month}`);
}

module.exports = { due, compose, seal, records, monthLong, dayLong, planLong, shiftMonth, nyDay };
