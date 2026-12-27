// Full site audit. Usage: node tests/audit.mjs [url]
// Checks every asset URL, every project's media, accessibility, overflow and console errors.
import { launch } from './browser.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core');
const SITE = process.argv[2] || 'https://shaderjhc.co.uk/';
// Resolved against this file, not the shell's directory, so the suite runs
// from anywhere - the project root, tests/, or a CI checkout.
const DATA = new URL('../content/projects.json', import.meta.url);
const projects = JSON.parse(readFileSync(DATA, 'utf8')).projects;

// Where the site really lives. Auditing localhost is expected to find the
// production canonical, so that is only an error when auditing production.
const PRODUCTION = 'https://shaderjhc.co.uk/';
const auditingProduction = SITE.replace(/\/$/, '') === PRODUCTION.replace(/\/$/, '');

const problems = [];
const notes = [];
const fail = (area, detail) => problems.push(`${area}: ${detail}`);
const note = (line) => notes.push(line);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// One dropped connection should not read as a broken asset. Retry before
// believing a failure; a real 4xx answers on the first try and returns straight
// away, so this only costs time when something is genuinely flaky.
async function tryFetch(url, options = {}, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, options);
      if (res.status < 500) return res;
      last = { ok: false, status: res.status };
    } catch (e) {
      last = { ok: false, status: e.message };
    }
    await wait(300 * (i + 1));
  }
  return last;
}

const browser = await launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

async function fresh(page) { await page.setCacheEnabled(false); }

function watch(page) {
  page.on('pageerror', (e) => fail('console', String(e).slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error') fail('console', m.text().slice(0, 160)); });
  page.on('requestfailed', (r) => {
    if (r.failure()?.errorText !== 'net::ERR_ABORTED') fail('request', `${r.url().split('/').pop()} ${r.failure()?.errorText}`);
  });
  page.on('response', (r) => { if (r.status() >= 400) fail('http', `${r.status()} ${r.url()}`); });
}

// ---------------------------------------------------------------- 1. every asset URL resolves

const page = await browser.newPage();
await fresh(page);
watch(page);
await page.setViewport({ width: 1440, height: 900 });
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
await page.goto(SITE, { waitUntil: 'networkidle0' });
await page.evaluate(() => document.fonts.ready);

const assets = await page.evaluate(() => {
  const urls = new Set();
  const add = (u) => { if (u && !u.startsWith('data:') && !u.startsWith('mailto:')) urls.add(new URL(u, location.href).href); };
  const fromSrcset = (s) => (s || '').split(',').map((p) => p.trim().split(/\s+/)[0]).forEach(add);
  document.querySelectorAll('img').forEach((i) => { add(i.getAttribute('src')); fromSrcset(i.getAttribute('srcset')); });
  document.querySelectorAll('source').forEach((s) => { add(s.getAttribute('src')); fromSrcset(s.getAttribute('srcset')); });
  document.querySelectorAll('video').forEach((v) => add(v.getAttribute('poster')));
  document.querySelectorAll('link[href]').forEach((l) => { if (!l.rel.includes('canonical')) add(l.getAttribute('href')); });
  document.querySelectorAll('script[src]').forEach((s) => add(s.getAttribute('src')));
  document.querySelectorAll('[data-preview]').forEach((c) => add(c.dataset.preview));
  // media inside the <template> for each project, plus fonts declared in CSS
  document.querySelectorAll('template.card__media').forEach((t) => {
    t.content.querySelectorAll('img, source, video').forEach((el) => {
      add(el.getAttribute('src')); fromSrcset(el.getAttribute('srcset')); add(el.getAttribute('poster'));
    });
  });
  for (const sheet of document.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules) {
      const m = (rule.cssText || '').match(/url\((["']?)([^"')]+)\1\)/g) || [];
      m.forEach((u) => add(u.replace(/url\((["']?)([^"')]+)\1\)/, '$2')));
    }
  }
  return [...urls];
});

let checked = 0;
const bad = [];
for (let i = 0; i < assets.length; i += 12) {
  const batch = assets.slice(i, i + 12).map(async (url) => {
    try {
      const res = await tryFetch(url, { method: 'HEAD' });
      checked++;
      if (!res.ok) { bad.push(`${res.status} ${url}`); return; }
      const len = Number(res.headers.get('content-length') || 0);
      if (len === 0 && !url.endsWith('.webmanifest')) bad.push(`empty ${url}`);
    } catch (e) { bad.push(`${e.message} ${url}`); }
  });
  await Promise.all(batch);
}
note(`assets referenced: ${assets.length}, all fetched: ${checked}`);
for (const b of bad) fail('asset', b);

// ---------------------------------------------------------------- 2. rendered images and layout

for (const [w, h, label] of [[320, 720, '320'], [375, 812, '375'], [768, 1024, '768'], [1024, 768, '1024'], [1440, 900, '1440']]) {
  const p2 = await browser.newPage();
  await fresh(p2);
  await p2.setViewport({ width: w, height: h });
  await p2.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  await p2.goto(SITE, { waitUntil: 'networkidle0' });
  await p2.evaluate(() => document.fonts.ready);
  await wait(800);
  const res = await p2.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const broken = [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc || i.src);
    const tiny = [...document.querySelectorAll('button, a')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (r.height < 24 || r.width < 24);
    }).map((el) => (el.textContent || el.getAttribute('aria-label') || el.className).trim().slice(0, 30));
    return { overflow, broken, tiny };
  });
  if (res.overflow > 1) fail('layout', `${label}px wide: page scrolls sideways by ${res.overflow}px`);
  res.broken.forEach((b) => fail('image', `${label}px: broken ${b}`));
  if (res.tiny.length) fail('touch target', `${label}px: under 24px: ${[...new Set(res.tiny)].join(', ')}`);
  await p2.close();
}
note('checked layout, broken images and control sizes at 320, 375, 768, 1024 and 1440px');

// ---------------------------------------------------------------- 3. every project opens and its media loads

await page.goto(SITE, { waitUntil: 'networkidle0' });
for (const project of projects) {
  await page.goto(`${SITE}#work/${project.slug}`, { waitUntil: 'networkidle0' });
  await wait(900);
  const view = await page.evaluate(async () => {
    const dialog = document.getElementById('viewer');
    const tabs = [...document.querySelectorAll('.viewer__tab')];
    const check = async () => {
      const img = document.querySelector('.viewer__media img');
      const video = document.querySelector('.viewer__media video');
      if (img) return { kind: 'image', ok: img.complete && img.naturalWidth > 0, src: (img.currentSrc || '').split('/').pop() };
      if (video) {
        for (let i = 0; i < 40 && video.readyState < 1; i++) await new Promise((r) => setTimeout(r, 100));
        return { kind: 'video', ok: video.readyState >= 1 && video.videoWidth > 0 && video.duration > 0,
                 src: (video.currentSrc || '').split('/').pop(), seconds: Math.round(video.duration * 10) / 10 };
      }
      return { kind: 'none', ok: false };
    };
    const first = await check();
    const rest = [];
    for (let i = 1; i < tabs.length; i++) {
      tabs[i].click();
      await new Promise((r) => setTimeout(r, 500));
      rest.push({ label: tabs[i].textContent, ...(await check()) });
    }
    return {
      open: dialog.open,
      title: document.getElementById('viewer-title').textContent,
      description: document.querySelector('.viewer__desc').textContent.length,
      meta: document.querySelector('.viewer__meta').textContent,
      labels: tabs.map((t) => t.textContent),
      first, rest,
    };
  });
  const expected = project.media ? project.media.length : 1;
  if (!view.open) fail('viewer', `${project.slug} did not open`);
  if (view.title !== project.title) fail('viewer', `${project.slug} title is "${view.title}", expected "${project.title}"`);
  // A project may carry no caption. The viewer should then show nothing at all,
  // not an empty paragraph still holding the previous project's words.
  if (project.description && view.description < 20) fail('viewer', `${project.slug} description missing`);
  if (!project.description && view.description > 0) fail('viewer', `${project.slug} has no caption but the viewer shows one`);
  if (expected > 1 && view.labels.length !== expected) fail('viewer', `${project.slug} has ${view.labels.length} tabs, expected ${expected}`);
  if (!view.first.ok) fail('media', `${project.slug} first item failed to load (${view.first.kind} ${view.first.src || ''})`);
  view.rest.filter((r) => !r.ok).forEach((r) => fail('media', `${project.slug} "${r.label}" failed to load (${r.kind} ${r.src || ''})`));
  const films = view.rest.filter((r) => r.kind === 'video').concat(view.first.kind === 'video' ? [view.first] : []);
  note(`${project.slug}: ${view.labels.length || 1} item(s)${films.length ? `, film(s) ${films.map((f) => f.seconds + 's').join(' ')}` : ''}`);
}

// ---------------------------------------------------------------- 4. card previews actually play

await page.goto(SITE, { waitUntil: 'networkidle0' });
const preview = await page.evaluate(async () => {
  const section = document.getElementById('work');
  const card = [...section.querySelectorAll('.card[data-preview]')][0];
  const index = [...section.querySelectorAll('.card')].indexOf(card);
  const step = parseFloat(getComputedStyle(section).getPropertyValue('--step'));
  document.documentElement.style.scrollSnapType = 'none';
  scrollTo({ top: section.offsetTop + index * step, behavior: 'instant' });
  await new Promise((r) => setTimeout(r, 2500));
  const video = card.querySelector('video.card__video');
  return { slug: card.dataset.slug, attached: !!video, playing: video ? !video.paused && video.currentTime > 0 : false };
});
if (!preview.attached || !preview.playing) fail('preview', `card loop for ${preview.slug} did not play (attached ${preview.attached}, playing ${preview.playing})`);
else note(`card preview plays on the front card (${preview.slug})`);

// ---------------------------------------------------------------- 5. accessibility (axe-core)

// Both themes run. Contrast is what axe is strongest at, and the light palette
// is a separate set of colours rather than a filter over the navy one, so a
// navy-only pass says nothing about it. A theme that silently failed to apply
// would turn one pass into a duplicate of the other, so each page is asked what
// it actually rendered before axe is allowed to judge it.
for (const theme of ['navy', 'light']) {
  for (const [name, setup] of [
    ['spiral', async (p) => {}],
    ['grid', async (p) => { await p.evaluate(() => document.querySelector('.view-toggle [data-view="grid"]').click()); await wait(400); }],
    ['viewer open', async (p) => { await p.evaluate(() => document.querySelector('.card .card__link').click()); await wait(800); }],
  ]) {
    const p3 = await browser.newPage();
    await fresh(p3);
    await p3.setViewport({ width: 1440, height: 900 });
    // Navy is the default, so the system preference is set to light throughout:
    // the navy pass then also proves the default ignores it.
    await p3.emulateMediaFeatures([
      { name: 'prefers-reduced-motion', value: 'no-preference' },
      { name: 'prefers-color-scheme', value: 'light' },
    ]);
    await p3.goto(SITE, { waitUntil: 'networkidle0' });
    // Pin before reloading so the pre-paint bootstrap applies it the way a
    // returning visitor would get it, not as an afterthought on a painted page.
    await p3.evaluate((t) => {
      try { localStorage.clear(); if (t === 'light') localStorage.setItem('color-scheme', 'light'); } catch {}
    }, theme);
    await p3.reload({ waitUntil: 'networkidle0' });
    await wait(500);

    const want = theme === 'light' ? 'light' : 'dark';
    const got = await p3.evaluate(() => ({
      state: document.documentElement.dataset.themeState,
      bg: getComputedStyle(document.body).backgroundColor,
    }));
    if (got.state !== want) {
      fail('a11y', `${theme} ${name}: theme did not apply, so this pass was skipped (wanted ${want}, got ${got.state})`);
      await p3.close();
      continue;
    }

    await setup(p3);
    await p3.addScriptTag({ path: axePath });
    const result = await p3.evaluate(async () => await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    }));
    for (const v of result.violations) {
      fail('a11y', `${theme} ${name}: ${v.id} (${v.impact}) on ${v.nodes.length} node(s) — ${v.help}`);
    }
    note(`axe ${theme} ${name} (bg ${got.bg}): ${result.passes.length} rules passed, ${result.violations.length} violations`);
    await p3.close();
  }
}

// ---------------------------------------------------------------- 6. metadata and structured data

const meta = await page.evaluate(() => {
  const get = (sel, attr) => document.querySelector(sel)?.getAttribute(attr) || null;
  const blocks = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent));
  return {
    title: document.title,
    description: get('meta[name="description"]', 'content'),
    canonical: get('link[rel="canonical"]', 'href'),
    ogUrl: get('meta[property="og:url"]', 'content'),
    ogImage: get('meta[property="og:image"]', 'content'),
    cards: document.querySelectorAll('.card').length,
    blocks,
  };
});
const list = meta.blocks.find((b) => b['@type'] === 'ItemList');
if (!list) fail('seo', 'ItemList structured data missing');
else if (list.itemListElement.length !== meta.cards) fail('seo', `ItemList has ${list.itemListElement.length} items but the page shows ${meta.cards} cards`);
if (!meta.canonical) fail('seo', 'canonical link missing');
else if (!meta.canonical.startsWith(PRODUCTION.replace(/\/$/, ''))) fail('seo', `canonical points somewhere unexpected: ${meta.canonical}`);
else if (!auditingProduction) note(`canonical names production (${meta.canonical}), as it should from a test copy`);
if (meta.ogUrl !== meta.canonical) fail('seo', `og:url (${meta.ogUrl}) differs from canonical (${meta.canonical})`);
if (!meta.description || meta.description.length < 60) fail('seo', 'meta description too short');
note(`metadata: title ${meta.title.length} chars, description ${meta.description?.length} chars, ItemList ${list?.itemListElement.length} items, ${meta.cards} cards`);

const ldImages = (list?.itemListElement || []).map((i) => i.item.image);
for (const url of ldImages) {
  // These name production even in a test copy, where a new piece is not published yet, so
  // ask the copy under test for its own file.
  const res = await tryFetch(url.replace(PRODUCTION, SITE.replace(/\/?$/, '/')), { method: 'HEAD' });
  if (!res?.ok) fail('seo', `structured data image missing: ${url}`);
}
note(`structured data images checked: ${ldImages.length}`);

// ---------------------------------------------------------------- 7. outbound links

const links = await page.evaluate(() => [...document.querySelectorAll('a[href^="http"]')].map((a) => a.href));
for (const url of [...new Set(links)]) {
  const res = await tryFetch(url, { method: 'GET', headers: { 'user-agent': 'Mozilla/5.0' }, redirect: 'follow' });
  if (!res.ok && ![403, 405, 429, 999].includes(res.status)) fail('link', `${res.status} ${url}`);
  else note(`outbound ${url} -> ${res.status ?? 'ok'}${[403, 999].includes(res.status) ? ' (bot-blocked, fine in a browser)' : ''}`);
}

// ---------------------------------------------------------------- report

console.log('\n--- NOTES');
notes.forEach((n) => console.log('  ' + n));
const distinct = [...new Set(problems)];
console.log(`\n--- PROBLEMS: ${distinct.length}`);
distinct.forEach((p) => console.log('  ! ' + p));
await browser.close();

// A non-zero exit is what makes this usable as a gate: without it an automated
// run reports success however many problems were printed.
process.exitCode = distinct.length ? 1 : 0;
