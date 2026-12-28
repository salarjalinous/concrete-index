'use strict';
/* The Bidding register: filters combine, and the deadline groups split the
   shown rows exactly, so the group counts add up to the count above the list. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'pages', 'bidding.js'), 'utf8');
const cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };
const code = cut('const state =', 'function stripHtml') + cut('const WT_LEXICON', '// Borough derivation') +
  cut('function startOfDay', '// The API filter keeps') + cut('const TYPES', 'function rowHtml');
const ctx = vm.createContext({ Date });
vm.runInContext(code + ';this.S = state; this.filtered = filtered; this.GROUPS = GROUPS; this.wt = wtClassify;', ctx);

const at = (n) => { const d = new Date(); d.setHours(14, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
const row = (o) => ({ title: 'Untitled', agency: 'Parks and Recreation', cat: 'hard', method: 'Competitive Sealed Bids', pin: '', desc: '',
  borough: 'Queens', tags: [], standing: false, noDeadline: false, due: at(3), posted: at(-30), ...o });
const rows = [
  row({ title: 'Closed this morning', due: at(-1) }), row({ due: at(0) }), row({ due: at(7) }), row({ due: at(8) }), row({ due: at(21), borough: 'Bronx' }),
  row({ due: at(22), cat: 'rel' }), row({ title: 'Roof replacement', tags: ['roofing'], due: at(400), posted: at(-6) }),
  row({ standing: true, due: at(30000), posted: at(-7) }), row({ noDeadline: true, due: at(30000), agency: 'Transportation' })
];
const show = (f) => { Object.assign(ctx.S, { rows, scope: '', agency: '', trade: '', boro: '', fresh: false, q: '' }, f); return ctx.filtered(); };

test('every shown row is in exactly one deadline group', () => {
  for (const f of [{}, { boro: 'Queens' }, { fresh: true }, { scope: 'hard' }]) {
    const shown = show(f);
    for (const r of shown) assert.strictEqual(ctx.GROUPS.filter(([, t]) => t(r)).length, 1);
    assert.strictEqual(ctx.GROUPS.reduce((n, [, t]) => n + shown.filter(t).length, 0), shown.length);
  }
  assert.deepStrictEqual(Array.from(ctx.GROUPS, ([, t]) => show({}).filter(t).length), [3, 2, 2, 2]);
});

test('filters combine, and search reads the trade', () => {
  assert.strictEqual(show({}).length, rows.length);
  assert.strictEqual(show({ q: 'roofing' }).length, 1);
  assert.strictEqual(show({ trade: 'roofing', boro: 'Bronx' }).length, 0);
  assert.strictEqual(show({ agency: 'Transportation' }).length, 1);
  assert.strictEqual(show({ scope: 'rel' }).length, 1);
});

test('"posted in the last 7 days" is seven calendar days ending today', () => {
  assert.deepStrictEqual(Array.from(show({ fresh: true }), (r) => r.title), ['Roof replacement']);
});

test('rows without a deadline come last', () => {
  assert.deepStrictEqual(Array.from(show({}).slice(-2), (r) => r.standing || r.noDeadline), [true, true]);
});
