'use strict';
/* Money-flow sign-off checklist (PRD 7.2), on today's data files. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'assets', 'ci.js'));
const fmt = globalThis.ci.fmt;
const L = require(path.join(ROOT, 'assets', 'flow', 'flow-layout.js'));
const S = require(path.join(ROOT, 'assets', 'flow', 'flow-svg.js'));
const D = require(path.join(ROOT, 'assets', 'flow', 'flow-data.js'));
const B = require(path.join(ROOT, 'tools', 'build-flow.js'));
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const pc = rd('precomputed.json'), cb = rd('checkbook-vendors.json');
const NOW = Date.parse(cb.meta.generated);

function setup(opts) {
  const doc = D.fromSources(pc, cb);
  const model = D.model(doc, fmt, NOW);
  const lay = L.layout(model.lanes.map((l) => ({ id: l.id, value: l.value })), opts);
  return { doc, model, lay };
}

test('fallback lanes equal the nightly builder and the owning sums', () => {
  const { doc } = setup({ viewportW: 1280 });
  const built = B.build({ precomputed: pc, planHistory: null, awards: rd('awards.json'), vendors: cb });
  built.lanes.forEach((l, i) => assert.strictEqual(doc.lanes[i].value, l.value, l.id));
  assert.strictEqual(doc.lanes[0].value, pc.glimpse.committed);
  assert.strictEqual(doc.lanes[1].value, pc.awarded_ttm.total);
});

for (const [w, mobile] of [[1280, false], [390, true]]) {
  test(`encoding at ${w}px`, () => {
    const { lay, model } = setup({ viewportW: w, mobile });
    assert.strictEqual(lay.H, w >= 720 ? 64 : 48);
    // thickness ratio = dollar ratio within 0.5px, except hatched lanes
    const ok = lay.lanes.filter((g) => !g.hatched && !g.missing);
    for (const a of ok) for (const b of ok) assert.ok(Math.abs(a.h / b.h - a.value / b.value) * b.h < 0.5);
    lay.lanes.forEach((g) => { if (g.hatched) assert.strictEqual(g.h, 2); });
    // scale bar = amount * s
    assert.ok(Math.abs(lay.scale.px - lay.scale.amount * lay.s) < 1e-9);
    // dots = round(D/U) (min 1), within the cap, smallest ladder step
    const n = lay.lanes.reduce((a, g) => a + g.dots, 0);
    lay.lanes.forEach((g) => assert.strictEqual(g.dots, Math.max(1, Math.round(g.value / lay.U))));
    assert.ok(n <= lay.cap);
    const i = L.LADDER.indexOf(lay.U);
    if (i > 0) assert.ok(model.lanes.reduce((a, l) => a + L.dotCount(l.value, L.LADDER[i - 1]), 0) > lay.cap);
    // on each track, wrapping included, no dot sits on the one ahead of it
    lay.lanes.forEach((g, k) => {
      const s = L.dotSeeds(k, g.dots, g.h), by = {};
      s.fx.forEach((x, j) => { assert.ok(x >= 0 && x < 1 && s.y[j] > 0 && s.y[j] < g.h); (by[s.y[j]] = by[s.y[j]] || []).push(x); });
      Object.values(by).filter((a) => a.length > 1).forEach((a) => a.forEach((x, j) =>
        assert.ok((j ? x - a[j - 1] : x + 1 - a.at(-1)) > 0.02, `${g.id}: dots too close`)));
    });
    // dots drawn in the static SVG = dots encoded, and the motion can be paused
    const html = S.figure(model, lay, fmt);
    assert.strictEqual((html.match(/<circle /g) || []).length, n);
    assert.ok(/<button[^>]*flow__pause/.test(html));
  });
}

test('the history line ends on the published index, or is not drawn', () => {
  const line = require(path.join(ROOT, 'tools', 'index-line.js'));
  const P = require(path.join(ROOT, 'tools', 'build-index-points.js'));
  const rows = rd('awards.json');
  if (!P.points(pc, rows).ok) return;   // the nightly build withholds it too
  const h = P.history(pc, rows);
  assert.strictEqual(h.levels.at(-1), pc.index_level);
  assert.strictEqual(h.months.at(-1), pc.index_month);
  const svg = line(h, pc, fmt);
  assert.ok(svg.includes('Latest ' + fmt(pc.index_level_exact, 'index')));
  assert.ok(!/style=|NaN|undefined/.test(svg));
  assert.strictEqual(line(h, { ...pc, index_level: pc.index_level + 0.01 }, fmt), '');
  assert.strictEqual(line(null, pc, fmt), '');
});

test('splits sum to the lane to the dollar; lanes without a split carry the notice', () => {
  const built = B.build({ precomputed: pc, planHistory: null, awards: rd('awards.json'), vendors: cb });
  for (const l of built.lanes) if (l.split_agency) assert.strictEqual(l.split_agency.reduce((a, p) => a + p.value, 0), l.value);
  const doc = D.fromSources(pc, cb);
  doc.lanes[1].split_agency = built.lanes[1].split_agency;
  const m = D.model(doc, fmt, NOW);
  assert.ok(m.lanes[1].split);
  assert.strictEqual(m.lanes[2].splitNote, D.NO_SPLIT);
  assert.strictEqual(m.lanes[3].splitNote, D.NO_SPLIT);
});

test('copy rules on the drawing', () => {
  const { model, lay } = setup({ viewportW: 1280 });
  const html = S.figure(model, lay, fmt);
  // definition panels quote the methodology verbatim and are checked there
  const text = html.replace(/<div class="flow-def__panel">[\s\S]*?<\/div>/g, ' ').replace(/<[^>]+>/g, ' ');
  assert.ok(text.includes(D.DISCLAIMER));
  assert.ok(/Gross ·/.test(text) && /Cumulative paid/.test(text));
  assert.ok(!/\b(total|sum|conversion|of which|lost)\b/i.test(text.replace(D.DISCLAIMER, '')), 'no total or conversion wording');
  assert.ok(!/—/.test(html));
  assert.ok(!/\sstyle=/.test(html));
});

test('a dropped Checkbook file shows an en dash and no band', () => {
  const doc = D.fromSources(pc, cb);
  const m = D.model(doc, fmt, NOW + 15 * 864e5);
  assert.ok(m.lanes[2].missing && m.lanes[3].missing);
  const lay = L.layout(m.lanes.map((l) => ({ id: l.id, value: l.missing ? null : l.value })), { viewportW: 1280 });
  const html = S.figure(m, lay, fmt);
  assert.ok(/Not in this build · last file Dec \d+, 2026/.test(html));
  assert.ok(!html.split('id="lane-paid"')[1].split('</li>')[0].includes('class="flow-band'));
});

test('a lane with no figure gets a whole sentence, never a dash mid-sentence', () => {
  const St = require(path.join(ROOT, 'assets', 'flow', 'flow-stamp.js'));
  const dropped = St.values(pc, cb.meta, D.model(D.fromSources(pc, cb), fmt, NOW + 15 * 864e5), fmt);
  assert.match(dropped['flow-paid-miss'], /^The last Checkbook NYC file, from Dec \d+, 2026, is too old to show, so the amount paid to date is not shown\.$/);
  const absent = St.values(pc, null, D.model(D.fromSources(pc, null), fmt, NOW), fmt);
  assert.strictEqual(absent['flow-paid-miss'], 'Checkbook payments did not load in this build, so the amount paid to date is not shown.');
  assert.strictEqual(absent['src-cbk'], 'not in this build');
  const fresh = St.values(pc, cb.meta, D.model(D.fromSources(pc, cb), fmt, NOW), fmt);
  ['committed', 'awarded', 'registered', 'paid'].forEach((id) => assert.strictEqual(fresh['flow-' + id + '-miss'], '', id));
  Object.keys(absent).forEach((k) => assert.ok(!/–/.test(absent[k]) || k.indexOf('flow-') === 0 || k === 'index-window', k));
});

test('a live award date reads "through", a build date "as of"', () => {
  const doc = D.fromSources(pc, cb);
  assert.strictEqual(D.model(doc, fmt, NOW).lanes[1].asOfWord, 'as of');
  doc.lanes[1].as_of = '2026-11-30'; doc.lanes[1].as_of_basis = 'record';
  const m = D.model(doc, fmt, NOW);
  const lay = L.layout(m.lanes.map((l) => ({ id: l.id, value: l.value })), { viewportW: 1280 });
  const html = S.figure(m, lay, fmt);
  assert.match(html.split('id="lane-awarded"')[1].split('</li>')[0], /through Nov 30, 2026/);
  assert.match(html.split('id="lane-registered"')[1].split('</li>')[0], /as of Dec \d+, 2026/);
});
