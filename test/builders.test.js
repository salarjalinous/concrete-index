/* test/builders.test.js
 *
 * (A) The pages' own plan code, run in a sandbox on the fixtures, equals
 *     lib/plan-core.js (so the builders do not re-implement the pages).
 * (B) The nightly builders, run on the archived data/*.json, reproduce the
 *     figures already published in precomputed.json and the Checkbook files,
 *     and stay inside their byte budgets. Every expectation is derived from
 *     the files themselves (no snapshot constants), and no test compares two
 *     files written by different nightly jobs: those can disagree between
 *     runs. The cross-file D6 check (contract file vs vendor file) runs in
 *     payments.yml as a warning instead.
 *
 *   node --test test/
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const H = require('./helpers.js');
const P = require('../lib/plan-core.js');
const A = require('../lib/award-core.js');
const C = require('../lib/contract-core.js');
const PH = require('../tools/build-plan-history.js');
const FLOW = require('../tools/build-flow.js');
const CS = require('../tools/build-contract-splits.js');

const plan = H.fixture('plan.sample.json');
const data = f => JSON.parse(H.readRoot('data/' + f));
const SNAP = { R20260622: plan.earlier, R20260716: plan.later };

function planStub(){
  return async (api, params) => {
    if(params['$group']) return Object.keys(SNAP).sort().reverse().map(p => ({ reporting_period: p }));
    const p = /reporting_period='([^']+)'/.exec(params['$where'])[1];
    return JSON.parse(JSON.stringify(SNAP[p]));
  };
}
function pageConsts(src, names){ return names.map(n => H.extractConst(src, n).replace(/^const /, 'var ')).join('\n'); }

test('A1. Funnel fetchPlan (page code) equals lib/plan-core on the fixtures', async () => {
  const src = H.readPage('funnel/index.html');
  const code = [pageConsts(src, ['PLAN_API', 'SNAPSHOTS', 'PHASE_MAP', 'EXCLUDED', 'PHASE_ORDER', 'MONTHS']),
    ...['normPhase', 'phaseRank', 'collapseSnapshot', 'shortPeriod', 'periodLabel', 'fetchPlan'].map(f => H.extractFunction(src, f)),
    'var __run = fetchPlan;'].join('\n');
  const state = { periods: [], snap: {}, spendPeriods: [], pipeline: { total: 0, byAgency: new Map() } };
  const ctx = H.sandbox(code, { globals: { state, getJSON: planStub() } });
  await ctx.__run();
  const pageSet = [...ctx.EXCLUDED].sort();
  const excl = pageSet.includes('land purchase') ? P.EXCLUDED : P.EXCLUDED_LEGACY_D1;
  const a = P.collapseSnapshot(plan.earlier, excl), b = P.collapseSnapshot(plan.later, excl);
  assert.equal(state.spendPeriods.length, 1);
  assert.equal(state.spendPeriods[0].total, P.spendDelta(a, b).total);
  assert.equal(state.pipeline.total, P.committedTotal(b).total);
});

test('A2. Agency fetchVelocityPlan (page code): legacy loop until Patch 2, Funnel rule after', async () => {
  const src = H.readPage('agencies/index.html');
  const code = [pageConsts(src, ['PLAN_API', 'VEL_SNAPSHOTS', 'PHASE_MAP', 'EXCLUDED', 'PHASE_ORDER']),
    ...['normPhase', 'phaseRank', 'collapseSnapVel', 'fetchVelocityPlan'].map(f => H.extractFunction(src, f)),
    'var __run = fetchVelocityPlan;'].join('\n');
  const velState = { periods: [], snap: {}, spendPeriods: [], pipeline: { total: 0, byAgency: new Map() } };
  const ctx = H.sandbox(code, { globals: { velState, getJSON: planStub() } });
  await ctx.__run();
  const pageSet = [...ctx.EXCLUDED];
  const excl = pageSet.includes('land purchase') ? P.EXCLUDED : P.EXCLUDED_LEGACY_D1;
  const a = P.collapseSnapshot(plan.earlier, excl), b = P.collapseSnapshot(plan.later, excl);
  const aligned = P.spendDelta(a, b).total, legacy = P.spendDelta(a, b, { skipExcluded: false }).total;
  assert.notEqual(aligned, legacy, 'fixture separates the two rules');
  const got = velState.spendPeriods[0].total;
  const patched = /if\(rec\.bucket === 'excluded'\) continue;\s*const was = prev\.get\(key\);/.test(H.extractFunction(src, 'fetchVelocityPlan'));
  assert.equal(got, patched ? aligned : legacy);
  if(process.env.STRICT_PAGES) assert.ok(patched, 'Patch 2 not applied');
});

test('B1. plan-history reproduces precomputed Committed on the archived plan file', () => {
  // plan-latest.json and precomputed.json are written by the same archive job;
  // the period label is read from precomputed.json, not pinned.
  const pre = data('precomputed.json'), rows = data('plan-latest.json');
  const period = (pre.meta && pre.meta.committed_period) || 'latest';
  const doc = PH.build([{ period, rows }], { now: new Date('2026-11-20T15:30:00Z') });
  const l = doc.periods[0];
  assert.equal(Math.round(l.committed.total), pre.glimpse.committed);
  assert.equal(Math.round(l.stages.all.unspent), pre.glimpse.committed, 'Pipeline "all active" headline is the same figure');
  assert.equal(Math.round(l.check_filter_first_total), pre.glimpse.committed, 'filter-first and collapse-first agree');
  // D1 measured: the legacy rule is recomputed here from the same rows; it can
  // only add projects (its excluded set is a subset), never remove them.
  const legacy = P.committedTotal(P.collapseSnapshot(rows, P.EXCLUDED_LEGACY_D1));
  const aligned = P.committedTotal(P.collapseSnapshot(rows, P.EXCLUDED));
  assert.equal(l.legacy_d1.committed_count, legacy.count);
  assert.equal(Math.round(l.legacy_d1.committed_total * 100), Math.round(legacy.total * 100));
  assert.equal(Math.round(l.committed.total * 100), Math.round(aligned.total * 100));
  assert.ok(l.legacy_d1.committed_count >= l.committed.count, 'legacy D1 rule reads at least the aligned projects');
  // groups sum to the headline
  const sum = o => Object.values(o).reduce((a, v) => a + v[0], 0);
  for(const g of ['by_agency', 'by_borough', 'by_category']) assert.ok(Math.abs(sum(l[g]) - l.committed.total) < 0.01, g);
  assert.ok(Math.abs(Object.values(doc.latest.agency_detail).reduce((a, x) => a + x.total, 0) - l.committed.total) < 0.01);
  assert.equal(l.rows, rows.length);
  assert.ok(doc.latest.dedup_check.raw_to_collapsed_ratio > 1.2);
  for(const k of ['generated_at', 'stale_after_hours', 'source_as_of']) assert.ok(doc.meta[k] != null, k);
});

test('B2. plan-history stays under 150 KB at ten periods', () => {
  const rows = data('plan-latest.json');
  const ten = Array.from({ length: 10 }, (_, i) => ({ period: String(202301 + i), rows }));
  const s = JSON.stringify(PH.build(ten));
  assert.ok(s.length < 150000, `${s.length} bytes`);
});

test('B3. flow.json reproduces each owning figure and splits sum to the dollar', () => {
  const pre = data('precomputed.json'), vendors = data('checkbook-vendors.json');
  // plan-latest.json is the plan period precomputed.json names; label it the same
  // way the archive job does, so the test follows the live files.
  const ph = PH.build([{ period: (pre.meta && pre.meta.committed_period) || 'latest', rows: data('plan-latest.json') }]);
  const doc = FLOW.build({ precomputed: pre, planHistory: ph, awards: data('awards.json'), vendors, now: new Date('2026-11-20T20:00:00Z') });
  const lane = id => doc.lanes.find(l => l.id === id);
  assert.equal(lane('committed').value, pre.glimpse.committed);
  assert.equal(lane('awarded').value, pre.awarded_ttm.total);
  assert.equal(lane('awarded').qualifier, 'gross');
  // Registered and Paid come from the vendor file (D6 canonical source). Their
  // agreement with contract-search.json is checked in payments.yml, not here.
  let reg = 0, paid = 0;
  for(const k in vendors.vendors){ reg += parseFloat(vendors.vendors[k].registered) || 0; paid += parseFloat(vendors.vendors[k].paid) || 0; }
  assert.equal(lane('registered').value, reg);
  assert.equal(lane('paid').value, paid);
  for(const id of ['committed', 'awarded']){
    const s = lane(id).split_agency;
    assert.equal(s.length, 6); assert.equal(s[5].name, 'All other');
    assert.equal(s.reduce((a, x) => a + x.value, 0), lane(id).value, id);
  }
  assert.equal(lane('committed').split_borough.reduce((a, x) => a + x.value, 0), lane('committed').value);
  assert.equal(lane('registered').split_agency, null);
  assert.equal(lane('registered').split_note, 'No agency split is published for this ledger.');
  assert.deepEqual(doc.meta.notes, []);
  assert.ok(JSON.stringify(doc).length < 20000);
  for(const k of ['generated_at', 'stale_after_hours', 'source_as_of']) assert.ok(doc.meta[k] != null, k);
});

test('B4. contract splits: lossless index, shards hold every curve, aggregates match the pages', () => {
  const src = data('contract-search.json'), vendors = data('checkbook-vendors.json');
  const now = new Date('2026-11-20T20:00:00Z');
  const idx = CS.buildIndex(src.contracts, src.meta, now);
  const s = JSON.stringify(idx);
  assert.ok(s.length < 1200000, `${s.length} bytes`);
  const dec = C.decodeIndex(JSON.parse(s));
  assert.equal(dec.length, src.contracts.length);
  for(let i = 0; i < dec.length; i++){
    const { monthly_cumulative, first_payment_date, last_payment_date, ...rest } = src.contracts[i];
    const { has_curve, ...got } = dec[i];
    assert.deepEqual(got, rest);
    assert.equal(has_curve, Array.isArray(monthly_cumulative) && monthly_cumulative.length ? 1 : 0);
  }
  const shards = CS.buildShards(src.contracts);
  assert.equal(Object.keys(shards).length, 64);
  const curves = src.contracts.filter(c => Array.isArray(c.monthly_cumulative) && c.monthly_cumulative.length);
  for(const c of curves) assert.deepEqual(shards[C.shardOf(c.contract_id)][c.contract_id].monthly_cumulative, c.monthly_cumulative);
  const agg = CS.buildAggregates(src.contracts, vendors, src.meta, now);
  // Contracts page KPI: registered on the D6 current-amount-only rule; paid
  // and the dated count equal the payments.yml meta totals
  assert.equal(agg.contracts_page.registered, agg.reconciliation_d6.registered_current_amount_only);
  assert.equal(agg.contracts_page.paid, src.meta.total_paid_to_date);
  assert.equal(agg.contracts_page.with_dated, src.meta.contracts_with_dated_payments);
  // Agency TILE 1 and Analysis S-curve are the page functions on the full file
  assert.deepEqual(agg.agency_velocity, C.agencyVelocity(src.contracts));
  assert.equal(agg.scurve.sweptTotal, src.contracts.filter(c => c.payments_swept === true).length);
  // D6, within the contract file: current-amount-only plus the original-amount
  // fallback is the old Contracts rule. The vendor-file comparison is a
  // payments.yml warning, because the two files come from different jobs.
  const r = agg.reconciliation_d6;
  let cur = 0, fbN = 0, fb = 0;
  for(const c of src.contracts){ const v = +c.current_amount; if(v > 0) cur += v; else { const o = +c.original_amount; if(o > 0){ fbN++; fb += o; } } }
  assert.equal(r.registered_current_amount_only, cur);
  assert.deepEqual(r.original_amount_fallback, { contracts: fbN, dollars: fb });
  assert.equal(r.registered_contracts_page_rule, r.registered_current_amount_only);
  assert.equal(r.registered_with_original_fallback, r.registered_current_amount_only + r.original_amount_fallback.dollars);
  assert.equal(r.paid_contracts_file, src.meta.total_paid_to_date);
});

test('B5. award-core reproduces the archived precompute', () => {
  const pre = data('precomputed.json'), rows = data('awards.json');
  const g = A.grossTtmFromArchive(rows, pre.meta.generated);
  assert.equal(g.total, pre.awarded_ttm.total);
  assert.equal(g.count, pre.awarded_ttm.count);
  const ix = A.indexFromRows(rows, pre.meta.generated);
  assert.equal(Math.round(ix.value * 100) / 100, pre.index_level);
  assert.equal(ix.month, pre.index_month);
});

test('B5b. index points: same series as the published index, withheld on disagreement', () => {
  const IP = require('../tools/build-index-points.js');
  const pre = data('precomputed.json'), rows = data('awards.json');
  const r = IP.points(pre, rows);
  assert.equal(r.ok, true, r.why);
  // The committed file carries exactly what the builder writes.
  for(const f of IP.FIELDS) if(f in pre) assert.equal(pre[f], r.fields[f], f);
  // Prior is the month before index_month, year-ago twelve months before.
  const back = (ym, n) => { const d = new Date(Date.UTC(+ym.slice(0,4), +ym.slice(5,7) - 1 - n, 1)); return d.toISOString().slice(0,7); };
  assert.equal(r.fields.index_prior_month, back(pre.index_month, 1));
  assert.equal(r.fields.index_year_ago_month, back(pre.index_month, 12));
  // Home's figures from the nightly points print the same as from the live series.
  require('../assets/ci.js'); const fmt = globalThis.ci.fmt;
  const s = A.indexSeriesFromRows(rows, pre.meta.generated), v = s.values, n = v.length;
  assert.equal(fmt(Math.abs(pre.index_level - r.fields.index_prior_level), 'index'), fmt(Math.abs(v[n-1] - v[n-2]), 'index'));
  assert.equal(fmt((pre.index_level / r.fields.index_year_ago_level - 1) * 100, 'pct-signed'), fmt((v[n-1] / v[n-13] - 1) * 100, 'pct-signed'));
  // A precompute the series does not reproduce gets nulls, in place after index_month.
  const bad = IP.points({ ...pre, index_level: pre.index_level + 0.01 }, rows);
  assert.equal(bad.ok, false);
  const out = IP.apply(pre, null);
  assert.deepEqual(Object.keys(out).slice(Object.keys(out).indexOf('index_month') + 1, Object.keys(out).indexOf('index_month') + 5), IP.FIELDS);
  for(const f of IP.FIELDS) assert.equal(out[f], null);
  assert.equal(JSON.stringify(IP.apply(IP.apply(pre, r.fields), r.fields)), JSON.stringify(IP.apply(pre, r.fields)));
});

test('B5c. Home prints the index level Analysis prints (index_level_exact, not the 2-decimal index_level)', () => {
  const Stamp = require('../assets/flow/flow-stamp.js');
  require('../assets/ci.js'); const fmt = globalThis.ci.fmt;
  const pre = data('precomputed.json'), rows = data('awards.json');
  const ix = A.indexFromRows(rows, pre.meta.generated);
  const analysis = ix.value.toFixed(1);                     // analysis.js renderKpis: last.toFixed(1)
  // The nightly file as archive.yml now writes it: both fields from the same raw value.
  const exact = Math.round(ix.value * 1e6) / 1e6;
  const next = { ...pre, index_level_exact: exact };
  assert.equal(Math.round(exact * 100) / 100, pre.index_level);
  assert.equal(Stamp.level(next), exact);
  assert.equal(Stamp.values(next, null, null, fmt).index, analysis);
  // The double rounding this replaces, on a constructed level: 80.9477 -> 80.95 -> "81.0".
  assert.equal(fmt(80.95, 'index'), '81.0');
  assert.equal(Stamp.values({ ...pre, index_level: 80.95, index_level_exact: 80.9477 }, null, null, fmt).index, '80.9');
  // A file written before the field existed falls back to index_level.
  const old = { ...pre }; delete old.index_level_exact;
  assert.equal(Stamp.level(old), pre.index_level);
  assert.equal(Stamp.values(old, null, null, fmt).index, fmt(pre.index_level, 'index'));
  // The hero chips: the nightly points with the exact level print as the live series does.
  const r = require('../tools/build-index-points.js').points(next, rows);
  assert.equal(r.ok, true, r.why);
  const s = A.indexSeriesFromRows(rows, pre.meta.generated), v = s.values, n = v.length;
  assert.equal(fmt(Math.abs(exact - r.fields.index_prior_level), 'index'), fmt(Math.abs(v[n-1] - v[n-2]), 'index'));
  assert.equal(fmt((exact / r.fields.index_year_ago_level - 1) * 100, 'pct-signed'), fmt((v[n-1] / v[n-13] - 1) * 100, 'pct-signed'));
});

test('B6. socrata pager: refuses a short pull and an over-cap count, keeps order rules', async () => {
  const S = require('../lib/socrata.js');
  const rows = Array.from({ length: 25 }, (_, i) => ({ ':id': 'row-' + String(i).padStart(3, '0'), d: String(i % 3), r: String(100 - i) }));
  const fake = (served, count) => async url => {
    const u = new URL(url);
    if(u.searchParams.get('$select').startsWith('count(')) return { ok: true, json: async () => [{ n: String(count) }] };
    assert.equal(u.searchParams.get('$order'), ':id');
    const off = +u.searchParams.get('$offset'), lim = +u.searchParams.get('$limit');
    return { ok: true, json: async () => served.slice(off, off + lim).map(x => ({ ...x })) };
  };
  const ok = await S.pagedPull({ dataset: 'x', select: 'd,r', cap: 100, pageSize: 10, fetchImpl: fake(rows, 25), sort: 'd DESC,r', attempts: 1 });
  assert.equal(ok.rows.length, 25);
  assert.ok(ok.rows.every(r => !(':id' in r)));
  assert.equal(ok.rows[0].d, '2');
  await assert.rejects(S.pagedPull({ dataset: 'x', select: 'd', cap: 100, pageSize: 10, fetchImpl: fake(rows.slice(0, 20), 25), attempts: 1 }), /refusing to write a partial file/);
  await assert.rejects(S.pagedPull({ dataset: 'x', select: 'd', cap: 24, pageSize: 10, fetchImpl: fake(rows, 25), attempts: 1 }), /exceeds the cap/);
  await assert.rejects(S.pagedPull({ dataset: 'x', select: 'd', cap: 100, pageSize: 10, fetchImpl: fake([...rows.slice(0, 10), ...rows.slice(0, 15)], 25), attempts: 1 }), /refusing/);
});

test('B7. awards.json re-sorted from :id order is byte-identical to the archived file', () => {
  const S = require('../lib/socrata.js');
  const { socrataStyle } = require('../tools/socrata-pull.js');
  const raw = H.readRoot('data/awards.json');
  const rows = JSON.parse(raw).map((r, i) => ({ ...r, ':id': 'row-' + String((i * 7919) % 100003).padStart(6, '0') }));
  rows.sort((a, b) => a[':id'] < b[':id'] ? -1 : 1);
  rows.sort(S.makeComparator('start_date DESC,request_id'));
  for(const r of rows) delete r[':id'];
  assert.equal(socrataStyle(rows), raw);
});

/* ---------- pages reading the nightly plan and contract files ---------- */
test('C1. Funnel reads the same state from plan-history as from the live rows', async () => {
  const src = H.readPage('funnel/index.html');
  const names = ['normPhase', 'phaseRank', 'collapseSnapshot', 'shortPeriod', 'periodLabel', 'fetchPlan', 'planFromHistory', 'loadPlan'];
  const code = [pageConsts(src, ['PLAN_API', 'SNAPSHOTS', 'PHASE_MAP', 'EXCLUDED', 'PHASE_ORDER', 'MONTHS']),
    ...names.map(f => H.extractFunction(src, f)), 'var __run = loadPlan;'].join('\n');
  const history = PH.build(Object.keys(SNAP).map(period => ({ period, rows: SNAP[period] })));
  const run = async planHistory => {
    const state = { periods: [], snap: {}, spendPeriods: [], pipeline: { total: 0, byAgency: new Map() } };
    await H.sandbox(code, { globals: { state, getJSON: planStub(), ci: { planHistory } } }).__run();
    const map = m => Object.fromEntries([...m].sort());
    return JSON.parse(JSON.stringify({ periods: state.periods, total: state.pipeline.total, by: map(state.pipeline.byAgency),
      spend: state.spendPeriods.map(s => [s.label, s.total, map(s.byAgency)]) }));
  };
  const live = await run(async () => { throw new Error('stale'); });
  assert.ok(live.total > 0);
  assert.deepEqual(await run(async () => history), live);
});

test('C2. plan-history is refused when stale or behind the live plan, and stands when only the live check fails', async () => {
  require('../assets/ci.js');
  const real = globalThis.fetch;
  const ask = async (age, live) => {
    delete require.cache[require.resolve('../assets/ci.js')]; require('../assets/ci.js'); // clears the per-page memo
    const doc = { meta: { generated_at: new Date(Date.now() - age * 36e5).toISOString(), stale_after_hours: 48 }, latest: { period: '202609' } };
    globalThis.fetch = async u => {
      if(String(u).startsWith('/data/')) return { ok: true, status: 200, json: async () => doc };
      if(live === null) throw new Error('down');
      return { ok: true, status: 200, json: async () => [{ reporting_period: live }] };
    };
    return globalThis.ci.planHistory().then(() => 'used', e => e.message);
  };
  try {
    assert.equal(await ask(1, '202609'), 'used');
    assert.match(await ask(1, '202701'), /behind/);
    assert.match(await ask(49, '202609'), /stale/);
    assert.equal(await ask(1, null), 'used');
  } finally { globalThis.fetch = real; }
});

test('C3. ci.fetch retries once on a network error, 429, or 5xx, and not on a 404', async () => {
  require('../assets/ci.js');
  const real = globalThis.fetch;
  const run = async first => {
    let n = 0;
    globalThis.fetch = async () => { if(n++ === 0){ if(first === 0) throw new Error('net'); return { status: first }; } return { status: 200 }; };
    return [(await globalThis.ci.fetch('/x')).status, n];
  };
  try {
    for(const s of [0, 429, 503]) assert.deepEqual(await run(s), [200, 2], String(s));
    assert.deepEqual(await run(404), [404, 1]);
  } finally { globalThis.fetch = real; }
});

test('C4. ci.contractIndex and ci.contractCurve return the source contracts', async () => {
  require('../assets/ci.js');
  const src = data('contract-search.json'), real = globalThis.fetch;
  const idx = CS.buildIndex(src.contracts, src.meta, new Date()), shards = CS.buildShards(src.contracts);
  globalThis.fetch = async u => ({ ok: true, status: 200, json: async () => /contract-index/.test(u) ? idx : shards[u.slice(-7, -5)] });
  try {
    const got = await globalThis.ci.contractIndex();
    assert.equal(got.meta.generated, src.meta.generated);
    assert.equal(got.meta.generated_at, undefined, 'staleness is judged on the Checkbook pull');
    assert.deepEqual(got.contracts, C.decodeIndex(idx));
    for(const c of src.contracts.filter(c => (c.monthly_cumulative || []).length).slice(0, 80))
      assert.deepEqual(await globalThis.ci.contractCurve(c.contract_id), c.monthly_cumulative);
  } finally { globalThis.fetch = real; }
});

test('C5. a payment median needs eight contracts that reached the mark', () => {
  const mk = (n, reached) => Array.from({ length: n }, (_, i) => ({ agency: 'X', payments_swept: true, first_payment_lag_days: 10, days_to_50pct_paid: i < reached ? 100 : null }));
  assert.deepEqual(C.agencyVelocity(mk(9, 7)), [{ agency: 'X', n: 9, medLag: 10, med50: null, n50: 7 }]);
  assert.equal(C.agencyVelocity(mk(9, 8))[0].med50, 100);
  assert.equal(C.med50ByName(mk(9, 7)).get('X'), null);
});
