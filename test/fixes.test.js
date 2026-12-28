const { wait } = require('./setup');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert');
const { logger } = require('../lib/logger');
const { safeStringify } = require('../lib/serialize');
const { setupNetworkLogger } = require('../lib/network');
const { setupErrorHandlers, restoreErrorHandlers } = require('../lib/errors');

setupNetworkLogger();
beforeEach(() => logger.clearLogs());

const xhr = url => {
  const request = new XMLHttpRequest();
  request.open('GET', url);
  request.send();
  return request;
};

test('logs a fetch call once and leaves the body readable', async () => {
  const response = await fetch('https://a.test/x');
  assert.deepEqual(await response.json(), { ok: true });
  await wait(20);
  assert.equal(logger.getLogCount(), 1);
  assert.deepEqual(logger.getAllLogs()[0].responseBody, { ok: true });
});

test('still logs direct XHR calls, with full header values', async () => {
  xhr('https://a.test/x');
  await wait(20);
  assert.equal(logger.getLogCount(), 1);
  assert.equal(logger.getAllLogs()[0].responseHeaders['x-note'], 'a: b');
});

for (const [name, error] of [['timeout', 'timed out'], ['abort', 'aborted'], ['error', 'failed']]) {
  test(`logs an XHR ${name} once`, async () => {
    xhr(`https://a.test/${name}`);
    await wait(20);
    assert.equal(logger.getLogCount(), 1);
    assert.match(logger.getAllLogs()[0].error, new RegExp(error));
  });
}

test('logs a failed fetch once', async () => {
  await assert.rejects(fetch('https://a.test/error'));
  await wait(20);
  assert.equal(logger.getLogCount(), 1);
});

test("skips React Native's own requests to Metro", async () => {
  await fetch('http://localhost:8081/symbolicate');
  xhr('http://localhost:8081/open-stack-frame');
  await wait(20);
  assert.equal(logger.getLogCount(), 0);
});

test('logs each use of a reused XHR once', async () => {
  const request = xhr('https://a.test/1');
  await wait(20);
  request.open('GET', 'https://a.test/2');
  request.send();
  await wait(20);
  assert.deepEqual(logger.getAllLogs().map(log => log.url), ['https://a.test/1', 'https://a.test/2']);
});

test('safeStringify keeps shared objects and marks real cycles', () => {
  const shared = { id: 1 };
  assert.equal(safeStringify({ a: shared, b: [shared] }), '{"a":{"id":1},"b":[{"id":1}]}');
  const cycle = { name: 'x', child: {} };
  cycle.child.parent = cycle;
  assert.equal(safeStringify(cycle), '{"name":"x","child":{"parent":"[Circular]"}}');
  assert.match(safeStringify({ e: new Error('boom'), n: BigInt(5) }), /boom.*5n/);
});

test('reports include network details', () => {
  logger.network({ message: 'POST 500 /pay', url: '/pay', method: 'POST', statusCode: 500, responseBody: { reason: 'card declined' } });
  for (const format of ['text', 'markdown', 'json']) {
    assert.match(logger.buildReport({ format }), /card declined/);
  }
});

test('lowering maxLogs trims existing logs', () => {
  for (let i = 0; i < 10; i++) logger.info(`m${i}`);
  logger.configure({ maxLogs: 3 });
  assert.deepEqual(logger.getAllLogs().map(log => log.message), ['m7', 'm8', 'm9']);
  logger.configure({ maxLogs: 1000 });
});

test('captures unhandled rejections and keeps the console warning', async t => {
  let tracker;
  global.HermesInternal = { enablePromiseRejectionTracker: options => (tracker = options) };
  const consoleError = t.mock.method(console, 'error', () => {});
  setupErrorHandlers();
  await wait(130);
  tracker.onUnhandled(1, new Error('nope'));
  assert.equal(logger.getAllLogs()[0].message, 'Unhandled promise rejection: nope');
  assert.equal(consoleError.mock.callCount(), 1);
  restoreErrorHandlers();
  tracker.onUnhandled(2, new Error('later'));
  assert.equal(logger.getLogCount(), 1);
});
