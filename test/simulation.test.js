const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { createConfig } = require('../src/config');
const { createService } = require('../src/lifecycle');
const { extractClosureEntries } = require('../src/scraper');
const { generateRound, batchSize } = require('../src/simulation/generator');

const clear = '<article class="module--closings"><div class="inner">There are currently no active closings or delays.</div></article>';

async function boot(t, enabled, getNumbers) {
  const config = createConfig({
    CLOSING_DATA_1: 'https://example.test', HOST: '127.0.0.1',
    REQUEST_LOGGING: 'false', SCHOOL_SIMULATION_ENABLED: enabled
  });
  const service = createService({
    config: { ...config, port: 0 }, getNumbers,
    requester: async () => ({ data: clear }), logger: { info() {}, error: console.error }
  });
  t.after(() => service.stop());
  await service.start();
  const base = 'http://127.0.0.1:' + service.server.address().port;
  return (path) => fetch(base + path);
}

test('off by default, no simulation routes or entropy requests without explicit opt-in', async (t) => {
  for (const value of [undefined, 'false', '0', 'yes', 'TRUE']) {
    assert.equal(createConfig({ SCHOOL_SIMULATION_ENABLED: value }).simulationEnabled, false);
  }
  let calls = 0;
  const request = await boot(t, undefined, () => { calls++; });
  for (const path of ['/simulation', '/simulation/api/closures', '/simulation/assets/board.js']) {
    assert.equal((await request(path)).status, 404);
  }
  assert.equal(calls, 0);
  assert.equal((await request('/api/health')).status, 200);
});

test('malformed, unavailable or throttled entropy falls back to valid local rounds', async () => {
  const signal = new AbortController().signal;
  for (const get of [() => [], () => Array(batchSize).fill(-1), () => Array(batchSize).fill(2 ** 32),
    () => ['bad'], () => { throw new Error('HTTP 429'); }]) {
    const round = await generateRound(signal, get);
    assert.equal(round.randomSource, 'local');
    assert.ok(round.entries.length >= 1 && round.entries.length <= 12);
    assert.equal(new Set(round.entries.map((e) => e.schoolName)).size, round.entries.length);
  }
});

async function readRound(request, id) {
  const deadline = Date.now() + 8500;
  while (Date.now() < deadline) {
    const response = await request('/simulation/api/closures');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    if (data.metadata?.round === id) return data;
    await wait(100);
  }
  assert.fail('Timed out waiting for simulation round ' + id);
}

test('the API scrapes the fictional site every five seconds, isolated from live notices and health', async (t) => {
  let calls = 0;
  const request = await boot(t, 'true', () => {
    const numbers = Array(batchSize).fill(0);
    if (++calls === 1) { numbers[0] = 11; numbers[2] = 3; }
    return numbers;
  });
  const first = await readRound(request, 1);
  const mainResponse = await request('/api/closures');
  assert.equal(mainResponse.headers.get('x-school-simulation'), 'true');
  assert.equal(mainResponse.headers.get('cache-control'), 'no-store');
  const mainPageFeed = await mainResponse.json();
  assert.equal(mainPageFeed.metadata.simulated, true);
  assert.equal(mainPageFeed.metadata.round, 1);
  const page = await request('/simulation');
  const html = await page.text();
  assert.equal(page.headers.get('cache-control'), 'no-store');
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  assert.match(html, /Test data only/);
  assert.match(html, /Read by test API/);
  assert.throws(() => extractClosureEntries(html), /simulation/);
  assert.throws(() => extractClosureEntries(clear, { simulation: true }), /simulation/);
  assert.deepEqual(extractClosureEntries(html, { simulation: true }).entries, first.metadata.sourceNotices);
  assert.equal(first.metadata.simulated, true);
  assert.equal(first.metadata.randomSource, 'pg.hamy.app');
  assert.equal(first.metadata.totalSchools, 36);
  assert.equal(first.metadata.sourceElementCount, 12);
  assert.equal(first.metadata.closedSchools, 11);
  assert.equal(first.metadata.unmatchedSourceEntries.length, 0);
  assert.equal(first.metadata.ambiguousSourceEntries.length, 0);
  assert.equal(first.metadata.sourceNotices.filter((e) => e.closureStatus === '2 hour delay').length, 1);
  for (const asset of ['board.js', 'board.css', 'snow.svg']) {
    assert.equal((await request('/simulation/assets/' + asset)).status, 200);
  }
  assert.equal(calls, 1);
  const second = await readRound(request, 2);
  assert.equal(calls, 2);
  assert.equal(second.metadata.sourceNotices.length, 1);
  assert.equal(second.metadata.closedSchools, 1);
  assert.equal(second.metadata.pullHistory.length, 2);
  assert.ok(Date.parse(second.metadata.lastUpdated) - Date.parse(first.metadata.lastUpdated) >= 4500);
  const nextMainResponse = await request('/api/closures');
  assert.equal(nextMainResponse.headers.get('x-school-simulation'), 'true');
  assert.equal((await nextMainResponse.json()).metadata.round, 2);
  assert.equal((await request('/api/health')).status, 200);
  assert.equal((await (await request('/api/closures/school/Cloudberry')).json()).count, 0);
});
