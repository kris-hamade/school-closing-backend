const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { createConfig } = require('../src/config');
const { createService } = require('../src/lifecycle');

const silent = { info() {}, error() {} };

test('startup exposes liveness without reporting unverified data during a slow pull', async (t) => {
  const config = createConfig({ CLOSING_DATA_1: 'https://example.test', REQUEST_LOGGING: 'false' });
  const gate = Promise.withResolvers();
  const service = createService({
    config: { ...config, port: 0, host: '127.0.0.1' }, logger: silent, requester: () => gate.promise
  });
  t.after(() => service.stop());
  const started = service.start();
  await new Promise((resolve) => service.server.once('listening', resolve));
  const api = `http://127.0.0.1:${service.server.address().port}/api/`;
  assert.equal((await fetch(api + 'live')).status, 200);
  assert.equal((await fetch(api + 'health')).status, 503);
  assert.equal((await fetch(api + 'closures')).status, 503);
  gate.resolve({ data: '<article class="module--closings"><div class="inner">There are currently no active closings or delays.</div></article>' });
  await started;
  assert.equal((await fetch(api + 'health')).status, 200);
  assert.equal((await fetch(api + 'closures')).status, 200);
});

test('missing upstream configuration starts cleanly in degraded, not-ready mode', async (t) => {
  const config = createConfig({
    MICHIGAN_DATA_PATH: path.join('test', 'fixtures', 'michigan-small.json'),
    REQUEST_LOGGING: 'false'
  });
  config.port = 0;
  config.host = '127.0.0.1';
  config.pollIntervalMs = 60000;
  const service = createService({ config, logger: silent });
  t.after(() => service.stop());
  await service.start();
  const response = await fetch(`http://127.0.0.1:${service.server.address().port}/api/health`);
  const body = await response.json();
  assert.equal(response.status, 503);
  assert.equal(body.ready, false);
  assert.equal(body.configurationValid, false);
  for (const path of ['closures', 'closures/summary', 'closures/isd-status', 'closures/school/Lake', 'closures/isd/Example']) {
    const unavailable = await fetch(`http://127.0.0.1:${service.server.address().port}/api/${path}`);
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.headers.get('cache-control'), 'no-store');
  }
});

test('WXYZ school notices, delays, outages and a subsequent all-clear reach the HTTP API', async (t) => {
  const config = createConfig({ CLOSING_DATA_1: 'https://example.test', REQUEST_LOGGING: 'false' });
  const row = (school, status) => `<article class="closing js-block">
    <p class="text--primary js-sort-value">${school}</p>
    <p class="text--secondary">${status}</p>
    <p class="text--secondary">2026-12-14T17:30:00Z</p></article>`;
  let data = row('Springfield Plains Elem', 'Closed Mon, Due To Building Problem') +
    row('Dearborn Public Schools', '2 Hour Delay') + row('Troy Schools', 'Closed Tue') +
    row('Novi Community Schools', 'Not closed') + row('Oxford Schools', 'Closed for evening activities only');
  const service = createService({
    config: { ...config, port: 0, host: '127.0.0.1' }, logger: silent, requester: async () => ({ data })
  });
  t.after(() => service.stop());
  await service.start();
  const get = async (path = '') => (await fetch(`http://127.0.0.1:${service.server.address().port}/api/closures${path}`)).json();
  const first = await get();
  assert.equal(first.metadata.sourceNotices.length, 5);
  assert.equal(first.metadata.closedSchools, 1);
  assert.equal((await get('/school/Springfield')).notices[0].closureStatus, 'Closed Mon, Due To Building Problem');
  assert.equal((await get('/school/Clarkston')).results[0].closed, false);
  const dearborn = (await get('/school/Dearborn%20Public')).results[0];
  assert.equal(dearborn.closed, false);
  assert.equal(dearborn.originalStatus, '2 Hour Delay');
  data = '<body>Unavailable</body>';
  await assert.rejects(service.refresh());
  assert.deepEqual((await get()).metadata.sourceNotices, first.metadata.sourceNotices);
  data = '<article class="module--closings"><div class="inner">There are currently no active closings or delays.</div></article>';
  await service.refresh();
  assert.equal((await get()).metadata.closedSchools, 0);
  assert.deepEqual((await get()).metadata.sourceNotices, []);
});
