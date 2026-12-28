#!/usr/bin/env node
// Writes the monthly Briefing editions into the copy of the site being
// published: one page per data/briefings/<YYYY-MM>.json at /briefing/<YYYY-MM>/,
// the list of them on the Briefing page, and their addresses in sitemap.xml.
// deploy.yml runs it on every publish; the pages are not committed, and the two
// lists stay empty in the repository.
//
// The text comes from the JSON as it was published (tools/build-edition.js).
// An edition whose text no longer matches its own hash stops the publish.
//
//   node tools/render-editions.mjs [--clean]   --clean empties the two lists
//                                              and removes the pages

import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { stampHtml } from './stamp.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const E = createRequire(import.meta.url)('./build-edition.js');
const fmt = globalThis.ci.fmt;
const SITE = 'https://concreteindex.co';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const figures = (s) => esc(s).replace(/\{([^{}]*)\}/g, '<span class="num">$1</span>');
const plain = (s) => s.replace(/[{}]/g, '');

export function editionPage(e) {
  const month = E.monthLong(e.month), day = E.dayLong(e.published), address = `concreteindex.co/briefing/${e.month}/`;
  const page = { file: `briefing/${e.month}/index.html`, route: `/briefing/${e.month}/`, current: '/briefing/', title: `${month} Briefing`,
    desc: `NYC public construction in ${month}: the index, new work awarded, its largest awards and the unspent capital plan, as published ${day}.`,
    ogDesc: plain(e.lede), og: '/assets/og/briefing.png', article: true, type: 'self', css: 'briefing', js: [], export: true };
  const notes = e.corrections.map((c) => `<p><strong>Correction, <time datetime="${esc(c.date)}">${E.dayLong(c.date)}</time>.</strong> ${esc(c.text)}</p>`).join('');
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<!-- ci:head -->
<!-- /ci:head -->
</head>
<body>
<!-- ci:header -->
<!-- /ci:header -->

<main id="content" class="ci-open" tabindex="-1">

<div class="wrap">
  <header class="ci-head">
    <div class="ci-head__row"><h1>${esc(e.title)}</h1><div class="ci-head__tools"></div></div>
    <p class="ci-head__lede">${figures(e.lede)}</p>
    <p class="ci-head__src">Published <time datetime="${esc(e.published)}">${day}</time> from awards through ${E.dayLong(e.sources.awards_through)} and the ${E.planLong(e.sources.plan_period)} capital plan. <a href="/briefing/">Read today's Briefing</a></p>
  </header>
</div>

<div data-ci-main class="wrap">
  ${notes ? `<aside class="ed-fix" aria-label="Corrections">${notes}</aside>` : ''}
  <section class="kpis" aria-label="Headline readings">${e.tape.map(([l, v, n], i) => `<div class="kpi${i === 0 ? ' hl' : ''}"><div class="k-label">${esc(l)}</div><div class="k-value">${esc(v)}</div><div class="k-note">${esc(n)}</div></div>`).join('')}</section>

  <section class="brief">
    ${e.sections.map(([h, p]) => `<h2>${esc(h)}</h2>\n    <p>${figures(p)}</p>`).join('\n    ')}
    ${e.largest.length ? `<h2 id="h-largest">Largest new awards of the month</h2>
    <div class="ci-table-wrap" role="region" tabindex="0" aria-labelledby="h-largest">
      <table class="ci-table ci-stack ed-top" id="ed-top">
        <thead><tr><th scope="col">Contract, as titled in the City Record</th><th scope="col">Agency</th><th scope="col" class="num">Award</th></tr></thead>
        <tbody>${e.largest.map(([t, a, v]) => `<tr><td class="st-l">${esc(t)}</td><td class="st-m">${esc(a)}</td><td class="num st-r" data-csv="${v}">${fmt(v, 'money')}</td></tr>`).join('')}</tbody>
      </table>
    </div>` : ''}
    <h2>Cite this edition</h2>
    <p class="ed-cite">The Concrete Index, “${esc(e.title)},” published ${day}, <a href="${page.route}">${address}</a>.</p>
    <p class="sig">The figures and text on this page stay as they were published. A correction is added at the top as a dated note. <a href="/methodology/#briefing">How the Briefing is measured</a></p>
  </section>

</div>
</main>

<!-- ci:footer -->
<!-- /ci:footer -->
</body>
</html>
`;
  return { page, html: stampHtml(html, page) };
}

export function editionList(all) {
  if (!all.length) return '';
  return `
  <section class="brief ed-list" aria-labelledby="h-editions">
    <h2 id="h-editions">Monthly editions</h2>
    <p>Each edition keeps the figures it was published with, at an address you can cite.</p>
    <ul>${all.map((e) => `<li><a href="/briefing/${e.month}/">${E.monthLong(e.month)}</a> <span>Index <span class="num">${fmt(e.figures.index, 'index')}</span>, published ${fmt(e.published, 'date-utc?')}</span></li>`).join('')}</ul>
  </section>
  `;
}

export function load(dir = join(ROOT, 'data', 'briefings')) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort().reverse().map((f) => {
    const e = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (e.month + '.json' !== f) throw new Error(`${f}: holds the edition for ${e.month}`);
    if (E.seal(e) !== e.sha256) throw new Error(`${f}: the published text or figures were changed; restore the file and add a dated note to "corrections"`);
    return e;
  });
}

function fill(file, content) {
  const path = join(ROOT, file), html = readFileSync(path, 'utf8');
  const re = /<!-- ci:editions -->[\s\S]*?<!-- \/ci:editions -->/;
  if (!re.test(html)) throw new Error(`${file}: missing <!-- ci:editions --> markers`);
  writeFileSync(path, html.replace(re, () => `<!-- ci:editions -->${content}<!-- /ci:editions -->`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const clean = process.argv.includes('--clean'), all = load();
  for (const e of all) {
    const { page, html } = editionPage(e), path = join(ROOT, page.file);
    if (clean) { rmSync(dirname(path), { recursive: true, force: true }); continue; }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, html);
  }
  fill('briefing/index.html', clean ? '' : editionList(all));
  fill('sitemap.xml', clean ? '' : all.map((e) => `\n  <url><loc>${SITE}/briefing/${e.month}/</loc><lastmod>${(e.corrections.at(-1) || {}).date || e.published}</lastmod></url>`).join('') + (all.length ? '\n  ' : ''));
  console.log(`editions: ${all.length} ${clean ? 'cleared' : 'written'}`);
}
