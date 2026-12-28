/* The Concrete Index: site search, loaded by ci.js the first time it is opened.
 * One list (/data/search.json) is downloaded once and matched in the browser;
 * nothing typed is sent anywhere. */
(function () {
  'use strict';
  var ci = window.ci, esc = ci.esc;
  var AGENCIES = [['DDC', 'Design and Construction'], ['DOT', 'Transportation'], ['DEP', 'Environmental Protection'], ['DPR', 'Parks and Recreation'],
    ['DCAS', 'Citywide Administrative Services'], ['DSNY', 'Sanitation'], ['NYPD', 'Police'], ['FDNY', 'Fire'], ['HPD', 'Housing Preservation and Development'],
    ['DOC', 'Correction'], ['DOHMH', 'Health and Mental Hygiene'], ['DHS', 'Homeless Services'], ['ACS', 'Administration for Children\'s Services'],
    ['EDC', 'Economic Development'], ['HHC', 'NYC Health + Hospitals'], ['CUNY', 'City University'], ['DCLA', 'Cultural Affairs'], ['HRA', 'Human Resources Administration'],
    ['DFTA', 'Aging'], ['DOE', 'Education'], ['OTI', 'Technology and Innovation'], ['QPL', 'Queens Public Library'], ['BPL', 'Brooklyn Public Library'], ['NYPL', 'New York Public Library']];
  var names = {}; AGENCIES.forEach(function (a) { names[a[0]] = a[1]; });
  var enc = encodeURIComponent;
  var plural = function (n, one) { return n.toLocaleString('en-US') + ' ' + one + (n === 1 ? '' : 's'); };
  // Lower case, punctuation dropped, so "E.E. Cruz" and "ee cruz" agree.
  function fold(s) { return String(s).toLowerCase().replace(/[.,'’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  // Each kind: the text matched first, the rest of what is searched, and the row.
  var KINDS = [
    { id: 'contractors', label: 'Contractors', lead: function (r) { return r[0]; }, rest: function (r) { return r[2] || ''; },
      row: function (r) { return { t: r[0], s: plural(r[1], 'award notice'), u: '/contractors/?q=' + enc(r[0]) }; } },
    { id: 'agencies', label: 'Agencies', lead: function (r) { return r[1]; }, rest: function (r) { return r[0]; },
      row: function (r) { return { t: r[1], s: r[0], u: '/agencies/?agency=' + r[0] }; } },
    { id: 'contracts', label: 'Registered contracts', lead: function (r) { return r[2]; }, rest: function (r) { return r[0] + ' ' + r[1] + ' ' + r[3].replace(/^Department of /, '') + ' ' + (ci.agencyCode(r[3]) || '') + ' ' + r[4]; },
      row: function (r) { return { t: r[2] || r[0], s: r[1] + ' · ' + r[0], u: '/contracts/?q=' + enc(r[0]) + '&id=' + enc(r[0]) }; }, more: ['/contracts/?q=', 'Contracts'] },
    { id: 'projects', label: 'Capital projects', lead: function (r) { return r[1]; }, rest: function (r) { return r[0] + ' ' + r[2] + ' ' + (names[r[2]] || ''); },
      row: function (r) { return { t: r[1], s: (names[r[2]] || r[2]) + ' · ' + r[3] + ' · ' + r[0], u: '/pipeline/?q=' + enc(r[0]) + '#projects' }; }, more: ['/pipeline/?q=', 'Pipeline', '#projects'] },
    { id: 'bids', label: 'Open bids', lead: function (r) { return r[0]; }, rest: function (r) { return r[1] + ' ' + r[3]; },
      row: function (r) { return { t: r[0], s: r[1] + ' · ' + (r[2] ? 'due ' + ci.fmt(new Date(r[2] + 'T12:00:00'), 'date') : 'no closing date'), u: '/bidding/?q=' + enc(r[3] || r[0]) }; }, more: ['/bidding/?q=', 'Bidding'] }
  ];
  var data = null, loading = null;

  function prepare(d) {
    d.agencies = AGENCIES;
    var t = new Date(), today = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
    d.bids = d.bids.filter(function (r) { return !r[2] || r[2] >= today; });
    KINDS.forEach(function (k) {
      k.rows = d[k.id].map(function (r) { var a = fold(k.lead(r)); return { r: r, a: ' ' + a, all: ' ' + a + ' ' + fold(k.rest(r)) }; });
    });
    data = d;
  }
  // Every word has to appear. Names that open with the text come first, then
  // whole-word starts, then the rest; within each, the list's own order.
  function find(k, words, q) {
    var tiers = [[], [], []];
    k.rows.forEach(function (x) {
      if (!words.every(function (w) { return x.all.indexOf(w) >= 0; })) return;
      tiers[x.a.indexOf(' ' + q) === 0 ? 0 : words.every(function (w) { return x.a.indexOf(' ' + w) >= 0; }) ? 1 : 2].push(x.r);
    });
    return tiers[0].concat(tiers[1], tiers[2]);
  }

  var dlg = document.createElement('dialog');
  dlg.className = 'ci-search'; dlg.setAttribute('aria-label', 'Search the site');
  dlg.innerHTML = '<div class="ci-search__box"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><use href="/assets/icons.svg#search"/></svg>' +
    '<input id="ci-search-q" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ci-search-list" aria-label="Search contractors, agencies, contracts, projects and open bids" placeholder="Contractor, agency, contract, project or bid" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">' +
    '<button type="button" class="ci-search__close">Close</button></div>' +
    '<div class="ci-search__list" id="ci-search-list" role="listbox" aria-label="Results"></div>' +
    '<p class="ci-search__note" id="ci-search-note"></p><p class="ci-vh" role="status" aria-live="polite"></p>';
  document.body.appendChild(dlg);
  var input = dlg.querySelector('input'), list = dlg.querySelector('.ci-search__list'), note = dlg.querySelector('.ci-search__note'), live = dlg.querySelector('[role=status]');
  var active = -1, HINT = 'Matched in your browser. Choosing a result opens a page with it in the address.';

  function items() { return list.querySelectorAll('[role=option]'); }
  function highlight(i) {
    var it = items();
    if (it[active]) it[active].setAttribute('aria-selected', 'false');
    active = i;
    if (!it[i]) { input.removeAttribute('aria-activedescendant'); return; }
    it[i].setAttribute('aria-selected', 'true'); it[i].scrollIntoView({ block: 'nearest' });
    input.setAttribute('aria-activedescendant', it[i].id);
  }
  // The words typed, marked in a title. Works on the raw text, then escapes.
  function mark(text, words) {
    var re = new RegExp('(' + words.map(function (w) { return w.replace(/[^a-z0-9]/g, ''); }).filter(Boolean).join('|') + ')', 'ig');
    return String(text).split(re).map(function (p, i) { return i % 2 ? '<mark>' + esc(p) + '</mark>' : esc(p); }).join('');
  }
  function render() {
    var raw = input.value.trim(), q = fold(raw), words = q.split(' ').filter(Boolean), n = 0, total = 0;
    active = -1; input.removeAttribute('aria-activedescendant');
    note.textContent = HINT; live.textContent = '';
    if (q.length < 2 || !data) {
      list.innerHTML = data || q.length < 2 ? '' : '<p class="ci-search__empty">Loading the list…</p>';
      input.setAttribute('aria-expanded', 'false');
      return;
    }
    list.innerHTML = KINDS.map(function (k) {
      var hits = find(k, words, q);
      if (!hits.length) return '';
      total += hits.length;
      var rows = hits.slice(0, 5).map(function (h) {
        var x = k.row(h);
        return '<a role="option" aria-selected="false" tabindex="-1" id="ci-so-' + (n++) + '" href="' + esc(x.u) + '"><span class="ci-search__t">' + mark(x.t, words) + '</span><span class="ci-search__s">' + mark(x.s, words) + '</span></a>';
      }).join('');
      if (hits.length > 5 && k.more) rows += '<a role="option" aria-selected="false" tabindex="-1" id="ci-so-' + (n++) + '" class="ci-search__more" href="' + esc(k.more[0] + enc(raw) + (k.more[2] || '')) + '">Search ' + k.more[1] + ' for “' + esc(raw) + '”</a>';
      return '<div role="group" aria-labelledby="ci-sg-' + k.id + '"><p class="ci-search__g" id="ci-sg-' + k.id + '">' + k.label + '<span>' + hits.length.toLocaleString('en-US') + '</span></p>' + rows + '</div>';
    }).join('') || '<p class="ci-search__empty">Nothing matches “' + esc(raw) + '”. Try fewer words, or a PIN or contract number.</p>';
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', n ? 'true' : 'false');
    live.textContent = n ? plural(total, 'result') + '. Use the arrow keys to choose one.' : 'No results.';
    if (n) highlight(0);
  }
  function load() {
    if (data || loading) return;
    loading = ci.fetch('/data/search.json', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (d) { prepare(d); render(); })
      .catch(function () { list.innerHTML = '<p class="ci-search__empty">The search list did not load. Close this and try again, or use the search on the Contractors, Contracts or Bidding page.</p>'; })
      .then(function () { loading = null; });
  }
  input.addEventListener('input', render);
  input.addEventListener('keydown', function (e) {
    var it = items(), n = it.length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); highlight((active + 1) % n); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); highlight(active <= 0 ? n - 1 : active - 1); }
    else if (e.key === 'Enter' && it[active]) { e.preventDefault(); it[active].click(); }
  });
  list.addEventListener('click', function (e) { if (e.target.closest('a')) dlg.close(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.closest('.ci-search__close')) dlg.close(); });

  ci.openSearch = function () {
    if (dlg.open) return;
    dlg.showModal(); input.focus(); input.select(); load(); render();
  };
})();
