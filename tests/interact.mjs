// Interaction checks against a running copy of the site.
// Usage: node tests/interact.mjs [url]   (defaults to the local dev server)
import { launch } from './browser.mjs';
import { readFileSync } from 'node:fs';

// This module declares its own `URL` constant below, which shadows the global
// URL constructor for the whole file, so the constructor is kept under a name
// of its own before that happens.
const URL_CTOR = globalThis.URL;

// Takes the address to test, so the same checks can run against the dev server
// or a deployed copy. It used to be fixed at localhost and silently ignored the
// argument, which made a run against any other address a quiet no-op.
const URL = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
// Aborted media downloads are expected: the viewer cancels a film when it closes.
page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(`request failed: ${r.url()} ${r.failure()?.errorText}`); });
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
await page.setViewport({ width: 1440, height: 900 });
await page.emulateMediaFeatures([
  { name: 'prefers-color-scheme', value: 'dark' },
  { name: 'prefers-reduced-motion', value: 'no-preference' },
]);
await page.goto(URL, { waitUntil: 'networkidle0' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle0' });

// Navy is the default whatever the system prefers, so prove it against a system
// asking for light — against a dark one the check would pass either way.
await page.emulateMediaFeatures([
  { name: 'prefers-color-scheme', value: 'light' },
  { name: 'prefers-reduced-motion', value: 'no-preference' },
]);
await page.reload({ waitUntil: 'networkidle0' });
const opening = await page.evaluate(() => ({ t: document.documentElement.dataset.theme ?? null, state: document.documentElement.dataset.themeState, bg: getComputedStyle(document.body).backgroundColor }));
check('opens navy even when the system asks for light', opening.t === null && opening.state === 'dark' && opening.bg === 'rgb(2, 26, 43)', JSON.stringify(opening));
await page.emulateMediaFeatures([
  { name: 'prefers-color-scheme', value: 'dark' },
  { name: 'prefers-reduced-motion', value: 'no-preference' },
]);
await page.reload({ waitUntil: 'networkidle0' });

// The toggle pins light, that pin survives a reload, and toggling back clears it.
await page.click('.theme-toggle');
let theme = await page.evaluate(() => ({ t: document.documentElement.dataset.theme, meta: document.querySelector('meta[name="color-scheme"]').content, ls: localStorage.getItem('color-scheme'), label: document.querySelector('.theme-toggle').getAttribute('aria-label') }));
check('theme toggle pins light', theme.t === 'light' && theme.meta === 'light' && theme.ls === 'light', JSON.stringify(theme));
await page.reload({ waitUntil: 'networkidle0' });
theme = await page.evaluate(() => document.documentElement.dataset.theme);
check('pinned theme survives reload', theme === 'light');
await page.click('.theme-toggle');
theme = await page.evaluate(() => ({ t: document.documentElement.dataset.theme ?? null, ls: localStorage.getItem('color-scheme'), meta: document.querySelector('meta[name="color-scheme"]').content }));
check('toggling back returns to the navy default', theme.t === null && theme.ls === null && theme.meta === 'dark light', JSON.stringify(theme));

// The work list churns, so the expected count, order and names come from the
// content file rather than being typed in here. This mirrors the sort in
// tools/build.mjs: newest year first, stable within a year.
// Resolved against this file so the suite runs from any directory.
const { projects, categories } = JSON.parse(readFileSync(new URL_CTOR('../content/projects.json', import.meta.url), 'utf8'));
const finishedYear = (p) => Number(String(p.year).slice(-4));
const ordered = [...projects].sort((a, b) => finishedYear(b) - finishedYear(a));
const N = ordered.length;
const slugAt = (i) => ordered.at(i).slug;
const titleAt = (i) => ordered.at(i).title;
const expectedChips = ['all', ...Object.keys(categories).filter((c) => projects.some((p) => p.category === c))].join();

// Content: removed projects are gone, empty disciplines have no chip, newest first.
const content = await page.evaluate(() => ({
  removed: ['pendulum', 'crawling', 'snowbound', 'genesis', 'resonance', 'citrus-crown', 'canopy', 'a-frame-house']
    .filter((slug) => document.querySelector(`[data-slug="${slug}"], a[href="#work/${slug}"]`)),
  chips: [...document.querySelectorAll('.filter')].map((c) => c.dataset.filter),
  years: [...document.querySelectorAll('.card__year')].map((y) => Number(y.textContent.slice(0, 4))),
  itemList: JSON.parse([...document.querySelectorAll('script[type="application/ld+json"]')].at(-1).textContent).itemListElement.length,
}));
check('removed projects are gone', content.removed.length === 0, content.removed.join(', '));
check('a filter per discipline with work', content.chips.join() === expectedChips, `${content.chips.join()} (want ${expectedChips})`);
check('pieces run newest to oldest', content.years.length === N && content.years.every((y, i) => i === 0 || y <= content.years[i - 1]), content.years.join(' '));
check(`structured data lists ${N} pieces`, content.itemList === N, String(content.itemList));

// Helix mode and first card.
const state = () => page.evaluate(() => {
  const s = document.getElementById('work');
  const active = s.querySelector('.card.is-active');
  return {
    helix: s.classList.contains('is-helix'),
    active: active?.dataset.slug,
    count: s.querySelector('.work__count').textContent,
    visible: [...s.querySelectorAll('.card')].filter((c) => !c.hidden).length,
    status: document.getElementById('work-status').textContent,
    tabbable: [...s.querySelectorAll('.card__link')].filter((a) => a.tabIndex === 0).length,
  };
});
await page.evaluate(() => { document.documentElement.style.scrollSnapType = 'none'; scrollTo({ top: document.getElementById('work').offsetTop, behavior: 'instant' }); });
await wait(500);
let s = await state();
check('helix mode on', s.helix, JSON.stringify(s));
check('first card active', s.active === slugAt(0) && s.count === `1 / ${N}`, JSON.stringify(s));
check('only the active card is tabbable', s.tabbable === 1);

// Next button turns the spiral by one card.
await page.click('.work__controls [data-step="1"]');
await wait(1200);
s = await state();
check('next button advances', s.active === slugAt(1) && s.count === `2 / ${N}`, JSON.stringify(s));

// Keyboard: arrow keys move the spiral and focus.
await page.focus('.card.is-active .card__link');
await page.keyboard.press('ArrowRight');
await wait(1200);
s = await state();
const focused = await page.evaluate(() => document.activeElement.closest('.card')?.dataset.slug);
check('ArrowRight moves spiral and focus', s.active === slugAt(2) && focused === slugAt(2), `${s.active} / focus ${focused}`);
await page.keyboard.press('End');
await wait(1500);
s = await state();
check('End jumps to last piece', s.active === slugAt(-1) && s.count === `${N} / ${N}`, JSON.stringify(s));

// Filter.
await page.click('.filter[data-filter="product"]');
await wait(500);
s = await state();
const product = ordered.filter((p) => p.category === 'product');
check('filter to Product Placement', s.visible === product.length && s.count === `1 / ${product.length}` && s.active === product[0].slug, JSON.stringify(s));
check('filter announces result', new RegExp(`${product.length} Product Placement pieces$`).test(s.status), s.status);
await page.click('.filter[data-filter="all"]');
await wait(500);
s = await state();
check('filter back to all', s.visible === N && s.count === `1 / ${N}`, JSON.stringify(s));

// Clicking the front card opens the viewer with its own URL.
await page.click('.card.is-active .card__link');
await wait(700);
let v = await page.evaluate(() => ({ open: document.getElementById('viewer').open, hash: location.hash, title: document.getElementById('viewer-title').textContent, count: document.querySelector('.viewer__count').textContent, focus: document.activeElement.className }));
check('front card opens viewer', v.open && v.hash === `#work/${slugAt(0)}` && v.title === titleAt(0) && v.count === `1 of ${N}`, JSON.stringify(v));
check('focus starts on close button', /viewer__close/.test(v.focus), v.focus);
await page.click('.viewer [data-go="1"]');
await wait(500);
v = await page.evaluate(() => ({ hash: location.hash, title: document.getElementById('viewer-title').textContent, tabsHidden: document.querySelector('.viewer__tabs').hidden, image: !!document.querySelector('.viewer__media img'), video: !!document.querySelector('.viewer__media video') }));
// What the second piece holds is read from the data, so reordering the work or
// giving it a film does not turn this into a failure.
const secondItems = ordered.at(1).media ?? [{ image: ordered.at(1).cover }];
const secondIsFilm = Boolean(secondItems[0].video);
check(`viewer next shows ${titleAt(1)}`, v.hash === `#work/${slugAt(1)}` && v.title === titleAt(1)
  && v.tabsHidden === (secondItems.length < 2) && v.image === !secondIsFilm && v.video === secondIsFilm, JSON.stringify(v));
await page.keyboard.press('Escape');
await wait(700);
v = await page.evaluate(() => ({ open: document.getElementById('viewer').open, hash: location.hash, active: document.querySelector('.card.is-active')?.dataset.slug, focus: document.activeElement.closest('.card')?.dataset.slug }));
check('Escape closes viewer and clears hash', !v.open && v.hash === '', JSON.stringify(v));
check('closing returns to the piece last viewed', v.active === slugAt(1) && v.focus === slugAt(1), JSON.stringify(v));

// A project with several pieces of media: tabs switch what the viewer shows.
await page.goto(`${URL}#work/ioi-awards`, { waitUntil: 'networkidle0' });
await wait(900);
v = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('.viewer__tab')].map((t) => t.textContent),
  first: document.querySelector('.viewer__media picture') ? 'image' : 'video',
}));
check('IO Interactive Awards offers all five awards plus the line-up', v.labels.join() === 'Line-up,1 year,5 years,10 years,15 years,20 years' && v.first === 'image', JSON.stringify(v));
await page.evaluate(() => [...document.querySelectorAll('.viewer__tab')].find((t) => t.textContent === '10 years').click());
await wait(600);
v = await page.evaluate(() => ({
  video: document.querySelector('.viewer__media video source')?.getAttribute('src'),
  pressed: [...document.querySelectorAll('.viewer__tab')].filter((t) => t.getAttribute('aria-pressed') === 'true').map((t) => t.textContent),
}));
check('picking an award plays its turntable', v.video === 'assets/video/ioi-award-10.mp4' && v.pressed.join() === '10 years', JSON.stringify(v));
await page.keyboard.press('Escape');
await wait(600);

// Browser Back closes the viewer.
await page.evaluate(() => { document.documentElement.style.scrollSnapType = 'none'; scrollTo({ top: document.getElementById('work').offsetTop, behavior: 'instant' }); });
await wait(600);
await page.click('.card.is-active .card__link');
await wait(600);
await page.goBack();
await wait(700);
v = await page.evaluate(() => ({ open: document.getElementById('viewer').open, hash: location.hash }));
check('Back button closes viewer', !v.open && v.hash === '', JSON.stringify(v));

// Deep link straight to a project.
await page.goto(`${URL}#work/mk1-medallion`, { waitUntil: 'networkidle0' });
await wait(700);
v = await page.evaluate(() => ({ open: document.getElementById('viewer').open, title: document.getElementById('viewer-title').textContent, video: !!document.querySelector('.viewer__media video'), tabsHidden: document.querySelector('.viewer__tabs').hidden }));
check('deep link opens the project with its film', v.open && v.title === 'MK1 Promotional Medallion' && v.video && v.tabsHidden, JSON.stringify(v));
await page.click('.viewer__close');
await wait(500);
v = await page.evaluate(() => ({ open: document.getElementById('viewer').open, hash: location.hash }));
check('closing a deep link leaves a clean URL', !v.open && v.hash === '', JSON.stringify(v));

// Grid view choice persists.
await page.evaluate(() => { document.documentElement.style.scrollSnapType = 'none'; scrollTo({ top: document.getElementById('work').offsetTop, behavior: 'instant' }); });
await wait(300);
await page.click('.view-toggle [data-view="grid"]');
await wait(300);
s = await state();
check('grid view switches off helix', !s.helix);
await page.reload({ waitUntil: 'networkidle0' });
s = await state();
check('grid choice survives reload', !s.helix && s.tabbable === N, JSON.stringify(s));
await page.evaluate(() => localStorage.removeItem('work-view'));

// Header over the navy band.
await page.reload({ waitUntil: 'networkidle0' });
await page.evaluate(() => { document.documentElement.style.scrollSnapType = 'none'; scrollTo({ top: document.getElementById('brands').offsetTop + 10, behavior: 'instant' }); });
await wait(400);
const navy = await page.evaluate(() => document.querySelector('.site-header').classList.contains('is-on-navy'));
check('header restyles over brands band', navy);
await page.evaluate(() => scrollTo({ top: document.getElementById('story').offsetTop + 10, behavior: 'instant' }));
await wait(400);
const off = await page.evaluate(() => document.querySelector('.site-header').classList.contains('is-on-navy'));
check('header returns after the band', !off);

// Reduced motion defaults to the grid.
await page.evaluate(() => localStorage.clear());
await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
await page.reload({ waitUntil: 'networkidle0' });
s = await state();
check('reduced motion defaults to grid', !s.helix);

check('no console errors or failed requests', errors.length === 0, errors.join(' | '));
console.log(results.join('\n'));

const failed = results.filter((r) => r.startsWith('FAIL'));
console.log(`\n--- ${results.length - failed.length}/${results.length} passed, ${failed.length} failed`);
await browser.close();

// A non-zero exit is what lets an automated run gate on this.
process.exitCode = failed.length ? 1 : 0;
