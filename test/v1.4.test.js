const { wait } = require('./setup');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const { logger } = require('../lib/logger');
const { setupNetworkLogger, restoreAllNetworkLoggers } = require('../lib/network');
const { buildCurlCommand } = require('../lib/curl');
const { startTimer, measure } = require('../lib/performance');
const { setScreenshotProvider, takeScreenshot } = require('../lib/screenshot');

beforeEach(() => {
  restoreAllNetworkLoggers();
  logger.clearLogs();
});

const SECRET = 'Bearer top-secret';
async function request(config) {
  setupNetworkLogger(config);
  await fetch('https://a.test/fetch', { headers: { Authorization: SECRET } });
  const xhr = new XMLHttpRequest();
  xhr.open('GET', 'https://a.test/xhr');
  xhr.setRequestHeader('Authorization', SECRET);
  xhr.send();
  await wait(20);
  assert.equal(logger.getLogCount(), 2);
  return logger.getAllLogs();
}

test('raw cURL is off by default', async () => {
  for (const log of await request()) {
    assert.ok(!buildCurlCommand(log, { raw: true }).includes(SECRET));
  }
});

test('raw cURL has real headers, and nothing else leaks them', async () => {
  const saved = {};
  const storage = {
    getItem: async () => null,
    setItem: async (key, value) => { saved[key] = value; },
    removeItem: async () => {},
  };
  logger.configure({ persist: true, storage });
  const logs = await request({ allowRawCopy: true });
  for (const log of logs) {
    assert.ok(buildCurlCommand(log, { raw: true }).includes(SECRET));
    assert.ok(!buildCurlCommand(log).includes(SECRET));
  }
  await wait(560);
  const outputs = [
    logger.exportLogs(), logger.exportHar(), logger.exportCurl(), JSON.stringify(logs), ...Object.values(saved),
    ...['text', 'markdown', 'json'].map(format => logger.buildReport({ format })),
  ];
  assert.equal(Object.keys(saved).length, 1);
  outputs.forEach(output => assert.ok(!output.includes('top-secret')));
});

test('timers log once and measure keeps results and errors', async () => {
  const stop = startTimer('Checkout');
  await wait(15);
  assert.ok(stop() >= 10);
  stop();
  assert.equal(logger.getFilteredLogs('performance').length, 1);
  assert.equal(measure('sync', () => 7), 7);
  assert.equal(await measure('async', async () => 8), 8);
  await assert.rejects(measure('fails', async () => { throw new Error('x'); }), /x/);
  assert.throws(() => measure('throws', () => { throw new Error('y'); }), /y/);
  assert.equal(logger.getSummary().performance, 5);
  assert.match(logger.buildReport(), /Checkout[\s\S]*Duration: \d+ms/);
});

test('network stats', () => {
  assert.deepEqual(logger.getNetworkStats(), { count: 0, failed: 0 });
  const log = (statusCode, duration) => logger.network({ message: '', url: `/${duration}`, method: 'GET', statusCode, duration });
  log(200, 100); log(500, 300); log(undefined, 50);
  const stats = logger.getNetworkStats();
  assert.equal(stats.count, 3);
  assert.equal(stats.failed, 2);
  assert.equal(stats.average, 150);
  assert.equal(stats.slowest.url, '/300');
});

test('screenshots are logged, and failures do not throw', async () => {
  assert.equal(await takeScreenshot(), null);
  setScreenshotProvider({ capture: async () => 'file:///shot.png' });
  assert.equal(await takeScreenshot(), 'file:///shot.png');
  assert.equal(logger.getAllLogs()[0].screenshotUri, 'file:///shot.png');
  setScreenshotProvider({ capture: async () => { throw new Error('denied'); } });
  assert.equal(await takeScreenshot(), null);
  assert.equal(logger.getAllLogs()[1].message, 'Screenshot failed');
});
