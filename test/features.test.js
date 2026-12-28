const { wait } = require('./setup');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert');
const { logger } = require('../lib/logger');
const { buildFetchSnippet } = require('../lib/format');
const { setupConsoleLogger, restoreConsoleLogger } = require('../lib/console');
const { setupErrorHandlers, restoreErrorHandlers } = require('../lib/errors');

beforeEach(() => logger.clearLogs());
afterEach(() => restoreConsoleLogger());

const post = {
  message: 'POST 201 /pay', url: 'https://a.test/pay?q=a%20b&flag', method: 'post', statusCode: 201, duration: 40,
  requestHeaders: { 'Content-Type': 'application/json', Authorization: '[REDACTED]' }, requestBody: { note: "it's" },
  responseHeaders: { a: '1' }, responseBody: { ok: true }, contentType: 'application/json',
};

test('fetch snippets are valid JavaScript and replay the request', async () => {
  let call;
  const run = new Function('fetch', `return (async () => { ${buildFetchSnippet(post)} })()`);
  await run(async (...args) => (call = args));
  assert.equal(call[0], post.url);
  assert.deepEqual(call[1], { method: 'POST', headers: post.requestHeaders, body: '{"note":"it\'s"}' });
});

test('HAR export contains only network logs, including failures', () => {
  logger.info('not a request');
  logger.network(post);
  logger.network({ message: 'x', url: '/down', method: 'GET', error: 'timed out' });
  const { log } = JSON.parse(logger.exportHar());
  assert.equal(log.version, '1.2');
  assert.equal(log.creator.version, require('../package.json').version);
  assert.equal(log.entries.length, 2);
  const [ok, failed] = log.entries;
  assert.deepEqual(ok.request.queryString, [{ name: 'q', value: 'a b' }, { name: 'flag', value: '' }]);
  assert.equal(ok.request.postData.text, '{"note":"it\'s"}');
  assert.equal(ok.response.content.text, '{"ok":true}');
  assert.equal(ok.time, 40);
  assert.equal(failed.response.status, 0);
  assert.equal(failed.comment, 'timed out');
});

test('session cURL export has one valid command per request', () => {
  logger.network(post);
  logger.network({ message: 'x', url: '/down', method: 'GET', error: 'line one\nline two' });
  const script = logger.exportCurl();
  assert.equal(script.match(/^curl /gm).length, 2);
  require('node:child_process').execFileSync('bash', ['-n'], { input: script });
  assert.ok(!/^line two/m.test(script));
});

test('captures console output and still prints it', t => {
  const printed = t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
  setupConsoleLogger();
  console.log('user %s logged in', 'Ann', { id: 1 });
  console.error('Failed:', new Error('boom'));
  const [info, error] = logger.getAllLogs();
  assert.equal(info.message, 'user Ann logged in {"id":1}');
  assert.deepEqual(info.data, { id: 1 });
  assert.equal(error.level, 'error');
  assert.match(error.stackTrace, /boom/);
  assert.equal(printed.mock.callCount(), 1);
  restoreConsoleLogger();
  console.log('after');
  assert.equal(logger.getLogCount(), 2);
});

test('console capture respects levels', t => {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'warn', () => {});
  setupConsoleLogger({ levels: ['warn'] });
  console.log('skip');
  console.warn('keep');
  assert.deepEqual(logger.getAllLogs().map(log => log.message), ['keep']);
});

test('a listener that prints does not loop, and bursts notify once', async t => {
  t.mock.method(console, 'log', () => {});
  setupConsoleLogger();
  let calls = 0;
  const unsubscribe = logger.subscribe(() => { calls += 1; });
  for (let i = 0; i < 50; i++) console.log('burst');
  assert.equal(calls, 0);
  await wait(20);
  assert.equal(calls, 1);
  unsubscribe();
});

test('a rejection is logged once with console capture on', async t => {
  let tracker;
  global.HermesInternal = { enablePromiseRejectionTracker: options => (tracker = options) };
  t.mock.method(console, 'error', () => {});
  setupConsoleLogger();
  setupErrorHandlers();
  await wait(130);
  tracker.onUnhandled(1, new Error('nope'));
  assert.equal(logger.getLogCount(), 1);
  restoreErrorHandlers();
});
