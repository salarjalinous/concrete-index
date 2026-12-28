'use strict';
/* Links between pages: the agency names ci.agencyLink knows must be the ones the
   Agencies page reads award records under, or a link would open the wrong agency. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const ctx = vm.createContext({ URL, URLSearchParams });
vm.runInContext(read('assets/ci.js'), ctx);
const ci = ctx.ci;

test('agency names map to the codes the Agencies page uses', () => {
  const table = read('assets/pages/agencies.js').match(/const CODE_TO_AWARD = (\{[\s\S]*?\});/)[1];
  const byCode = vm.runInNewContext('(' + table + ')');
  for (const code of Object.keys(byCode)) assert.strictEqual(ci.agencyCode(byCode[code]), code);
  assert.strictEqual(ci.agencyCode('Department of Parks and Recreation'), 'DPR');
});

test('a name with no agency page stays plain text', () => {
  for (const n of ['Housing Authority', 'constructor', '', null]) assert.strictEqual(ci.agencyCode(n), null);
  assert.strictEqual(ci.agencyLink('<b>Housing</b>'), '&lt;b&gt;Housing&lt;/b&gt;');
});

test('contractor names are encoded in the address and escaped on the page', () => {
  assert.strictEqual(ci.contractorLink('A&B "Steel"'), '<a class="ci-xlink" href="/contractors/?q=A%26B%20%22Steel%22">A&amp;B &quot;Steel&quot;</a>');
});
