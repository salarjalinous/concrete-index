'use strict';
/* The site search list: built from the nightly files, one entry per firm, project
   and notice, with no contact details and no closed bids. */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const S = require('../tools/build-search.js');

test('spellings of one firm share an entry; the joined names stay searchable', () => {
  const r = (vendor_name, contract_amount = '5') => ({ vendor_name, contract_amount });
  const got = S.contractors([r('Acme, Inc.'), r('ACME INC'), r('Acme Builders'), r('Solo LLC'), r('Zero Co', '0')], [{ parent: 'Acme', variants: ['ACME INC', 'ACME BUILDERS'] }]);
  assert.deepStrictEqual(got.map((x) => x.slice(0, 2)), [['Acme', 3], ['Solo LLC', 1]]);
  assert.match(got[0][2], /Acme Builders/);
});

test('bids: closed and abandoned notices are left out, one entry per PIN', () => {
  const b = (o) => ({ short_title: 'T', agency_name: 'Parks and Recreation', selection_method_description: 'Competitive Sealed Bids', start_date: '2026-12-01', due_date: '2027-01-05', pin: 'A', ...o });
  const got = S.bids([b(), b({ start_date: '2026-12-09', short_title: 'Newer' }), b({ pin: 'B', due_date: '2026-12-01' }), b({ pin: 'C', due_date: '2099-01-01', start_date: '2020-01-01' }),
    b({ pin: 'D', due_date: '2099-01-01', start_date: '2020-01-01', selection_method_description: 'Request for Qualifications' })], '2026-12-28');
  assert.deepStrictEqual(got, [['Newer', 'Parks and Recreation', '2027-01-05', 'A'], ['T', 'Parks and Recreation', '', 'D']]);
});

test('the list built from data/ carries no email address or phone number in a scope', () => {
  const d = S.build(path.join(__dirname, '..', 'data'), '2026-12-28');
  assert.ok(d.contractors.length && d.contracts.length && d.projects.length);
  for (const c of d.contracts) {
    assert.doesNotMatch(c[2], /[\w.+-]+@[\w-]+\.\w/);
    assert.doesNotMatch(c[2], /(?:\(\d{3}\)|\b\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/);
  }
  assert.strictEqual(new Set(d.projects.map((p) => p[2] + '|' + p[0])).size, d.projects.length);
});
