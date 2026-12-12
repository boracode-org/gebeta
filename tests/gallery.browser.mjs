// End-to-end test for a deployed static gallery. No site server, test hooks or persistent profile.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import test from 'node:test';

const { values } = parseArgs({ options: {
  gallery: { type: 'string', default: process.env.GALLERY_URL },
  evidence: { type: 'string', default: process.env.GALLERY_EVIDENCE },
}});
assert.ok(values.gallery && values.evidence && process.env.PLAYWRIGHT_DIR,
  'Specify a gallery URL, a new external evidence folder and PLAYWRIGHT_DIR.');
const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const gallery = new URL(values.gallery);
assert.ok(gallery.protocol === 'https:' && !gallery.username && !gallery.password &&
          !gallery.search && !gallery.hash && gallery.pathname.endsWith('/'));
const proof = resolve(values.evidence);
assert.ok(!(realpathSync(dirname(proof)) + sep).startsWith(root + sep), 'Use a folder outside the source.');
mkdirSync(proof, { mode: 0o700 });
const { chromium } = createRequire(import.meta.url)(resolve(process.env.PLAYWRIGHT_DIR));
const games = readdirSync(join(root, 'games')).sort();
assert.equal(games.length, 16);
assert.ok(games.every(name => /^[a-z0-9-]+$/.test(name)));
const featured = ['q4pi-r1', 'q4cc-r1'];
const profiles = [
  { name: 'phone-light', width: 390, height: 844, colorScheme: 'light' },
  { name: 'phone-dark', width: 390, height: 844, colorScheme: 'dark' },
  { name: 'desktop', width: 1280, height: 800, colorScheme: 'light' },
];

async function isolate(browser, profile, faults) {
  const { width, height, colorScheme } = profile;
  const context = await browser.newContext({
    viewport: { width, height }, colorScheme, hasTouch: width === 390, isMobile: width === 390,
    serviceWorkers: 'block', acceptDownloads: false, permissions: [],
  });
  context.setDefaultTimeout(15_000);
  assert.equal((await context.cookies()).length, 0);
  await context.routeWebSocket('**/*', socket => {
    faults.push('Unexpected WebSocket');
    return socket.close();
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== gallery.origin || !url.pathname.startsWith(gallery.pathname) ||
        url.username || url.password || request.method() !== 'GET') {
      faults.push('Blocked request outside gallery');
      return route.abort();
    }
    try {
      const response = await route.fetch({ maxRedirects: 0, timeout: 20_000 });
      if (!response.ok()) {
        faults.push(`HTTP ${response.status()} for ${url.pathname}`);
        return route.abort();
      }
      return await route.fulfill({ response });
    } catch (error) {
      faults.push(`Request failed for ${url.pathname}: ${error.message.split('\n')[0]}`);
      return route.abort().catch(() => {});
    }
  });
  context.on('weberror', event => faults.push(event.error().message.slice(0, 160)));
  return context;
}

async function capture(page, name, fullPage = false) {
  const data = await page.screenshot({ type: 'jpeg', quality: 84, fullPage });
  writeFileSync(join(proof, name + '.jpg'), data, { flag: 'wx' });
  return data;
}

async function center(locator) {
  const box = await locator.boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function move(page, touch, name) {
  const labels = page.locator('#labels > .pitlabel:not(.storelabel), #labels > .pit-label');
  await labels.nth(11).waitFor({ state: 'visible' });
  const before = await labels.allTextContents();
  assert.deepEqual(before, Array(12).fill('3'), 'Expect the initial 36 stones');
  // The printed counters sit outside the two rows of pits. Aim a quarter
  // of the way across the board, from counter two toward the nearest opposite one.
  const points = await Promise.all((await labels.all()).map(center));
  const start = points[1];
  const distance = p => Math.hypot(start.x - p.x, start.y - p.y);
  const opposite = points.slice(6).sort((a, b) => distance(a) - distance(b))[0];
  assert.ok(distance(opposite) > 35, 'Counter positions are distinct');
  const x = start.x + (opposite.x - start.x) / 4;
  const y = start.y + (opposite.y - start.y) / 4;
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await labels.nth(1).filter({ hasText: /^0$/ }).waitFor();
  await labels.filter({ hasText: /^[4-9]$/ }).first().waitFor();
  const after = await labels.allTextContents();
  assert.notDeepEqual(after, before);
  await capture(page, name + '-move');
  return { input: touch ? 'tap' : 'click', before, after };
}

async function launchGame(context, link, id, profile, faults, play) {
  const initialFaults = faults.length;
  const path = 'games/' + id + '/index.html';
  assert.equal(await link.getAttribute('href'), path);
  const [game] = await Promise.all([context.waitForEvent('page'), link.click()]);
  const key = profile.name + (play ? '-' : '-archive-') + id;
  try {
    await game.waitForURL(new URL(path, gallery).href, { waitUntil: 'load' });
    assert.match(await game.title(), /Gebeta/i);
    const canvas = game.locator('canvas:visible').first();
    await canvas.waitFor();
    const box = await canvas.boundingBox();
    assert.ok(box && box.width > 120 && box.height > 120, 'Board has visible dimensions');
    const screenshot = await capture(game, key);
    assert.ok(screenshot.length > 5000, 'Inspect sparse or empty landing');
    const action = play ? await move(game, profile.width === 390, key) : undefined;
    assert.deepEqual(faults.slice(initialFaults), []);
    return { id, landingBytes: screenshot.length, action };
  } catch (error) {
    await capture(game, key + '-failure').catch(() => {});
    throw error;
  } finally {
    await game.close();
  }
}

async function exercise(browser, profile, t) {
  const faults = [];
  const context = await isolate(browser, profile, faults);
  const records = [];
  try {
    const page = await context.newPage();
    const response = await page.goto(gallery.href, { waitUntil: 'load' });
    assert.equal(response?.status(), 200);
    const summary = page.locator('#score > summary');
    const answer = page.locator('#score .answer');
    await summary.waitFor();
    assert.equal(await answer.isVisible(), false);
    const links = page.locator('.archive a[href^="games/"]');
    assert.equal(await links.count(), games.length);
    const choices = page.locator('.choices a');
    assert.equal(await choices.count(), 2);
    await capture(page, profile.name + '-gallery', true);
    for (const [i, id] of featured.entries()) {
      await t.test(profile.name + ' plays ' + id, async () => {
        const link = choices.nth(i);
        const box = await link.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= profile.width &&
                  box.y + box.height <= profile.height && box.height >= 44);
        const row = await launchGame(context, link, id, profile, faults, true);
        records.push(row);
        t.diagnostic(JSON.stringify(row));
      });
    }
    await summary.click();
    await answer.waitFor({ state: 'visible' });
    const text = await answer.innerText();
    for (const [i, id] of featured.entries()) {
      const trace = JSON.parse(readFileSync(join(root, 'traces', id.split('-')[0] + '.json')));
      const { score, of, demo_fps } = trace.phases.phase2.grade;
      assert.ok(text.includes(`${'AB'[i]} passed ${score}/${of}`) && text.includes(String(demo_fps)));
    }
    await capture(page, profile.name + '-scores', true);
    if (profile.name === 'desktop') {
      for (const id of games) {
        await t.test('archive opens ' + id, async () => {
          const link = links.and(page.locator(`a[href="games/${id}/index.html"]`));
          assert.equal(await link.count(), 1);
          records.push(await launchGame(context, link, id, profile, faults, false));
        });
      }
    }
    assert.deepEqual(faults, []);
  } finally {
    writeFileSync(join(proof, profile.name + '-results.json'), JSON.stringify({ records, faults }, null, 2));
    await context.close();
  }
}

test('Play the public comparisons before revealing grades', { timeout: 360_000 }, async t => {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const profile of profiles) {
      await t.test(profile.name, async sub => { await exercise(browser, profile, sub); });
    }
  } finally {
    await browser.close();
  }
});
