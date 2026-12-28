#!/usr/bin/env node
// Draws the link-preview picture for every page: its own heading and first line,
// in the site's typefaces, beside one of the site's drawings. No figure is printed,
// so a picture an app has cached never shows an old number.
//
//   node tools/render-og.mjs        writes og-image.png and assets/og/<page>.png
//
// Needs Playwright (see tools/health.mjs). Run it after changing a page's heading
// or first line, and commit the pictures.
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const req = createRequire(join(process.env.PLAYWRIGHT_MODULES || join(ROOT, 'node_modules'), 'x.js'));
const { chromium } = req('playwright');

const ART = { pipeline: 'stage-committed', awarded: 'stage-awarded', contracts: 'stage-registered', funnel: 'stage-paid', bidding: 'crane', agencies: 'frame', contractors: 'ibeam', regional: 'frame', analysis: 'stage-registered', briefing: 'ibeam' };
const LINE = { analysis: 'New City construction awards measured against their 2019 level, month by month.', about: 'Who built The Concrete Index, and what it answers.', methodology: 'Every definition, source and rule behind the figures.', sources: 'Every dataset the site reads, with its publisher and refresh date.',
  privacy: 'What a visit sends, and to whom.', terms: 'The terms for using and quoting the figures.' };
const pick = (html, re) => ((html.match(re) || [])[1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const mark = '<svg viewBox="0 0 120 120" width="52" height="52"><path d="M60 39 A25 25 0 1 0 60 81" fill="none" stroke="#243b53" stroke-width="13" stroke-linecap="round"/><g fill="#243b53"><rect x="74" y="38" width="24" height="9.5" rx="1.5"/><rect x="74" y="72.5" width="24" height="9.5" rx="1.5"/><rect x="82.4" y="38" width="7.2" height="44"/></g><circle fill="#a8462c" cx="101" cy="84" r="5.6"/></svg>';

const server = http.createServer((q, r) => {
  if (q.url === '/') { r.writeHead(200, { 'content-type': 'text/html' }); return r.end('<!doctype html>'); }
  try { const b = readFileSync(join(ROOT, 'assets', new URL(q.url, 'http://x').pathname.replace(/^\/assets\//, '').replace(/\.\./g, ''))); r.writeHead(200, { 'content-type': q.url.endsWith('.css') ? 'text/css' : 'font/woff2' }); r.end(b); }
  catch { r.writeHead(404); r.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`http://127.0.0.1:${server.address().port}/`);
mkdirSync(join(ROOT, 'assets', 'og'), { recursive: true });

const keys = [...readFileSync(join(ROOT, 'sitemap.xml'), 'utf8').matchAll(/<loc>https?:\/\/[^/]+\/([^<]*?)\/?<\/loc>/g)].map((m) => m[1]);
for (const key of keys) {
  const html = readFileSync(join(ROOT, key, 'index.html'), 'utf8');
  const title = pick(html, /<h1[^>]*>([\s\S]*?)<\/h1>/), lede = LINE[key] || pick(html, /<p class="ci-head__lede"[^>]*>([\s\S]*?)<\/p>/) || pick(html, /<meta name="description" content="([^"]*)"/);
  const svg = readFileSync(join(ROOT, 'assets', 'art', (ART[key] || 'crane') + '.svg'), 'utf8').match(/<symbol id="art" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/);
  await page.setContent(`<link rel="stylesheet" href="/assets/tokens.css"><style>
    *{margin:0;box-sizing:border-box}body{width:1200px;height:630px;background:#f7f3ef;color:#201611;position:relative;font-family:'Public Sans';padding:64px 72px}
    .b{display:flex;align-items:center;gap:14px;font:700 32px/1 'Source Serif 4'}.b i{color:#a8462c;font-style:normal}
    hr{border:0;border-top:3px solid #201611;margin:28px 0 0}
    h1{font:700 ${title.length > 34 ? 60 : 70}px/1.1 'Source Serif 4';letter-spacing:-.01em;width:690px;margin-top:56px}
    p{font-size:27px;line-height:1.42;color:#6b5e56;width:670px;margin-top:24px}
    .a{position:absolute;right:64px;top:196px;width:350px;color:#201611}.a svg{width:100%;height:auto;max-height:330px}.a .ci-accent{stroke:#a8462c}
    .f{position:absolute;left:72px;bottom:54px;font:500 22px 'IBM Plex Mono';color:#a8462c}</style>
    <div class="b">${mark}<span>The Concrete Index<i>.</i></span></div><hr><h1>${title}</h1><p>${lede}</p>
    <div class="a"><svg viewBox="${svg[1]}">${svg[2]}</svg></div><div class="f">concreteindex.co${key ? '/' + key : ''}</div>`, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const over = await page.evaluate(() => document.querySelector('p').getBoundingClientRect().bottom > document.querySelector('.f').getBoundingClientRect().top - 12);
  if (over) console.warn(`/${key}: text runs into the address line`);
  await page.screenshot({ path: join(ROOT, key ? `assets/og/${key}.png` : 'og-image.png') });
}
await browser.close(); server.close();
