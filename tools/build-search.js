#!/usr/bin/env node
/* tools/build-search.js  (Node 20)
 *
 * Writes data/search.json, the list the site-wide search reads, from the nightly
 * files already in data/. deploy.yml runs it on every publish, so the list is
 * as fresh as the data beside it; the file is not committed. Locally:
 *
 *   node tools/build-search.js [--data data] [--out data/search.json]
 *
 * Rows are arrays to keep the download small. Contact details that appear in a
 * contract's scope field are removed here, as on the Contracts page.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('../lib/plan-core.js');
const { scopeText } = require('../assets/pages/contracts.js');

const clean = (s) => String(s == null ? '' : s).replace(/[\x00-\x1F\x7F]/g, ' ').replace(/\s+/g, ' ').trim();
// The Contractors page's rule for treating two spellings as one name.
const normName = (s) => clean(s).toUpperCase().replace(/[.,]/g, '').replace(/[;:&/\\'"`\-\s]+$/, '').trim().replace(/\s+/g, ' ');

function contractors(awards, aliases) {
  const parent = new Map();
  for (const g of aliases) for (const v of g.variants || []) parent.set(normName(v), g.parent);
  const firms = new Map();
  for (const r of awards) {
    const name = clean(r.vendor_name), key = normName(name);
    if (!key || !(parseFloat(r.contract_amount) > 0)) continue;
    const id = parent.get(key) || key;
    const f = firms.get(id) || { parent: parent.get(key), n: 0, names: new Map() };
    f.n++; f.names.set(name, (f.names.get(name) || 0) + 1);
    firms.set(id, f);
  }
  return [...firms.values()].map((f) => {
    const names = [...f.names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((x) => x[0]);
    const label = f.parent || names[0];
    const other = [...new Map(names.map((x) => [normName(x), x])).values()].filter((x) => normName(x) !== normName(label));
    return other.length ? [label, f.n, other.join(' | ')] : [label, f.n];
  }).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function projects(plan) {
  const out = [];
  for (const [key, r] of P.collapseSnapshot(plan)) {
    if (r.bucket === 'excluded' || r.bucket === 'Close-out') continue;
    out.push([key.slice(key.indexOf('|') + 1), clean(r.name), r.agency, r.bucket, Math.max(r.budget - r.spend, 0)]);
  }
  return out.sort((a, b) => b[4] - a[4] || String(a[0]).localeCompare(String(b[0]))).map((r) => r.slice(0, 4));
}

function contracts(index) {
  const at = Object.fromEntries(index.fields.map((f, i) => [f, i]));
  return index.rows.map((r) => [r[at.contract_id], clean(r[at.vendor]), clean(scopeText({ purpose: r[at.purpose] })), index.dicts.agency[r[at.agency]] || '', r[at.pin] || '', r[at.current_amount] || r[at.original_amount] || 0])
    .sort((a, b) => b[5] - a[5] || a[0].localeCompare(b[0])).map((r) => r.slice(0, 5));
}

// Notices still open on the build day. The page drops any that close later.
function bids(rows, today) {
  const seen = new Set(), day = 86400000, now = Date.parse(today);
  // The Bidding page's rule: a date years out is a placeholder. A standing
  // qualification list keeps it, a one-time bid keeps it for a year.
  const placeholder = (r) => Date.parse(r.due_date.slice(0, 10)) - now > 5 * 365 * day;
  const dead = (r) => placeholder(r) && !/qualif/i.test(r.selection_method_description || '') && now - Date.parse(r.start_date) > 365 * day;
  return rows.filter((r) => (r.due_date || '').slice(0, 10) >= today && !dead(r))
    .sort((a, b) => a.due_date.localeCompare(b.due_date) || b.start_date.localeCompare(a.start_date))
    .filter((r) => { const k = r.pin || r.request_id; if (seen.has(k)) return false; seen.add(k); return true; })
    .map((r) => [clean(r.short_title), clean(r.agency_name), placeholder(r) ? '' : r.due_date.slice(0, 10), clean(r.pin)]);
}

function build(dir, today) {
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  return {
    contractors: contractors(read('awards.json'), read('vendor-aliases.json')),
    contracts: contracts(read('contract-index.json')),
    projects: projects(read('plan-latest.json')),
    bids: bids(read('solicitations.json'), today)
  };
}
module.exports = { build, contractors, contracts, projects, bids };

if (require.main === module) {
  const opt = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
  const dir = opt('--data', path.join(__dirname, '..', 'data')), out = opt('--out', path.join(dir, 'search.json'));
  const d = build(dir, new Date().toISOString().slice(0, 10));
  for (const k of ['contractors', 'contracts', 'projects']) if (!d[k].length) throw new Error('build-search: no ' + k);
  fs.writeFileSync(out, JSON.stringify(d));
  console.log('search: ' + Object.entries(d).map(([k, v]) => v.length + ' ' + k).join(', ') + ', ' + Math.round(fs.statSync(out).size / 1024) + ' KB');
}
