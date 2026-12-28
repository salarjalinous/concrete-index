#!/usr/bin/env node
// Compare this checkout with another one, page by page. Playwright, Node 20.
//
//   node tools/compare.mjs --base ../base --out compare-out
//   options: --pages /a/,/b/ (subset)  --no-shots (figures only)
//
// Both checkouts are rendered from the same inputs: this checkout's data/
// files, one clock, and one set of open-data responses. Each API request is
// answered by the live API the first time and replayed after that, so a
// difference can only come from the code.
//
//   figures      every published number: elements with an id, KPI tiles,
//                table rows, and the data behind each chart. A figure that
//                changed or disappeared fails the run, unless this branch
//                adds an entry for it to tools/figure-changes.json.
//   screenshots  <out>/<page>-<width>-before.jpg and -after.jpg at 1440 and
//                390. For the reviewer; they never fail the run.
//
// Exit status: 0 no unexplained change, 1 a figure moved, 2 could not compare.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HEAD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const BASE = opt('--base'), OUT = path.resolve(String(opt('--out') || 'compare-out')), SHOTS = !opt('--no-shots');
if (!BASE || BASE === true) { console.error('compare: --base <checkout> is required'); process.exit(2); }
const ALLOW = 'tools/figure-changes.json';

async function loadPlaywright() {
  try { return await import('playwright'); } catch (e) { /* fall through */ }
  if (process.env.PLAYWRIGHT_MODULES) return createRequire(path.join(process.env.PLAYWRIGHT_MODULES, 'x.js'))('playwright');
  console.error('compare: playwright is not installed (npm install --no-save playwright)');
  process.exit(2);
}
const { chromium } = await loadPlaywright();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.csv': 'text/csv' };
async function serve(root) {
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // Same data for both sides.
    const dir = path.resolve(p.startsWith('/data/') ? HEAD : root);
    let f = path.join(dir, p.endsWith('/') ? p + 'index.html' : p);
    if (!f.startsWith(dir + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    res.end(fs.readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() };
}

// One response per URL for the whole run.
const recorded = new Map();
let apiFailures = 0;
function answer(url, headers) {
  if (!recorded.has(url)) recorded.set(url, (async () => {
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(url, { headers: headers['x-app-token'] ? { 'X-App-Token': headers['x-app-token'] } : {}, signal: AbortSignal.timeout(60000) });
        const body = await r.text();
        if (r.ok) return { status: 200, body };
        if (r.status < 500 && r.status !== 429) { apiFailures++; return { status: r.status, body }; }
      } catch (e) { /* retry */ }
      if (i === 3) { apiFailures++; return { status: 503, body: '[]' }; }
      await new Promise((d) => setTimeout(d, 1000 * 2 ** i));
    }
  })());
  return recorded.get(url);
}

const sitemap = fs.readFileSync(path.join(HEAD, 'sitemap.xml'), 'utf8');
let pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => ({ path: new URL(m[1]).pathname }));
// States a reader reaches by using the page, not only its default view.
pages.push(
  { path: '/agencies/', name: 'agencies-dot', act: async (pg) => { await pg.selectOption('#agency', 'DOT'); } },
  { path: '/contractors/?q=Restani', name: 'contractors-restani' },
);
if (opt('--pages')) { const want = String(opt('--pages')).split(','); pages = pages.filter((p) => want.includes(p.path)); }
for (const p of pages) p.name ||= p.path.replaceAll('/', '') || 'home';

function readFigures() {
  const nums = (s) => (s.match(/[+\-\u2212]?\$?\d[\d,]*(?:\.\d+)?(?:[BMK%\u00d7]|\s?yrs)?/g) || []).join(' ');
  const out = {}, put = (k, v) => { if (!v) return; let key = k, i = 2; while (key in out) key = `${k} (${i++})`; out[key] = v; };
  const main = document.querySelector('main') || document.body;
  const shown = (e) => e.getClientRects().length > 0;
  main.querySelectorAll('[id]').forEach((e) => {
    if (!shown(e) || e.closest('table,svg,select') || e.querySelector('[id],table,canvas,h2') || e.matches('.method,section')) return;
    put('#' + e.id, nums(e.innerText || ''));
  });
  main.querySelectorAll('.k-value,.ci-tile__value').forEach((e) => {
    if (e.id || !shown(e)) return;
    const label = e.parentElement.querySelector('.k-label,.ci-tile__label');
    put('kpi: ' + (label ? label.textContent.trim().toLowerCase() : '?'), nums(e.innerText));
  });
  main.querySelectorAll('table').forEach((t) => {
    if (t.closest('#methodology,.method')) return;
    const near = t.id || (t.closest('[id]') || {}).id || '?';
    // Hidden table twins of charts are covered by the chart data below.
    if (!shown(t)) return;
    t.querySelectorAll('tbody tr').forEach((r) => {
      const cells = [...r.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim());
      if (cells.length > 1) put(`table ${near}: ${cells[0]}`, cells.slice(1).map(nums).join(' | '));
    });
  });
  if (window.Chart) main.querySelectorAll('canvas').forEach((c) => {
    const ch = window.Chart.getChart(c);
    if (ch) put('chart ' + (c.id || '?'), JSON.stringify([ch.data.labels, ch.data.datasets.map((d) => d.data)]));
  });
  return out;
}

const now = new Date();
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : (fs.existsSync('/usr/bin/google-chrome') ? { executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] } : {}));
async function render(site, p, width, side) {
  const ctx = await browser.newContext({ viewport: { width, height: width > 500 ? 900 : 844 }, reducedMotion: 'reduce', timezoneId: 'America/New_York' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await page.clock.setFixedTime(now);
  await page.route(/https:\/\/data\.(cityofnewyork\.us|ny\.gov)\//, async (route) => {
    const r = await answer(route.request().url(), route.request().headers());
    await route.fulfill({ status: r.status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: r.body }).catch(() => {});
  });
  await page.goto(site.url + p.path, { waitUntil: 'networkidle', timeout: 90000 });
  if (p.act) { await p.act(page); await page.waitForLoadState('networkidle'); }
  // Lazy tiles fill when they scroll into view.
  const height = await page.evaluate(async () => {
    for (let y = 0; y < Math.min(document.body.scrollHeight, 30000); y += 600) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); }
    scrollTo(0, 0);
    return document.body.scrollHeight;
  });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  const figures = await page.evaluate(readFigures);
  if (SHOTS) await page.screenshot({ path: path.join(OUT, `${p.name}-${width}-${side}.jpg`), type: 'jpeg', quality: 65, fullPage: true, clip: { x: 0, y: 0, width, height: Math.min(height, 12000) } });
  await ctx.close();
  return { figures, errors, height };
}

const readAllow = (root) => { const f = path.join(root, ALLOW); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : []; };
// Only entries this branch adds count, so an old exception cannot cover a new change.
const old = new Set(readAllow(BASE).map((e) => JSON.stringify(e)));
const allow = readAllow(HEAD).filter((e) => !old.has(JSON.stringify(e)));
const why = (name, key) => { const e = allow.find((a) => a.page === name && (a.figure === key || (a.figure.endsWith('*') && key.startsWith(a.figure.slice(0, -1))))); return e && e.why; };

fs.mkdirSync(OUT, { recursive: true });
const before = await serve(path.resolve(BASE)), after = await serve(HEAD);
const report = [], heights = [];
let compared = 0, unexplained = 0;
async function comparePage(p) {
  const isNew = !p.path.includes('?') && !fs.existsSync(path.join(BASE, p.path, 'index.html'));
  const a = await render(after, p, 1440, 'after');
  if (SHOTS) await render(after, p, 390, 'after');
  for (const e of a.errors) { unexplained++; report.push(`FAIL ${p.name}: page error ${e}`); }
  if (isNew) { report.push(`new  ${p.name}`); return; }
  const b = await render(before, p, 1440, 'before');
  if (SHOTS) await render(before, p, 390, 'before');
  heights.push(`${p.name} ${b.height} -> ${a.height}`);
  for (const [k, v] of Object.entries(b.figures)) {
    compared++;
    if (a.figures[k] === v) continue;
    const reason = why(p.name, k);
    if (!reason) unexplained++;
    report.push(`${reason ? 'ok  ' : 'FAIL'} ${p.name} ${k}: ${v.slice(0, 160)} -> ${(a.figures[k] ?? 'gone').slice(0, 160)}${reason ? ` (${reason})` : ''}`);
  }
}
const queue = [...pages];
let crashed = null;
await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length && !crashed) { try { await comparePage(queue.shift()); } catch (e) { crashed = e; } } }));
await browser.close(); before.close(); after.close();

const text = [`compare: ${pages.length} pages, ${compared} figures, ${unexplained} unexplained`, ...report, '', 'Page heights at 1440 (px)', ...heights].join('\n');
console.log(text);
fs.writeFileSync(path.join(OUT, 'report.txt'), text + '\n');
if (crashed) { console.error('compare: ' + crashed.stack); process.exit(2); }
if (apiFailures) { console.error(`compare: ${apiFailures} open-data requests failed, so the comparison is incomplete. Re-run it.`); process.exit(2); }
if (!compared) { console.error('compare: no figures were read'); process.exit(2); }
process.exit(unexplained ? 1 : 0);
