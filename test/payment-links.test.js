import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { handleBoard } from '../api/board.js';
import { handlePaymentLinks } from '../api/payment-links.js';
import { normalizePaymentLinks, paymentLinkRecipient, paymentUrlForAmount } from '../public/payment-links.js';

const paypal = 'https://www.paypal.me/ExampleHandle';
const other = 'https://example.test/transfer/{amount}?currency=EUR';

function configure(t, values) {
  const env = {
    KV_REST_API_URL: '', KV_REST_API_TOKEN: '', UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '',
    NODE_ENV: 'test', VERCEL: '', PAYMENT_LINKS_PASSWORD: `test-secret-${t.name}`, ...values,
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return env.PAYMENT_LINKS_PASSWORD;
}

function sync(password, headers) {
  return handlePaymentLinks(new Request('http://localhost/api/payment-links', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ password }),
  }));
}

test('payment links normalize names and create euro links only for usable destinations', () => {
  const links = normalizePaymentLinks({
    ' Tim  Test ': paypal, 'ANOTHER': other, Unsafe: 'javascript:alert(1)', MissingTemplate: 'https://example.test/pay',
    LocalHttp: 'http://example.test/pay/{amount}', Fragment: 'https://example.test/pay#{amount}',
    HostTemplate: 'https://{amount}.example.test/pay', Creds: 'https://user:pass@example.test/{amount}',
  });
  assert.deepEqual(links, { 'tim test': paypal, another: other });
  assert.equal(paymentUrlForAmount(paypal, 500), `${paypal}/5EUR`);
  assert.equal(paymentUrlForAmount(paypal, 1250), `${paypal}/12.5EUR`);
  assert.equal(paymentUrlForAmount(paypal, 1), `${paypal}/0.01EUR`);
  assert.equal(paymentUrlForAmount(other, 1234), 'https://example.test/transfer/12.34?currency=EUR');
  assert.equal(paymentUrlForAmount('https://example.test/?amount={amount}', 100), 'https://example.test/?amount=1');
  assert.equal(paymentUrlForAmount(paypal, 0), null);
  assert.equal(paymentUrlForAmount(paypal, 12.5), null);
  assert.equal(paymentUrlForAmount(paypal, 1000000), null);
  const tim = { userId: 'tim test', userName: 'Tim Test' };
  assert.deepEqual(paymentLinkRecipient([tim], links), { ...tim, url: paypal });
  assert.equal(paymentLinkRecipient([tim, { userId: 'missing' }], links), null);
  assert.equal(paymentLinkRecipient([{ userId: 'missing' }], links), null);
  assert.equal(paymentLinkRecipient([], links), null);
  assert.equal(paymentLinkRecipient([{ userId: 'constructor' }], links), null);
});

test('the real local sync endpoint protects the directory and reads the latest mapping', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'basti-eats-links-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const linksFile = join(folder, 'links.json');
  const password = configure(t, { PAYMENT_LINKS_DATA_FILE: linksFile, BOARD_DATA_FILE: join(folder, 'requests.json') });
  writeFileSync(linksFile, JSON.stringify({ Example: paypal }));

  const get = await handlePaymentLinks(new Request('http://localhost/api/payment-links'));
  assert.equal(get.status, 405);
  const wrong = await sync('wrong');
  assert.equal(wrong.status, 403);
  assert.ok(!JSON.stringify(await wrong.json()).includes(paypal));
  const publicBoard = await handleBoard(new Request('http://localhost/api/board'));
  assert.ok(!(await publicBoard.text()).includes(paypal));
  assert.equal((await sync(null)).status, 400);
  const first = await sync(password);
  assert.equal(first.status, 200);
  assert.match(first.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await first.json(), { links: { example: paypal } });

  writeFileSync(linksFile, JSON.stringify({ Different: other }));
  assert.deepEqual(await (await sync(password)).json(), { links: { different: other } });
  for (let attempt = 0; attempt < 7; attempt += 1) assert.equal((await sync('wrong')).status, 403);
  assert.equal((await sync(password, { 'x-vercel-forwarded-for': '192.0.2.2' })).status, 429);
});

test('Vercel uses the authenticated Upstash hash only after checking the password', async (t) => {
  const url = 'https://redis.example.test';
  const token = 'example-test-token';
  const password = configure(t, { KV_REST_API_URL: url, KV_REST_API_TOKEN: token, VERCEL: '1' });
  const commands = [];
  t.mock.method(globalThis, 'fetch', async (destination, options) => {
    assert.equal(destination, url);
    assert.equal(options.headers.Authorization, 'Bearer ' + token);
    const command = JSON.parse(options.body);
    commands.push(command);
    return Response.json({ result: command[0] === 'EVAL' ? 1 : ['Tim', paypal] });
  });
  const headers = { 'x-vercel-forwarded-for': '192.0.2.4' };
  assert.equal((await sync('wrong', headers)).status, 403);
  assert.deepEqual(commands.map(([command]) => command), ['EVAL']);
  const right = await sync(password, headers);
  assert.deepEqual(await right.json(), { links: { tim: paypal } });
  assert.equal(commands[0][3], commands[1][3]);
  assert.match(commands[0][3], /^basti-eats:payment-links:v1:sync:[a-f0-9]{64}$/);
  assert.deepEqual(commands[2], ['HGETALL', 'basti-eats:payment-links:v1']);
});
