'use strict';
/* Which registered contracts a contractor's page lists: the same name under the
   site's rules, or a spelling confirmed by hand, and never a resemblance. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'pages', 'contractors.js'), 'utf8');
const fn = (name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name); return src.slice(i, src.indexOf('\n}\n', i) + 2); };
const ctx = vm.createContext({ alias: { variantToParent: new Map() } });
vm.runInContext(['normName', 'firmContracts'].map(fn).join('\n') + '\n' + src.match(/^function firmKey.*$/m)[0] + ';this.go = firmContracts; this.norm = normName;', ctx);
const data = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
for (const g of data('vendor-aliases.json')) for (const v of g.variants) ctx.alias.variantToParent.set(ctx.norm(v), g.parent);
const c = (vendor, contract_id, registration_date) => ({ vendor, contract_id, registration_date });
const ids = (list, key) => Array.from(ctx.go(list, key), (x) => x.contract_id);

test('case, spacing and punctuation do not separate a firm from its contracts', () => {
  assert.deepStrictEqual(ids([c('ACME  CONTRACTING, INC.', 'A', '2024-01-01'), c('Acme Contracting Inc', 'B', '2025-01-01')], 'Acme Contracting, Inc'), ['B', 'A']);
});
test('a similar name is not the same firm', () => {
  const list = ['Acme Contracting of NY Inc', 'Acme Contracting Corp', 'Acme', 'Acme Contracting Inc JV'].map((v, i) => c(v, String(i), '2024-01-01'));
  assert.deepStrictEqual(ids(list, 'Acme Contracting Inc'), []);
});
test('hand-confirmed spellings join under the parent, by either name', () => {
  const g = data('vendor-aliases.json').find((x) => x.variants.length > 2);
  const list = [c(g.parent, 'P', '2025-01-01'), c(g.variants[1], 'V', '2024-01-01'), c('Someone Else', 'X', '2024-01-01')];
  assert.deepStrictEqual(ids(list, g.parent), ['P', 'V']);
});
test('on the real files, a shared PIN and a shared name agree', () => {
  const idx = data('contract-index.json'), at = (f) => idx.fields.indexOf(f), key = (n) => ctx.norm(ctx.alias.variantToParent.get(ctx.norm(n)) || n);
  const byPin = new Map(idx.rows.map((r) => [r[at('pin')], r[at('vendor')]]));
  const pairs = data('awards.json').filter((a) => a.pin && a.pin.length >= 8 && byPin.has(a.pin));
  const same = pairs.filter((a) => key(a.vendor_name) === key(byPin.get(a.pin))).length;
  assert.ok(pairs.length > 500 && same / pairs.length > 0.9, `${same} of ${pairs.length}`);
});

test("a joint venture's own name comes from its award notice", () => {
  vm.runInContext(fn('noticeNames') + ';this.names = noticeNames;', ctx);
  assert.strictEqual(ctx.names([{ pin: 'P1', vendor: 'Inter Laperuta JV' }, { pin: '', vendor: 'X' }]).get('P1'), 'Inter Laperuta JV');
});
test('exported text cannot run as a spreadsheet formula; numbers are untouched', () => {
  const ci = fs.readFileSync(path.join(__dirname, '..', 'assets', 'ci.js'), 'utf8'), bid = fs.readFileSync(path.join(__dirname, '..', 'assets', 'pages', 'bidding.js'), 'utf8');
  const cell = vm.runInNewContext('(' + ci.match(/function csvCell[^\n]*/)[0] + ')'), cellB = vm.runInNewContext('(' + bid.match(/function csvCell[\s\S]*?\n[^\n]*/)[0] + ')');
  assert.strictEqual(cell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.strictEqual(cellB('@SUM(A1)'), '"\'@SUM(A1)"');
  for (const v of ['-12', '+3%', '-$1,200', -12, 5]) assert.strictEqual(cell(v), /,/.test(v) ? `"${v}"` : String(v));
});
